import { normalizeList, normalizeRecurrence, normalizeTodo } from '~/utils/records'
import { cleanText, createList, createTask } from './values'
import type { ImportedList, ImportedTask } from './types'

export function isSkytickExport(json: unknown): boolean {
  return (json as { app?: unknown } | null)?.app === 'skytick'
}

export function parseSkytickExport(json: unknown): ImportedList[] {
  const data = json as SkytickExportData
  const lists = (data.lists ?? [])
    .map((raw) => ({ rkey: rkeyOf(raw), value: normalizeList(raw) }))
    .filter(({ value }) => !value.archivedAt && !value.deletedAt)
    .sort((a, b) => (a.value.order ?? 0) - (b.value.order ?? 0))
  const todos = (data.todos ?? [])
    .map((raw) => ({ rkey: rkeyOf(raw), value: normalizeTodo(raw) }))
    .filter(({ value }) => !value.deletedAt && cleanText(value.text))
    .sort((a, b) => (a.value.order ?? 0) - (b.value.order ?? 0))
  const rules = (data.recurrences ?? [])
    .map((raw) => ({ rkey: rkeyOf(raw), value: normalizeRecurrence(raw) }))
    .filter(({ value }) => !value.deletedAt && cleanText(value.text) && value.startOn)

  return lists.map(({ rkey, value }) => {
    const list = createList(value.name || 'Skytick', 'skytick')
    if (value.icon) list.icon = value.icon
    const ruleIndex = new Map<string, number>()
    for (const rule of rules.filter((r) => r.value.list === rkey)) {
      const { createdAt: _c, deletedAt: _d, list: _l, updatedAt: _u, ...rest } = rule.value
      ruleIndex.set(rule.rkey, list.rules.length)
      list.rules.push(rest)
    }
    const own = todos.filter((todo) => todo.value.list === rkey)
    const tasks = new Map<string, ImportedTask>()
    for (const todo of own) tasks.set(todo.rkey, toTask(todo.value, ruleIndex))
    for (const todo of own) {
      const task = tasks.get(todo.rkey)!
      const parent = todo.value.parent ? tasks.get(todo.value.parent) : undefined
      if (parent && parent !== task) parent.children.push(task)
      else list.tasks.push(task)
    }
    return list
  })
}

function toTask(value: ReturnType<typeof normalizeTodo>, ruleIndex: Map<string, number>): ImportedTask {
  const rule = value.recurrence ? ruleIndex.get(value.recurrence) : undefined
  return createTask(cleanText(value.text), {
    createdAt: value.createdAt,
    done: value.done,
    doneAt: value.doneAt,
    dueOn: value.dueOn,
    link: value.link,
    notes: value.notes,
    occurrence: rule !== undefined && value.occurrenceOn ? { rule, on: value.occurrenceOn } : undefined,
    remindAt: value.remindAt,
    starred: value.starred,
  })
}

function rkeyOf(raw: unknown): string {
  const rkey = (raw as { rkey?: unknown } | null)?.rkey
  return typeof rkey === 'string' ? rkey : ''
}

interface SkytickExportData {
  lists?: unknown[]
  recurrences?: unknown[]
  todos?: unknown[]
}
