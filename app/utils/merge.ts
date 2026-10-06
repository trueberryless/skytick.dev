import type { Row } from '~/utils/db'
import type { ListValue, RecurrenceValue, TodoValue } from '~/utils/records'

export interface MergeInput {
  lists: Row<ListValue>[]
  todos: Row<TodoValue>[]
  rules: Row<RecurrenceValue>[]
  defaultListRkey?: string
}

export interface MergePlan {
  removedLists: { rkey: string; synced: boolean }[]
  removedTodos: { rkey: string; synced: boolean }[]
  removedRules: { rkey: string; synced: boolean }[]
  movedTodos: { rkey: string; patch: Partial<Pick<TodoValue, 'list' | 'recurrence'>> }[]
  movedRules: { rkey: string; list: string }[]
}

export function normalizeName(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase()
}

function byAge(a: Row<ListValue>, b: Row<ListValue>): number {
  return (
    Number(b.synced) - Number(a.synced) ||
    a.value.createdAt.localeCompare(b.value.createdAt) ||
    a.rkey.localeCompare(b.rkey)
  )
}

function ruleKey(rule: RecurrenceValue, list: string): string {
  return JSON.stringify([
    list,
    normalizeName(rule.text),
    rule.freq,
    rule.interval,
    [...(rule.weekdays ?? [])].sort(),
    rule.monthDay ?? null,
    rule.remindHour ?? null,
  ])
}

function todoKey(todo: TodoValue, list: string): string {
  return JSON.stringify([list, normalizeName(todo.text), todo.done, todo.dueOn ?? null, todo.occurrenceOn ?? null])
}

export function planMerge({ lists, todos, rules, defaultListRkey }: MergeInput): MergePlan {
  const plan: MergePlan = { removedLists: [], removedTodos: [], removedRules: [], movedTodos: [], movedRules: [] }
  const target = new Map<string, string>()
  const gone = new Set<string>()
  const hasChildren = (rkey: string) =>
    todos.some((t) => t.value.list === rkey) || rules.some((r) => r.value.list === rkey)

  const pristine = lists.find((l) => l.rkey === defaultListRkey)
  if (pristine && !pristine.synced && !hasChildren(pristine.rkey) && lists.some((l) => l !== pristine && l.synced)) {
    gone.add(pristine.rkey)
  }

  const groups = new Map<string, Row<ListValue>[]>()
  for (const list of lists) {
    if (gone.has(list.rkey)) continue
    const key = normalizeName(list.value.name)
    groups.set(key, [...(groups.get(key) ?? []), list])
  }
  for (const group of groups.values()) {
    if (group.length < 2) continue
    const [keep, ...rest] = [...group].sort(byAge)
    for (const list of rest) {
      gone.add(list.rkey)
      target.set(list.rkey, keep!.rkey)
    }
  }
  for (const list of lists) if (gone.has(list.rkey)) plan.removedLists.push({ rkey: list.rkey, synced: list.synced })

  const listOf = (rkey: string) => target.get(rkey) ?? rkey

  for (const rule of rules) {
    if (listOf(rule.value.list) !== rule.value.list) {
      plan.movedRules.push({ rkey: rule.rkey, list: listOf(rule.value.list) })
    }
  }

  const syncedRules = new Map<string, string>()
  for (const rule of rules) {
    if (rule.synced) syncedRules.set(ruleKey(rule.value, listOf(rule.value.list)), rule.rkey)
  }
  const ruleRemap = new Map<string, string>()
  for (const rule of rules) {
    if (rule.synced) continue
    const twin = syncedRules.get(ruleKey(rule.value, listOf(rule.value.list)))
    if (!twin) continue
    ruleRemap.set(rule.rkey, twin)
    plan.removedRules.push({ rkey: rule.rkey, synced: false })
  }

  const occurrences = new Set(
    todos.filter((t) => t.synced && t.value.recurrence).map((t) => `${t.value.recurrence}@${t.value.occurrenceOn}`),
  )
  const syncedTodos = new Set(todos.filter((t) => t.synced).map((t) => todoKey(t.value, listOf(t.value.list))))
  for (const todo of todos) {
    if (todo.synced) continue
    const list = listOf(todo.value.list)
    const remapped = todo.value.recurrence ? ruleRemap.get(todo.value.recurrence) : undefined
    const duplicate =
      syncedTodos.has(todoKey(todo.value, list)) ||
      (remapped !== undefined && occurrences.has(`${remapped}@${todo.value.occurrenceOn}`))
    if (duplicate) {
      plan.removedTodos.push({ rkey: todo.rkey, synced: false })
      continue
    }
    const patch: MergePlan['movedTodos'][number]['patch'] = {}
    if (list !== todo.value.list) patch.list = list
    if (remapped) patch.recurrence = remapped
    if (Object.keys(patch).length) plan.movedTodos.push({ rkey: todo.rkey, patch })
  }
  for (const todo of todos) {
    if (!todo.synced) continue
    const list = listOf(todo.value.list)
    if (list !== todo.value.list) plan.movedTodos.push({ rkey: todo.rkey, patch: { list } })
  }
  return plan
}
