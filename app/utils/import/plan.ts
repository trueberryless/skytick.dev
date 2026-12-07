import { isListIcon } from '~/utils/listIcons'
import type { ListValue, RecurrenceValue, TodoValue } from '~/utils/records'
import { nextOccurrence, occurrenceRkey, occursOn } from '~/utils/recurrence'
import { dayFromText, toLink } from './values'
import type { ImportedList, ImportedRepeat, ImportedTask } from './types'

const MAX_NAME = 100
const MAX_TEXT = 500
const MAX_NOTES = 2000
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/

export interface ImportOptions {
  includeDone: boolean
  merge: boolean
}

export interface ImportContext {
  lists: { rkey: string; value: ListValue }[]
  newRkey: () => string
  now: string
  rules: { rkey: string; value: RecurrenceValue }[]
  today: string
  todos: { rkey: string; value: TodoValue }[]
}

export interface ImportPlan {
  lists: { rkey: string; value: ListValue }[]
  reopen: string[]
  rules: { rkey: string; value: RecurrenceValue }[]
  skipped: number
  todos: { rkey: string; value: TodoValue }[]
}

export function planImport(imported: ImportedList[], options: ImportOptions, context: ImportContext): ImportPlan {
  const plan: ImportPlan = { lists: [], reopen: [], rules: [], skipped: 0, todos: [] }
  const targets = new Map<string, Target>()
  const taken = new Set(context.todos.map((t) => t.rkey))
  const closed = new Set(context.todos.filter((t) => t.value.done).map((t) => t.rkey))
  const owners = new Map(context.todos.map((t) => [t.rkey, t.value.list]))
  let nextListOrder = Math.max(-1, ...context.lists.map((l) => l.value.order ?? 0)) + 1

  if (options.merge) {
    for (const list of context.lists) {
      const key = nameKey(list.value.name)
      if (!targets.has(key)) targets.set(key, existingTarget(list.rkey, context))
    }
  }

  for (const list of imported) {
    const name = truncate(list.name, MAX_NAME) || 'Skytick'
    let target = options.merge ? targets.get(nameKey(name)) : undefined
    if (!target) {
      const rkey = context.newRkey()
      const value: ListValue = { name, order: nextListOrder++, createdAt: context.now }
      if (isListIcon(list.icon)) value.icon = list.icon
      plan.lists.push({ rkey, value })
      target = emptyTarget(rkey)
      if (options.merge) targets.set(nameKey(name), target)
    }
    const ruleRkeys = addRules(plan, list, target, context)
    addTasks(plan, list.tasks, { closed, context, options, owners, ruleRkeys, taken, target })
  }

  return plan
}

function existingTarget(rkey: string, context: ImportContext): Target {
  const target = emptyTarget(rkey)
  const own = context.todos.filter((t) => t.value.list === rkey)
  for (const todo of own) {
    const parent = todo.value.parent ?? ''
    groupOf(target, parent).set(nameKey(todo.value.text), todo.rkey)
    if (!parent) {
      target.topOrder = Math.min(target.topOrder, todo.value.order ?? 0)
      continue
    }
    target.childOrders.set(parent, Math.max(target.childOrders.get(parent) ?? 0, (todo.value.order ?? 0) + 1))
  }
  for (const rule of context.rules.filter((r) => r.value.list === rkey)) {
    target.rules.set(scheduleKey(rule.value.text, rule.value), rule.rkey)
  }
  return target
}

function emptyTarget(rkey: string): Target {
  return { childOrders: new Map(), groups: new Map(), rkey, rules: new Map(), topOrder: 0 }
}

function groupOf(target: Target, parent: string): Map<string, string> {
  let group = target.groups.get(parent)
  if (!group) {
    group = new Map()
    target.groups.set(parent, group)
  }
  return group
}

function addRules(plan: ImportPlan, list: ImportedList, target: Target, context: ImportContext) {
  return list.rules.map((rule) => {
    const text = truncate(rule.text, MAX_TEXT)
    if (!text || !DAY_RE.test(rule.startOn)) return undefined
    const key = scheduleKey(text, rule)
    const existing = target.rules.get(key)
    if (existing) {
      plan.skipped++
      return existing
    }
    const rkey = context.newRkey()
    target.rules.set(key, rkey)
    plan.rules.push({ rkey, value: toRule(rule, text, target.rkey, context.now, rule) })
    return rkey
  })
}

function addTasks(plan: ImportPlan, tasks: ImportedTask[], state: PlanState, parent = '') {
  const { options, target } = state
  const group = groupOf(target, parent)
  const fresh: ImportedTask[] = []

  for (const task of visibleTasks(tasks, options.includeDone)) {
    const key = nameKey(truncate(task.text, MAX_TEXT))
    if (!key) continue
    const existing = group.get(key)
    if (existing === undefined) {
      fresh.push(task)
      continue
    }
    plan.skipped++
    addTasks(plan, task.children, state, existing)
  }

  const start = parent ? (target.childOrders.get(parent) ?? 0) : target.topOrder - fresh.length
  if (parent) target.childOrders.set(parent, start + fresh.length)
  else target.topOrder = start

  const added: [string, string][] = []
  let addedOpen = false
  for (const [index, task] of fresh.entries()) {
    const { created, rkey } = addTask(plan, task, { list: target.rkey, order: start + index, parent }, state)
    if (created) {
      added.push([nameKey(truncate(task.text, MAX_TEXT)), rkey])
      addedOpen ||= !task.done
    }
    addTasks(plan, task.children, state, rkey)
  }
  for (const [key, rkey] of added) if (!group.has(key)) group.set(key, rkey)
  if (parent && addedOpen && state.closed.has(parent)) {
    state.closed.delete(parent)
    plan.reopen.push(parent)
  }
}

function visibleTasks(tasks: ImportedTask[], includeDone: boolean): ImportedTask[] {
  if (includeDone) return tasks
  return tasks.flatMap((task) => (task.done ? visibleTasks(task.children, false) : [task]))
}

function addTask(
  plan: ImportPlan,
  task: ImportedTask,
  place: { list: string; order: number; parent: string },
  state: PlanState,
): { created: boolean; rkey: string } {
  const { context } = state
  const dueOn = dayFromText(task.dueOn)
  const value: TodoValue = {
    list: place.list,
    text: truncate(task.text, MAX_TEXT),
    done: task.done,
    order: place.order,
    createdAt: validTime(task.createdAt) ?? context.now,
  }
  if (task.done) value.doneAt = validTime(task.doneAt) ?? context.now
  if (place.parent) value.parent = place.parent
  if (task.starred) value.starred = true
  if (dueOn) value.dueOn = dueOn
  const notes = truncate(task.notes ?? '', MAX_NOTES, false)
  if (notes) value.notes = notes
  const link = toLink(task.link)
  if (link && link.length <= 2000) value.link = link
  const remindAt = validTime(task.remindAt)
  if (remindAt && !task.done) value.remindAt = remindAt

  const occurrence = occurrenceOf(plan, task, value, place, state)
  const rkey = occurrence ? occurrenceRkey(occurrence.rule, occurrence.on) : context.newRkey()
  if (state.taken.has(rkey)) {
    plan.skipped++
    return { created: false, rkey: state.owners.get(rkey) === place.list ? rkey : place.parent }
  }
  state.taken.add(rkey)
  state.owners.set(rkey, place.list)
  if (occurrence) {
    value.recurrence = occurrence.rule
    value.occurrenceOn = occurrence.on
    value.dueOn ??= occurrence.on
  }
  plan.todos.push({ rkey, value })

  return { created: true, rkey }
}

function occurrenceOf(
  plan: ImportPlan,
  task: ImportedTask,
  value: TodoValue,
  place: { list: string; parent: string },
  state: PlanState,
): { on: string; rule: string } | undefined {
  const { context, ruleRkeys, target } = state
  if (task.occurrence) {
    const rule = ruleRkeys[task.occurrence.rule]
    return rule && DAY_RE.test(task.occurrence.on) ? { rule, on: task.occurrence.on } : undefined
  }
  if (!task.repeat || task.done || place.parent) return undefined
  const on = value.dueOn ?? firstOccurrence(task.repeat, context.today)
  const key = scheduleKey(value.text, task.repeat)
  const existing = target.rules.get(key)
  if (existing) return { rule: existing, on }
  const rule = context.newRkey()
  target.rules.set(key, rule)
  plan.rules.push({
    rkey: rule,
    value: toRule(task.repeat, value.text, place.list, context.now, { startOn: on, lastGeneratedOn: on }),
  })
  return { rule, on }
}

function firstOccurrence(repeat: ImportedRepeat, today: string): string {
  const rule = { ...repeat, startOn: today }
  if (occursOn(rule, today)) return today
  return nextOccurrence(rule, today) ?? today
}

function toRule(
  repeat: ImportedRepeat,
  text: string,
  list: string,
  now: string,
  extra: { lastGeneratedOn?: string; paused?: boolean; remindHour?: number; startOn: string },
): RecurrenceValue {
  const value: RecurrenceValue = {
    list,
    text,
    freq: repeat.freq,
    interval: repeat.interval,
    startOn: extra.startOn,
    createdAt: now,
  }
  if (repeat.weekdays?.length) value.weekdays = repeat.weekdays
  if (repeat.monthDay) value.monthDay = repeat.monthDay
  if (repeat.endOn && DAY_RE.test(repeat.endOn)) value.endOn = repeat.endOn
  if (extra.remindHour !== undefined) value.remindHour = extra.remindHour
  if (extra.paused) value.paused = true
  if (extra.lastGeneratedOn && DAY_RE.test(extra.lastGeneratedOn)) value.lastGeneratedOn = extra.lastGeneratedOn
  return value
}

function scheduleKey(text: string, repeat: ImportedRepeat): string {
  const { endOn = '', freq, interval, monthDay = '', weekdays = [] } = repeat
  return [nameKey(text), freq, interval, [...weekdays].sort().join(','), monthDay, endOn].join('|')
}

function truncate(value: string, max: number, singleLine = true): string {
  const clean = singleLine ? value.replace(/\s+/g, ' ').trim() : value.trim()
  const chars = [...clean]
  return chars.length > max ? chars.slice(0, max).join('').trim() : clean
}

function nameKey(value: string): string {
  return truncate(value, MAX_TEXT).toLocaleLowerCase()
}

function validTime(value: string | undefined): string | undefined {
  if (!value) return undefined
  const time = Date.parse(value)
  return Number.isFinite(time) ? new Date(time).toISOString() : undefined
}

interface Target {
  childOrders: Map<string, number>
  groups: Map<string, Map<string, string>>
  rkey: string
  rules: Map<string, string>
  topOrder: number
}

interface PlanState {
  closed: Set<string>
  context: ImportContext
  options: ImportOptions
  owners: Map<string, string>
  ruleRkeys: (string | undefined)[]
  taken: Set<string>
  target: Target
}
