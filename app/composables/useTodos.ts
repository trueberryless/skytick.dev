import { dayKey } from '~/utils/day'
import { getDb, getMeta, setMeta, tableFor, toPlain, type Row } from '~/utils/db'
import { DEFAULT_LIST_KEY } from '~/composables/useSync'
import { newRkey, planGeneration } from '~/utils/recurrence'
import type { CollectionName, ListValue, RecurrenceValue, TodoValue } from '~/utils/records'
import { stamp } from '~/utils/records'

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

  async function load() {
    await reload()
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

  async function addTodo(text: string, options: { listId?: string; rule?: RuleInput } = {}): Promise<string | null> {
    const clean = text.trim().replace(/\s+/g, ' ')
    const listId = options.listId ?? activeListId.value
    if (!clean || !listId) return null
    if (options.rule) {
      await addRule(clean, listId, options.rule)
      return null
    }
    const rkey = newRkey()
    const value: TodoValue = { list: listId, text: clean, done: false, order: nextTopOrder(listId), createdAt: stamp() }
    setTodo(rkey, value)
    await save('todo', rkey, value)
    await bumpCreated()
    return rkey
  }

  async function toggleTodo(rkey: string) {
    const row = todos.value.find((x) => x.rkey === rkey)
    if (!row) return
    const now = stamp()
    const done = !row.value.done
    const { doneAt: _doneAt, ...rest } = row.value
    const value: TodoValue = { ...rest, done, ...(done ? { doneAt: now } : {}), updatedAt: now }
    setTodo(rkey, value)
    await save('todo', rkey, value)
  }

  async function editTodo(rkey: string, text: string) {
    const row = todos.value.find((x) => x.rkey === rkey)
    const clean = text.trim().replace(/\s+/g, ' ')
    if (!row || !clean || clean === row.value.text) return
    const value: TodoValue = { ...row.value, text: clean, updatedAt: stamp() }
    setTodo(rkey, value)
    await save('todo', rkey, value)
  }

  async function updateTodo(rkey: string, patch: TodoPatch) {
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

  async function removeTodo(rkey: string) {
    todos.value = todos.value.filter((x) => x.rkey !== rkey)
    await drop('todo', rkey)
  }

  async function moveTodo(rkey: string, listId: string) {
    const row = todos.value.find((x) => x.rkey === rkey)
    if (!row || row.value.list === listId) return
    const value: TodoValue = { ...row.value, list: listId, order: nextTopOrder(listId), updatedAt: stamp() }
    setTodo(rkey, value)
    await save('todo', rkey, value)
  }

  async function clearDone(listId: string) {
    const done = todos.value.filter((x) => x.value.list === listId && x.value.done)
    for (const row of done) await removeTodo(row.rkey)
  }

  async function addList(name: string): Promise<string | null> {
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

  async function renameList(rkey: string, name: string) {
    const row = lists.value.find((l) => l.rkey === rkey)
    const clean = name.trim().replace(/\s+/g, ' ')
    if (!row || !clean || clean === row.value.name) return
    const value: ListValue = { ...row.value, name: clean, updatedAt: stamp() }
    setList(rkey, value)
    await save('list', rkey, value)
  }

  async function removeList(rkey: string) {
    if (activeLists.value.length <= 1) return
    for (const row of todos.value.filter((x) => x.value.list === rkey)) await removeTodo(row.rkey)
    for (const row of rules.value.filter((x) => x.value.list === rkey)) await removeRule(row.rkey)
    lists.value = lists.value.filter((l) => l.rkey !== rkey)
    await drop('list', rkey)
    if (storedActive.value === rkey) storedActive.value = ''
  }

  async function addRule(text: string, listId: string, input: RuleInput): Promise<string> {
    const rkey = newRkey()
    const value: RecurrenceValue = toPlain({ ...input, list: listId, text, createdAt: stamp() })
    setRule(rkey, value)
    await save('recurrence', rkey, value)
    await runRecurrence()
    return rkey
  }

  async function updateRule(rkey: string, patch: Partial<Omit<RecurrenceValue, 'createdAt'>>) {
    const row = rules.value.find((r) => r.rkey === rkey)
    if (!row) return
    const value: RecurrenceValue = { ...row.value, ...patch, updatedAt: stamp() }
    setRule(rkey, value)
    await save('recurrence', rkey, value)
    await runRecurrence()
  }

  async function removeRule(rkey: string) {
    rules.value = rules.value.filter((r) => r.rkey !== rkey)
    await drop('recurrence', rkey)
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
    clearDone,
    addList,
    renameList,
    removeList,
    addRule,
    updateRule,
    removeRule,
    runRecurrence,
  }
}
