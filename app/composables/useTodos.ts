import { dayKey } from '~/utils/day'
import { getDb, getMeta, setMeta, tableFor, toPlain, type Row } from '~/utils/db'
import { DEFAULT_LIST_KEY } from '~/composables/useSync'
import { newRkey, planGeneration } from '~/utils/recurrence'
import type { CollectionName, ListValue, RecurrenceValue, TodoValue } from '~/utils/records'
import { stamp } from '~/utils/records'
import type { Change, Snapshot } from '~/utils/history'
import { snapshotKey } from '~/utils/history'
import { planReorder, repairOrders } from '~/utils/order'

export type ListRow = Row<ListValue>
export type TodoRow = Row<TodoValue>
export type RuleRow = Row<RecurrenceValue>

const CREATED_KEY = 'created'
const ACTIVE_KEY = 'skytick-active-list'

export type RuleInput = Pick<
  RecurrenceValue,
  'freq' | 'interval' | 'weekdays' | 'monthDay' | 'remindHour' | 'startOn' | 'endOn'
>

export interface TodoPatch {
  text?: string
  notes?: string | null
  link?: string | null
  dueOn?: string | null
  remindAt?: string | null
  list?: string
}

export function useTodos() {
  const { $i18n } = useNuxtApp()
  const t = $i18n.t
  const sync = useSync()
  const history = useHistoryLog()
  const lists = useState<ListRow[]>('skytick-lists', () => [])
  const todos = useState<TodoRow[]>('skytick-todos', () => [])
  const rules = useState<RuleRow[]>('skytick-rules', () => [])
  const ready = useState('skytick-ready', () => false)
  const created = useState('skytick-created', () => 0)
  const storedActive = useLocalStorage(ACTIVE_KEY, '')

  const activeLists = computed(() =>
    lists.value
      .filter((l) => !l.value.archivedAt)
      .sort(
        (a, b) => (a.value.order ?? 0) - (b.value.order ?? 0) || a.value.createdAt.localeCompare(b.value.createdAt),
      ),
  )
  const activeListId = computed(() => {
    const stored = activeLists.value.find((l) => l.rkey === storedActive.value)
    return (stored ?? activeLists.value[0])?.rkey ?? ''
  })
  const activeList = computed(() => activeLists.value.find((l) => l.rkey === activeListId.value) ?? null)

  function setActiveList(rkey: string) {
    storedActive.value = rkey
  }

  async function save<C extends CollectionName>(
    collection: C,
    rkey: string,
    value: C extends 'list' ? ListValue : C extends 'todo' ? TodoValue : RecurrenceValue,
  ) {
    const plain = toPlain(value)
    if ('order' in plain && typeof plain.order === 'number' && !Number.isInteger(plain.order)) {
      plain.order = Math.floor(plain.order)
    }
    await tableFor(collection).put({ rkey, value: plain, synced: false })
    await sync.enqueue({ op: 'put', collection, rkey, value: plain })
  }

  async function drop(collection: CollectionName, rkey: string) {
    await tableFor(collection).delete(rkey)
    await sync.enqueue({ op: 'delete', collection, rkey })
  }

  function upsert<T>(rows: Row<T>[], row: Row<T>): Row<T>[] {
    const next = rows.filter((r) => r.rkey !== row.rkey)
    next.push(row)
    return next
  }

  function setList(rkey: string, value: ListValue) {
    lists.value = upsert(lists.value, { rkey, value, synced: false })
  }
  function setTodo(rkey: string, value: TodoValue) {
    todos.value = upsert(todos.value, { rkey, value, synced: false })
  }
  function setRule(rkey: string, value: RecurrenceValue) {
    rules.value = upsert(rules.value, { rkey, value, synced: false })
  }

  async function reload() {
    const db = getDb()
    const [l, td, r] = await Promise.all([db.lists.toArray(), db.todos.toArray(), db.rules.toArray()])
    lists.value = l
    todos.value = td
    rules.value = r
    created.value = (await getMeta<number>(CREATED_KEY)) ?? 0
  }

  async function ensureList() {
    if (lists.value.some((l) => !l.value.archivedAt)) return
    const rkey = newRkey()
    const value: ListValue = { name: t('lists.defaultName'), order: 0, createdAt: stamp() }
    setList(rkey, value)
    await save('list', rkey, value)
    await setMeta(DEFAULT_LIST_KEY, rkey)
  }

  async function repairTodoOrders() {
    for (const list of new Set(todos.value.map((x) => x.value.list))) {
      const group = sortedByOrder(todos.value.filter((x) => x.value.list === list))
      for (const change of repairOrders(group.map((x) => ({ rkey: x.rkey, order: x.value.order ?? 0 })))) {
        const row = todos.value.find((x) => x.rkey === change.rkey)
        if (!row) continue
        const value: TodoValue = { ...row.value, order: change.order, updatedAt: stamp() }
        setTodo(change.rkey, value)
        await save('todo', change.rkey, value)
      }
    }
  }

  function sortedByOrder(rows: TodoRow[]): TodoRow[] {
    return rows.sort(
      (a, b) => (a.value.order ?? 0) - (b.value.order ?? 0) || a.value.createdAt.localeCompare(b.value.createdAt),
    )
  }

  async function load() {
    await reload()
    await repairTodoOrders()
    await ensureList()
    await runRecurrence()
    ready.value = true
  }

  function nextTopOrder(listId: string): number {
    const orders = todos.value.filter((x) => x.value.list === listId).map((x) => x.value.order ?? 0)
    return orders.length ? Math.min(...orders) - 1 : 0
  }

  async function bumpCreated() {
    created.value++
    await setMeta(CREATED_KEY, created.value)
  }

  async function doAddTodo(text: string, options: { listId?: string; rule?: RuleInput } = {}): Promise<string | null> {
    const clean = text.trim().replace(/\s+/g, ' ')
    const listId = options.listId ?? activeListId.value
    if (!clean || !listId) return null
    if (options.rule) {
      await doAddRule(clean, listId, options.rule)
      return null
    }
    const rkey = newRkey()
    const value: TodoValue = { list: listId, text: clean, done: false, order: nextTopOrder(listId), createdAt: stamp() }
    setTodo(rkey, value)
    await save('todo', rkey, value)
    await bumpCreated()
    return rkey
  }

  async function doToggleTodo(rkey: string) {
    const row = todos.value.find((x) => x.rkey === rkey)
    if (!row) return
    const now = stamp()
    const done = !row.value.done
    const { doneAt: _doneAt, ...rest } = row.value
    const value: TodoValue = { ...rest, done, ...(done ? { doneAt: now } : {}), updatedAt: now }
    setTodo(rkey, value)
    await save('todo', rkey, value)
  }

  async function doEditTodo(rkey: string, text: string) {
    const row = todos.value.find((x) => x.rkey === rkey)
    const clean = text.trim().replace(/\s+/g, ' ')
    if (!row || !clean || clean === row.value.text) return
    const value: TodoValue = { ...row.value, text: clean, updatedAt: stamp() }
    setTodo(rkey, value)
    await save('todo', rkey, value)
  }

  async function doUpdateTodo(rkey: string, patch: TodoPatch) {
    const row = todos.value.find((x) => x.rkey === rkey)
    if (!row) return
    const { text, notes, link, dueOn, remindAt, list } = patch
    const next: TodoValue = { ...row.value, updatedAt: stamp() }
    const clean = text?.trim().replace(/\s+/g, ' ')
    if (clean) next.text = clean
    const apply = <K extends 'notes' | 'link' | 'dueOn' | 'remindAt'>(key: K, value: string | null | undefined) => {
      if (value === undefined) return
      const trimmed = value?.trim()
      if (trimmed) next[key] = trimmed
      else delete next[key]
    }
    apply('notes', notes)
    apply('link', link)
    apply('dueOn', dueOn)
    apply('remindAt', remindAt)
    if (list && list !== row.value.list) {
      next.list = list
      next.order = nextTopOrder(list)
    }
    setTodo(rkey, next)
    await save('todo', rkey, next)
  }

  async function doRemoveTodo(rkey: string) {
    todos.value = todos.value.filter((x) => x.rkey !== rkey)
    await drop('todo', rkey)
  }

  async function doMoveTodo(rkey: string, listId: string) {
    const row = todos.value.find((x) => x.rkey === rkey)
    if (!row || row.value.list === listId) return
    const value: TodoValue = { ...row.value, list: listId, order: nextTopOrder(listId), updatedAt: stamp() }
    setTodo(rkey, value)
    await save('todo', rkey, value)
  }

  async function doReorderTodo(rkey: string, targetIndex: number) {
    const row = todos.value.find((x) => x.rkey === rkey)
    if (!row) return
    const group = sortedByOrder(
      todos.value.filter((x) => x.value.list === row.value.list && x.value.done === row.value.done),
    ).map((x) => ({ rkey: x.rkey, order: x.value.order ?? 0 }))
    const now = stamp()
    for (const change of planReorder(group, rkey, targetIndex)) {
      const current = todos.value.find((x) => x.rkey === change.rkey)
      if (!current) continue
      const value: TodoValue = { ...current.value, order: change.order, updatedAt: now }
      setTodo(change.rkey, value)
      await save('todo', change.rkey, value)
    }
  }

  async function doClearDone(listId: string) {
    const done = todos.value.filter((x) => x.value.list === listId && x.value.done)
    for (const row of done) await doRemoveTodo(row.rkey)
  }

  async function doAddList(name: string): Promise<string | null> {
    const clean = name.trim().replace(/\s+/g, ' ')
    if (!clean) return null
    const rkey = newRkey()
    const order = Math.max(-1, ...lists.value.map((l) => l.value.order ?? 0)) + 1
    const value: ListValue = { name: clean, order, createdAt: stamp() }
    setList(rkey, value)
    await save('list', rkey, value)
    setActiveList(rkey)
    return rkey
  }

  async function doRenameList(rkey: string, name: string) {
    const row = lists.value.find((l) => l.rkey === rkey)
    const clean = name.trim().replace(/\s+/g, ' ')
    if (!row || !clean || clean === row.value.name) return
    const value: ListValue = { ...row.value, name: clean, updatedAt: stamp() }
    setList(rkey, value)
    await save('list', rkey, value)
  }

  async function doRemoveList(rkey: string) {
    if (activeLists.value.length <= 1) return
    for (const row of todos.value.filter((x) => x.value.list === rkey)) await doRemoveTodo(row.rkey)
    for (const row of rules.value.filter((x) => x.value.list === rkey)) await doRemoveRule(row.rkey)
    lists.value = lists.value.filter((l) => l.rkey !== rkey)
    await drop('list', rkey)
    if (storedActive.value === rkey) storedActive.value = ''
  }

  async function doAddRule(text: string, listId: string, input: RuleInput): Promise<string> {
    const rkey = newRkey()
    const value: RecurrenceValue = toPlain({ ...input, list: listId, text, createdAt: stamp() })
    setRule(rkey, value)
    await save('recurrence', rkey, value)
    await runRecurrence()
    return rkey
  }

  async function doUpdateRule(rkey: string, patch: Partial<Omit<RecurrenceValue, 'createdAt'>>) {
    const row = rules.value.find((r) => r.rkey === rkey)
    if (!row) return
    const value: RecurrenceValue = { ...row.value, ...patch, updatedAt: stamp() }
    setRule(rkey, value)
    await save('recurrence', rkey, value)
    await runRecurrence()
  }

  async function doRemoveRule(rkey: string) {
    rules.value = rules.value.filter((r) => r.rkey !== rkey)
    await drop('recurrence', rkey)
  }

  function snapshot(): Snapshot {
    const map: Snapshot = new Map()
    for (const row of lists.value) map.set(snapshotKey('list', row.rkey), row.value)
    for (const row of todos.value) map.set(snapshotKey('todo', row.rkey), row.value)
    for (const row of rules.value) map.set(snapshotKey('recurrence', row.rkey), row.value)
    return map
  }

  function track<T>(job: () => Promise<T>): Promise<T> {
    return history.track(snapshot, job)
  }

  function addTodo(text: string, options: { listId?: string; rule?: RuleInput } = {}) {
    return track(() => doAddTodo(text, options))
  }
  function toggleTodo(rkey: string) {
    return track(() => doToggleTodo(rkey))
  }
  function editTodo(rkey: string, text: string) {
    return track(() => doEditTodo(rkey, text))
  }
  function updateTodo(rkey: string, patch: TodoPatch) {
    return track(() => doUpdateTodo(rkey, patch))
  }
  function removeTodo(rkey: string) {
    return track(() => doRemoveTodo(rkey))
  }
  function moveTodo(rkey: string, listId: string) {
    return track(() => doMoveTodo(rkey, listId))
  }
  function reorderTodo(rkey: string, targetIndex: number) {
    return track(() => doReorderTodo(rkey, targetIndex))
  }
  function clearDone(listId: string) {
    return track(() => doClearDone(listId))
  }
  function addList(name: string) {
    return track(() => doAddList(name))
  }
  function renameList(rkey: string, name: string) {
    return track(() => doRenameList(rkey, name))
  }
  function removeList(rkey: string) {
    return track(() => doRemoveList(rkey))
  }
  function addRule(text: string, listId: string, input: RuleInput) {
    return track(() => doAddRule(text, listId, input))
  }
  function updateRule(rkey: string, patch: Partial<Omit<RecurrenceValue, 'createdAt'>>) {
    return track(() => doUpdateRule(rkey, patch))
  }
  function removeRule(rkey: string) {
    return track(() => doRemoveRule(rkey))
  }

  async function applyChanges(changes: Change[], direction: 'undo' | 'redo') {
    for (const { collection, rkey, before, after } of changes) {
      const target = direction === 'undo' ? before : after
      if (target === null) {
        if (collection === 'list') lists.value = lists.value.filter((x) => x.rkey !== rkey)
        else if (collection === 'todo') todos.value = todos.value.filter((x) => x.rkey !== rkey)
        else rules.value = rules.value.filter((x) => x.rkey !== rkey)
        await drop(collection, rkey)
        continue
      }
      const value = { ...(target as object), updatedAt: stamp() }
      if (collection === 'list') setList(rkey, value as ListValue)
      else if (collection === 'todo') setTodo(rkey, value as TodoValue)
      else setRule(rkey, value as RecurrenceValue)
      await save(collection, rkey, value as never)
    }
  }

  let running: Promise<void> | null = null

  function runRecurrence(now = new Date()): Promise<void> {
    if (running) return running
    const current = generate(now).finally(() => {
      if (running === current) running = null
    })
    running = current
    return current
  }

  async function generate(now: Date) {
    let n = 0
    const plan = planGeneration(
      rules.value.filter((r) => !r.value.paused),
      new Set(todos.value.map((x) => x.rkey)),
      dayKey(now),
      now.toISOString(),
      () => nextTopOrderAfter(n++),
    )
    for (const todo of plan.todos) {
      setTodo(todo.rkey, todo.value)
      await save('todo', todo.rkey, todo.value)
    }
    for (const update of plan.rules) {
      const row = rules.value.find((r) => r.rkey === update.rkey)
      if (!row) continue
      const value: RecurrenceValue = { ...row.value, lastGeneratedOn: update.lastGeneratedOn }
      setRule(update.rkey, value)
      await save('recurrence', update.rkey, value)
    }
  }

  function nextTopOrderAfter(offset: number): number {
    const orders = todos.value.map((x) => x.value.order ?? 0)
    return (orders.length ? Math.min(...orders) : 0) - 1 - offset
  }

  async function refresh() {
    await reload()
    await repairTodoOrders()
    await ensureList()
    await runRecurrence()
  }

  return {
    lists,
    todos,
    rules,
    ready,
    created,
    activeLists,
    activeListId,
    activeList,
    setActiveList,
    load,
    refresh,
    addTodo,
    toggleTodo,
    editTodo,
    updateTodo,
    removeTodo,
    moveTodo,
    reorderTodo,
    clearDone,
    addList,
    renameList,
    removeList,
    addRule,
    updateRule,
    removeRule,
    runRecurrence,
    applyChanges,
  }
}
