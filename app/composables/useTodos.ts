import { DEFAULT_LIST_KEY } from '~/composables/useSync'
import { dayKey } from '~/utils/day'
import type { Row } from '~/utils/db'
import { getDb, getMeta, setMeta, tableFor, toPlain } from '~/utils/db'
import type { Change, Snapshot } from '~/utils/history'
import { snapshotKey } from '~/utils/history'
import type { Home, Visibility } from '~/utils/home'
import type { ImportPlan } from '~/utils/import/plan'
import { isOwnHome, sharedHome, sharedRefOf, targetFor, visibilityOf } from '~/utils/home'
import type { ListIcon } from '~/utils/listIcons'
import { planReorder, repairOrders } from '~/utils/order'
import type { CollectionName, ListValue, RecurrenceValue, TodoValue } from '~/utils/records'
import { stamp } from '~/utils/records'
import { newRkey, planGeneration } from '~/utils/recurrence'
import type { SharedRef } from '~/utils/shared-backend'
import { sharedBackend } from '~/utils/shared-backend'

export type ListRow = Row<ListValue>
export type TodoRow = Row<TodoValue>
export type RuleRow = Row<RecurrenceValue>

export const STARRED_VIEW = 'starred'

const CREATED_KEY = 'created'
const ACTIVE_KEY = 'skytick-active-list'

export type RuleInput = Pick<
  RecurrenceValue,
  'freq' | 'interval' | 'weekdays' | 'monthDay' | 'remindHour' | 'startOn' | 'endOn' | 'lastGeneratedOn'
>

export interface TodoPatch {
  dueOn?: string | null
  link?: string | null
  list?: string
  notes?: string | null
  occurrenceOn?: string
  recurrence?: string
  remindAt?: string | null
  starred?: boolean
  text?: string
}

export interface AddTodoOptions {
  dueOn?: string
  first?: boolean
  listId?: string
  parent?: string
  rule?: RuleInput
  starred?: boolean
}

type Value<C extends CollectionName> = C extends 'list' ? ListValue : C extends 'todo' ? TodoValue : RecurrenceValue

export function useTodos() {
  const { $i18n } = useNuxtApp()
  const t = $i18n.t
  const sync = useSync()
  const history = useHistoryLog()
  const user = useAuthUser()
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
    if (storedActive.value === STARRED_VIEW) return STARRED_VIEW
    const stored = activeLists.value.find((l) => l.rkey === storedActive.value)
    return (stored ?? activeLists.value[0])?.rkey ?? ''
  })
  const activeList = computed(() => activeLists.value.find((l) => l.rkey === activeListId.value) ?? null)
  const firstListId = computed(() => activeLists.value[0]?.rkey ?? '')

  function setActiveList(rkey: string) {
    storedActive.value = rkey
  }

  function listById(rkey: string): ListRow | undefined {
    return lists.value.find((l) => l.rkey === rkey)
  }

  function homeOfList(rkey: string): Home {
    return listById(rkey)?.home ?? 'private'
  }

  function homeFor(collection: CollectionName, rkey: string, value: unknown): Home {
    if (collection === 'list') return homeOfList(rkey)
    return homeOfList((value as { list: string }).list)
  }

  function isOwner(listId: string): boolean {
    return isOwnHome(homeOfList(listId), user.value?.did)
  }

  async function save<C extends CollectionName>(collection: C, rkey: string, value: Value<C>, home?: Home) {
    const plain = toPlain(value) as Value<C>
    if ('order' in plain && typeof plain.order === 'number' && !Number.isInteger(plain.order)) {
      plain.order = Math.floor(plain.order)
    }
    const where = home ?? homeFor(collection, rkey, plain)
    const row: Row<unknown> = { rkey, value: plain, synced: false }
    if (collection === 'list') row.home = where
    await tableFor(collection).put(row)
    await sync.enqueue({ op: 'put', collection, rkey, value: plain, target: targetFor(where) })
  }

  async function drop(collection: CollectionName, rkey: string, value: unknown, home?: Home) {
    const where = home ?? homeFor(collection, rkey, value)
    await tableFor(collection).delete(rkey)
    await sync.enqueue({ op: 'delete', collection, rkey, value, target: targetFor(where) })
  }

  async function dropMoved(rkey: string, value: TodoValue, from: Home) {
    await tableFor('todo').delete(rkey)
    await sync.enqueue({ op: 'delete', collection: 'todo', rkey, value, target: targetFor(from), moved: true })
  }

  function upsert<T>(rows: Row<T>[], row: Row<T>): Row<T>[] {
    const next = rows.filter((r) => r.rkey !== row.rkey)
    next.push(row)
    return next
  }

  function setList(rkey: string, value: ListValue, home?: Home) {
    lists.value = upsert(lists.value, { rkey, value, synced: false, home: home ?? homeOfList(rkey) })
  }
  let written: Set<string> | null = null

  function setTodo(rkey: string, value: TodoValue) {
    written?.add(rkey)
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
    setList(rkey, value, 'private')
    await save('list', rkey, value, 'private')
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
    await sync.migrateHomes()
    await reload()
    await repairTodoOrders()
    await ensureList()
    await runRecurrence()
    ready.value = true
  }

  function nextTopOrder(listId: string, parent?: string): number {
    const orders = todos.value
      .filter((x) => x.value.list === listId && x.value.parent === parent)
      .map((x) => x.value.order ?? 0)
    return orders.length ? Math.min(...orders) - 1 : 0
  }

  function nextBottomOrder(listId: string, parent: string): number {
    const orders = todos.value
      .filter((x) => x.value.list === listId && x.value.parent === parent)
      .map((x) => x.value.order ?? 0)
    return orders.length ? Math.max(...orders) + 1 : 0
  }

  async function bumpCreated() {
    created.value++
    await setMeta(CREATED_KEY, created.value)
  }

  function resolveListId(listId?: string): string {
    const id = listId ?? activeListId.value
    return id === STARRED_VIEW ? firstListId.value : id
  }

  async function doAddTodo(text: string, options: AddTodoOptions = {}): Promise<string | null> {
    const clean = text.trim().replace(/\s+/g, ' ')
    const listId = resolveListId(options.listId)
    if (!clean || !listId) return null
    if (options.rule) {
      const rule = await doAddRule(clean, listId, options.rule)
      await bumpCreated()
      return rule
    }
    const rkey = newRkey()
    const value: TodoValue = {
      list: listId,
      text: clean,
      done: false,
      order:
        options.parent && !options.first
          ? nextBottomOrder(listId, options.parent)
          : nextTopOrder(listId, options.parent),
      ...(options.parent ? { parent: options.parent } : {}),
      ...(options.dueOn ? { dueOn: options.dueOn } : {}),
      ...(options.starred || (options.listId ?? activeListId.value) === STARRED_VIEW ? { starred: true } : {}),
      createdAt: stamp(),
    }
    await withRollback(listId, async () => {
      await reopenParentOf(value, value.createdAt)
      setTodo(rkey, value)
      await save('todo', rkey, value)
    })
    await bumpCreated()
    return rkey
  }

  async function doDiscardAdded(rkey: string) {
    for (const todo of todos.value.filter((x) => x.value.recurrence === rkey)) await doRemoveTodo(todo.rkey)
    await doRemoveRule(rkey)
    await doRemoveTodo(rkey)
  }

  async function doToggleTodo(rkey: string) {
    const row = todos.value.find((x) => x.rkey === rkey)
    if (!row) return
    const now = stamp()
    const done = !row.value.done
    const together = descendantsOf(rkey)
      .filter((x) => x.value.list === row.value.list)
      .filter((x) => (done ? !x.value.done : x.value.done && !!x.value.doneAt && x.value.doneAt === row.value.doneAt))
      .map((x) => x.rkey)
    await setDone(rkey, done, now)
    for (const child of together) await setDone(child, done, now)
    if (!done) await reopenParentOf(row.value, now)
  }

  async function setDone(rkey: string, done: boolean, now: string) {
    const row = todos.value.find((x) => x.rkey === rkey)
    if (!row || row.value.done === done) return
    const { doneAt: _doneAt, ...rest } = row.value
    const value: TodoValue = { ...rest, done, ...(done ? { doneAt: now } : {}), updatedAt: now }
    setTodo(rkey, value)
    try {
      await save('todo', rkey, value)
    } catch (error) {
      const stored = await getDb()
        .todos.get(rkey)
        .catch(() => undefined)
      setTodo(rkey, stored?.value ?? row.value)
      throw error
    }
  }

  async function reopenParentOf(value: TodoValue, now: string) {
    const seen = new Set<string>()
    let parent = todos.value.find((x) => x.rkey === value.parent && x.value.list === value.list)
    while (parent && !seen.has(parent.rkey)) {
      seen.add(parent.rkey)
      if (parent.value.done) await setDone(parent.rkey, false, now)
      const next = parent.value.parent
      parent = todos.value.find((x) => x.rkey === next && x.value.list === value.list)
    }
  }

  async function doToggleStar(rkey: string) {
    const row = todos.value.find((x) => x.rkey === rkey)
    if (!row) return
    const { starred, ...rest } = row.value
    const value: TodoValue = { ...rest, ...(starred ? {} : { starred: true }), updatedAt: stamp() }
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
    const { text, notes, link, dueOn, remindAt, list, starred, recurrence, occurrenceOn } = patch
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
    if (recurrence) next.recurrence = recurrence
    if (occurrenceOn) next.occurrenceOn = occurrenceOn
    if (starred !== undefined) {
      if (starred) next.starred = true
      else delete next.starred
    }
    if (list && list !== row.value.list) {
      await doMoveTodo(rkey, list, next)
      return
    }
    setTodo(rkey, next)
    await save('todo', rkey, next)
  }

  async function doRemoveTodo(rkey: string) {
    const row = todos.value.find((x) => x.rkey === rkey)
    if (!row) return
    for (const doomed of [row, ...descendantsOf(rkey)].toReversed()) {
      todos.value = todos.value.filter((x) => x.rkey !== doomed.rkey)
      await drop('todo', doomed.rkey, doomed.value)
    }
  }

  async function doMoveTodo(rkey: string, listId: string, base?: TodoValue) {
    const row = todos.value.find((x) => x.rkey === rkey)
    if (!row || row.value.list === listId) return
    const source = base ?? row.value
    const fromHome = homeOfList(source.list)
    const toHome = homeOfList(listId)
    const { parent: _parent, ...rest } = source
    const value: TodoValue = { ...rest, list: listId, order: nextTopOrder(listId), updatedAt: stamp() }
    const children = descendantsOf(rkey)
    setTodo(rkey, value)
    if (targetFor(fromHome) !== targetFor(toHome)) await dropMoved(rkey, row.value, fromHome)
    await save('todo', rkey, value, toHome)
    for (const child of children) {
      const moved: TodoValue = { ...child.value, list: listId, updatedAt: stamp() }
      setTodo(child.rkey, moved)
      if (targetFor(fromHome) !== targetFor(toHome)) await dropMoved(child.rkey, child.value, fromHome)
      await save('todo', child.rkey, moved, toHome)
    }
  }

  function descendantsOf(rkey: string): TodoRow[] {
    const list = todos.value.find((x) => x.rkey === rkey)?.value.list
    const found: TodoRow[] = []
    const seen = new Set([rkey])
    const queue = [rkey]
    while (queue.length) {
      const parent = queue.shift()!
      for (const row of todos.value) {
        if (row.value.parent !== parent || row.value.list !== list || seen.has(row.rkey)) continue
        seen.add(row.rkey)
        found.push(row)
        queue.push(row.rkey)
      }
    }
    return found
  }

  async function doReorderTodo(rkey: string, targetIndex: number) {
    const row = todos.value.find((x) => x.rkey === rkey)
    if (!row) return
    const group = sortedByOrder(
      todos.value.filter(
        (x) =>
          x.value.list === row.value.list && x.value.done === row.value.done && x.value.parent === row.value.parent,
      ),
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

  async function reorderWithRollback(rkey: string, targetIndex: number) {
    const row = todos.value.find((x) => x.rkey === rkey)
    if (row) await withRollback(row.value.list, () => doReorderTodo(rkey, targetIndex))
  }

  async function doSetParent(rkey: string, parent: string | null): Promise<boolean> {
    const row = todos.value.find((x) => x.rkey === rkey)
    if (!row) return false
    if ((row.value.parent ?? null) === parent) return true
    return withRollback(row.value.list, () => setParentOf(row, parent))
  }

  async function setParentOf(row: TodoRow, parent: string | null): Promise<boolean> {
    const rkey = row.rkey
    const former = row.value.parent
    if (!(await reparent(row, parent))) return false
    if (parent) return true
    const siblings = sortedByOrder(
      todos.value.filter((x) => x.value.list === row.value.list && x.value.done === row.value.done && !x.value.parent),
    )
    const after = siblings.findIndex((x) => x.rkey === former)
    if (after >= 0) await doReorderTodo(rkey, after)
    return true
  }

  async function doPlaceTodo(
    rkey: string,
    parent: string | null,
    targetIndex: number,
    amongOpen = false,
  ): Promise<boolean> {
    const row = todos.value.find((x) => x.rkey === rkey)
    if (!row) return false
    return withRollback(row.value.list, () => placeAt(row, parent, targetIndex, amongOpen))
  }

  async function placeAt(
    row: TodoRow,
    parent: string | null,
    targetIndex: number,
    amongOpen: boolean,
  ): Promise<boolean> {
    const rkey = row.rkey
    if ((row.value.parent ?? null) !== parent && !(await reparent(row, parent))) return false
    if (!parent || amongOpen) {
      await doReorderTodo(rkey, targetIndex)
      return true
    }
    const siblings = sortedByOrder(
      todos.value.filter((x) => x.value.list === row.value.list && x.value.parent === parent),
    )
    const now = stamp()
    for (const change of planReorder(
      siblings.map((x) => ({ rkey: x.rkey, order: x.value.order ?? 0 })),
      rkey,
      targetIndex,
    )) {
      const current = todos.value.find((x) => x.rkey === change.rkey)
      if (!current) continue
      const value: TodoValue = { ...current.value, order: change.order, updatedAt: now }
      setTodo(change.rkey, value)
      await save('todo', change.rkey, value)
    }
    return true
  }

  async function reparent(row: TodoRow, parent: string | null): Promise<boolean> {
    const main = parent ? todos.value.find((x) => x.rkey === parent) : undefined
    if (parent && !canNest(row, main)) return false
    const now = stamp()
    const { parent: _former, ...rest } = row.value
    const value: TodoValue = parent
      ? { ...rest, parent, order: nextBottomOrder(row.value.list, parent), updatedAt: now }
      : { ...rest, order: nextTopOrder(row.value.list), updatedAt: now }
    if (parent && !value.done) await reopenParentOf(value, now)
    setTodo(row.rkey, value)
    await save('todo', row.rkey, value)
    return true
  }

  async function withRollback<T>(listId: string, job: () => Promise<T>): Promise<T> {
    const before = new Map(todos.value.filter((x) => x.value.list === listId).map((x) => [x.rkey, x.value]))
    const outer = written
    const touched = new Set<string>()
    written = touched
    try {
      return await job()
    } catch (error) {
      written = outer
      const now = stamp()
      for (const rkey of touched) {
        const value = before.get(rkey)
        if (!value) {
          todos.value = todos.value.filter((x) => x.rkey !== rkey)
          await getDb()
            .todos.delete(rkey)
            .catch(() => {})
          continue
        }
        const restored: TodoValue = { ...value, updatedAt: now }
        setTodo(rkey, restored)
        try {
          await save('todo', rkey, restored)
        } catch {
          const stored = await getDb()
            .todos.get(rkey)
            .catch(() => undefined)
          if (stored) setTodo(rkey, stored.value)
        }
      }
      throw error
    } finally {
      written = outer
      for (const rkey of touched) outer?.add(rkey)
    }
  }

  function canNest(row: TodoRow, main: TodoRow | undefined): main is TodoRow {
    if (!main || main.value.list !== row.value.list) return false
    return main.rkey !== row.rkey && !descendantsOf(row.rkey).some((x) => x.rkey === main.rkey)
  }

  async function doTransferTodo(rkey: string, listId: string, targetIndex: number, _parent?: string) {
    const row = todos.value.find((x) => x.rkey === rkey)
    if (!row) return
    const main = _parent ? todos.value.find((x) => x.rkey === _parent && x.value.list === listId) : undefined
    const parent =
      main && main.rkey !== rkey && !descendantsOf(rkey).some((x) => x.rkey === main.rkey) ? main.rkey : undefined
    if (row.value.list !== listId) await doMoveTodo(rkey, listId)
    if (parent) await doPlaceTodo(rkey, parent, targetIndex, true)
    else await doReorderTodo(rkey, targetIndex)
  }

  async function doReorderList(rkey: string, targetIndex: number) {
    const group = activeLists.value.map((l) => ({ rkey: l.rkey, order: l.value.order ?? 0 }))
    const now = stamp()
    for (const change of planReorder(group, rkey, targetIndex)) {
      const row = listById(change.rkey)
      if (!row) continue
      const value: ListValue = { ...row.value, order: change.order, updatedAt: now }
      setList(change.rkey, value)
      await save('list', change.rkey, value)
    }
  }

  async function doClearDone(listId: string) {
    const inList = todos.value.filter((x) => x.value.list === listId)
    const children = new Map<string, TodoRow[]>()
    for (const row of inList) {
      const { parent } = row.value
      if (parent) children.set(parent, [...(children.get(parent) ?? []), row])
    }
    const doomed = new Set(inList.filter((x) => x.value.done))
    for (const row of doomed) {
      for (const child of children.get(row.rkey) ?? []) doomed.add(child)
    }
    if (!doomed.size) return
    const home = homeOfList(listId)
    await sync.deleteAndEnqueue(
      'todo',
      [...doomed].map(({ rkey, value }) => ({ home, rkey, value })),
    )
    const removed = new Set([...doomed].map((x) => x.rkey))
    todos.value = todos.value.filter((x) => !removed.has(x.rkey))
  }

  async function doAddList(name: string): Promise<string | null> {
    const clean = name.trim().replace(/\s+/g, ' ')
    if (!clean) return null
    const rkey = newRkey()
    const order = Math.max(-1, ...lists.value.map((l) => l.value.order ?? 0)) + 1
    const value: ListValue = { name: clean, order, createdAt: stamp() }
    setList(rkey, value, 'private')
    await save('list', rkey, value, 'private')
    setActiveList(rkey)
    return rkey
  }

  async function doRenameList(rkey: string, name: string) {
    const row = listById(rkey)
    const clean = name.trim().replace(/\s+/g, ' ')
    if (!row || !clean || clean === row.value.name) return
    const value: ListValue = { ...row.value, name: clean, updatedAt: stamp() }
    setList(rkey, value)
    await save('list', rkey, value)
  }

  async function doSetListIcon(rkey: string, icon: ListIcon | undefined) {
    const row = listById(rkey)
    if (!row || row.value.icon === icon) return
    const value: ListValue = { ...row.value, icon, updatedAt: stamp() }
    if (!icon) delete value.icon
    setList(rkey, value)
    await save('list', rkey, value)
  }

  async function doRemoveList(rkey: string) {
    if (activeLists.value.length <= 1) return
    const row = listById(rkey)
    if (!row) return
    const ref = sharedRefOf(row.home)
    if (ref) {
      await leaveOrDestroy(rkey, ref)
      return
    }
    for (const todo of todos.value.filter((x) => x.value.list === rkey)) await doRemoveTodo(todo.rkey)
    for (const rule of rules.value.filter((x) => x.value.list === rkey)) await doRemoveRule(rule.rkey)
    lists.value = lists.value.filter((l) => l.rkey !== rkey)
    await drop('list', rkey, row.value, row.home)
    if (storedActive.value === rkey) storedActive.value = ''
  }

  async function leaveOrDestroy(rkey: string, ref: SharedRef) {
    const backend = sharedBackend()
    if (!backend) throw new Error('Shared lists are not available.')
    if (ref.authority === user.value?.did) await backend.destroy(ref)
    else await backend.leave(ref)
    await sync.forgetShared(sharedHome(ref))
    lists.value = lists.value.filter((l) => l.rkey !== rkey)
    todos.value = todos.value.filter((x) => x.value.list !== rkey)
    rules.value = rules.value.filter((x) => x.value.list !== rkey)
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
    const value: RecurrenceValue = toPlain({ ...row.value, ...patch, updatedAt: stamp() })
    setRule(rkey, value)
    await save('recurrence', rkey, value)
    await runRecurrence()
  }

  async function doRemoveRule(rkey: string) {
    const row = rules.value.find((r) => r.rkey === rkey)
    if (!row) return
    rules.value = rules.value.filter((r) => r.rkey !== rkey)
    await drop('recurrence', rkey, row.value)
  }

  async function doImport(plan: ImportPlan) {
    const db = getDb()
    const toRows = <T>(rows: { rkey: string; value: T }[]) =>
      rows.map(({ rkey, value }) => ({ rkey, value: toPlain(value), synced: false }))
    const now = stamp()
    const reopened = plan.reopen.flatMap((rkey) => {
      const row = todos.value.find((x) => x.rkey === rkey)
      if (!row) return []
      const { doneAt: _doneAt, ...rest } = row.value
      return [{ rkey, value: { ...rest, done: false, updatedAt: now } }]
    })
    await db.transaction('rw', db.lists, db.todos, db.rules, async () => {
      await db.lists.bulkPut(
        plan.lists.map(({ rkey, value }) => ({ rkey, value: toPlain(value), synced: false, home: 'private' as const })),
      )
      await db.todos.bulkPut([...toRows(plan.todos), ...toRows(reopened)])
      await db.rules.bulkPut(toRows(plan.rules))
    })
    for (const { rkey, value } of plan.lists) setList(rkey, value, 'private')
    const added = new Set(plan.todos.map((row) => row.rkey))
    todos.value = [...todos.value.filter((x) => !added.has(x.rkey)), ...toRows(plan.todos)]
    rules.value = [...rules.value, ...toRows(plan.rules)]
    for (const { rkey, value } of reopened) setTodo(rkey, value)
    await runRecurrence()
    if (plan.lists[0]) setActiveList(plan.lists[0].rkey)
    try {
      await sync.enqueueUnsynced()
      void sync.flush()
    } catch (error) {
      console.error('[skytick] failed to queue the import for sync', error)
    }
  }

  async function setVisibility(rkey: string, visibility: Visibility) {
    const row = listById(rkey)
    const did = user.value?.did
    if (!row || !did || !isOwner(rkey) || visibilityOf(row.home) === visibility) return
    const from = row.home ?? 'private'
    const to: Home = visibility === 'shared' ? sharedHome({ authority: did, skey: rkey }) : visibility
    const children = [
      ...todos.value.filter((x) => x.value.list === rkey).map((x) => ['todo', x] as const),
      ...rules.value.filter((x) => x.value.list === rkey).map((x) => ['recurrence', x] as const),
    ]
    const now = stamp()
    const listValue: ListValue = { ...row.value, updatedAt: now }
    setList(rkey, listValue, to)
    await save('list', rkey, listValue, to)
    for (const [collection, child] of children) {
      await save(collection, child.rkey, child.value as never, to)
    }
    const fromRef = sharedRefOf(from)
    if (fromRef) {
      await sync.flush()
      await sharedBackend()
        ?.destroy(fromRef)
        .catch((err) => console.error('[skytick] failed to delete space', err))
      return
    }
    for (const [collection, child] of children) {
      await sync.enqueue({ op: 'delete', collection, rkey: child.rkey, target: targetFor(from), moved: true })
    }
    await sync.enqueue({ op: 'delete', collection: 'list', rkey, target: targetFor(from), moved: true })
  }

  async function joinShared(ref: SharedRef): Promise<'joined' | 'denied' | 'failed'> {
    const result = await sync.pullShared(ref)
    if (result === 'gone') return 'denied'
    if (result === 'failed') return 'failed'
    await reload()
    const row = listById(ref.skey)
    if (row && ref.authority !== user.value?.did) await save('list', row.rkey, row.value, row.home)
    setActiveList(ref.skey)
    return 'joined'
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

  async function leaveOtherHome(rkey: string, value: TodoValue) {
    const current = todos.value.find((x) => x.rkey === rkey)?.value
    if (!current) return
    const fromHome = homeOfList(current.list)
    if (targetFor(fromHome) !== targetFor(homeOfList(value.list))) await dropMoved(rkey, current, fromHome)
  }

  async function applyChanges(changes: Change[], direction: 'undo' | 'redo') {
    for (const { collection, rkey, before, after } of changes) {
      const target = direction === 'undo' ? before : after
      if (target === null) {
        const current = (direction === 'undo' ? after : before) as object
        if (collection === 'list') lists.value = lists.value.filter((x) => x.rkey !== rkey)
        else if (collection === 'todo') todos.value = todos.value.filter((x) => x.rkey !== rkey)
        else rules.value = rules.value.filter((x) => x.rkey !== rkey)
        await drop(collection, rkey, current)
        continue
      }
      const value = { ...(target as object), updatedAt: stamp() }
      if (collection === 'todo') await leaveOtherHome(rkey, value as TodoValue)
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

  function refresh() {
    return history.enqueue(async () => {
      await reload()
      await repairTodoOrders()
      await ensureList()
      await runRecurrence()
    })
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
    homeOfList,
    isOwner,
    load,
    refresh,
    addTodo: (text: string, options: AddTodoOptions = {}) => track(() => doAddTodo(text, options)),
    discardAdded: (rkey: string) => track(() => doDiscardAdded(rkey)),
    toggleTodo: (rkey: string) => track(() => doToggleTodo(rkey)),
    toggleStar: (rkey: string) => track(() => doToggleStar(rkey)),
    editTodo: (rkey: string, text: string) => track(() => doEditTodo(rkey, text)),
    updateTodo: (rkey: string, patch: TodoPatch) => track(() => doUpdateTodo(rkey, patch)),
    removeTodo: (rkey: string) => track(() => doRemoveTodo(rkey)),
    moveTodo: (rkey: string, listId: string) => track(() => doMoveTodo(rkey, listId)),
    reorderTodo: (rkey: string, targetIndex: number) => track(() => reorderWithRollback(rkey, targetIndex)),
    transferTodo: (rkey: string, listId: string, targetIndex: number, parent?: string) =>
      track(() => doTransferTodo(rkey, listId, targetIndex, parent)),
    setParent: (rkey: string, parent: string | null) => track(() => doSetParent(rkey, parent)),
    placeTodo: (rkey: string, parent: string | null, targetIndex: number, amongOpen?: boolean) =>
      track(() => doPlaceTodo(rkey, parent, targetIndex, amongOpen)),
    reorderList: (rkey: string, targetIndex: number) => track(() => doReorderList(rkey, targetIndex)),
    clearDone: (listId: string) => track(() => doClearDone(listId)),
    addList: (name: string) => track(() => doAddList(name)),
    renameList: (rkey: string, name: string) => track(() => doRenameList(rkey, name)),
    setListIcon: (rkey: string, icon: ListIcon | undefined) => track(() => doSetListIcon(rkey, icon)),
    removeList: (rkey: string) => track(() => doRemoveList(rkey)),
    addRule: (text: string, listId: string, input: RuleInput) => track(() => doAddRule(text, listId, input)),
    updateRule: (rkey: string, patch: Partial<Omit<RecurrenceValue, 'createdAt'>>) =>
      track(() => doUpdateRule(rkey, patch)),
    removeRule: (rkey: string) => track(() => doRemoveRule(rkey)),
    importPlan: (plan: ImportPlan) => track(() => doImport(plan)),
    setVisibility,
    joinShared,
    runRecurrence,
    applyChanges,
  }
}
