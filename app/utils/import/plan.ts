import { isListIcon } from '~/utils/listIcons'
import type { ListValue, RecurrenceValue, TodoValue } from '~/utils/records'
import { occurrenceRkey } from '~/utils/recurrence'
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
  rules: { value: RecurrenceValue }[]
  today: string
  todos: { value: TodoValue }[]
}

export interface ImportPlan {
  lists: { rkey: string; value: ListValue }[]
  rules: { rkey: string; value: RecurrenceValue }[]
  skipped: number
  todos: { rkey: string; value: TodoValue }[]
}

export function planImport(imported: ImportedList[], options: ImportOptions, context: ImportContext): ImportPlan {
  const plan: ImportPlan = { lists: [], rules: [], skipped: 0, todos: [] }
  const targets = new Map<string, Target>()
  let nextListOrder = Math.max(-1, ...context.lists.map((l) => l.value.order ?? 0)) + 1

  if (options.merge) {
    for (const list of context.lists) {
      const key = nameKey(list.value.name)
      if (targets.has(key)) continue
      targets.set(key, {
        rkey: list.rkey,
        texts: new Set(context.todos.filter((t) => t.value.list === list.rkey).map((t) => nameKey(t.value.text))),
        ruleTexts: new Set(context.rules.filter((r) => r.value.list === list.rkey).map((r) => nameKey(r.value.text))),
        topOrder: Math.min(
          0,
          ...context.todos.filter((t) => t.value.list === list.rkey).map((t) => t.value.order ?? 0),
        ),
      })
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
      target = { rkey, texts: new Set(), ruleTexts: new Set(), topOrder: 0 }
      if (options.merge) targets.set(nameKey(name), target)
    }
    addList(plan, list, target, options, context)
  }

  return plan
}

function addList(plan: ImportPlan, list: ImportedList, target: Target, options: ImportOptions, context: ImportContext) {
  const ruleRkeys = list.rules.map((rule) => {
    const text = truncate(rule.text, MAX_TEXT)
    if (!text || !DAY_RE.test(rule.startOn)) return undefined
    if (target.ruleTexts.has(nameKey(text))) {
      plan.skipped++
      return undefined
    }
    target.ruleTexts.add(nameKey(text))
    const rkey = context.newRkey()
    plan.rules.push({ rkey, value: toRule(rule, text, target.rkey, context.now, rule) })
    return rkey
  })

  const tops: { task: ImportedTask; children: ImportedTask[] }[] = []
  for (const task of list.tasks) {
    if (!options.includeDone && task.done) {
      for (const child of task.children) if (!child.done) tops.push({ task: child, children: [] })
      continue
    }
    tops.push({ task, children: task.children.filter((child) => options.includeDone || !child.done) })
  }

  const kept = tops.filter(({ task }) => {
    const key = nameKey(task.text)
    if (!key || target.texts.has(key)) {
      if (key) plan.skipped++
      return false
    }
    return true
  })
  const base = target.topOrder - kept.length
  target.topOrder = base
  for (const [index, { task, children }] of kept.entries()) {
    target.texts.add(nameKey(task.text))
    const rkey = addTask(plan, task, { list: target.rkey, order: base + index }, ruleRkeys, context)
    for (const [childIndex, child] of children.entries()) {
      addTask(plan, child, { list: target.rkey, order: childIndex, parent: rkey }, ruleRkeys, context)
    }
  }
}

function addTask(
  plan: ImportPlan,
  task: ImportedTask,
  place: { list: string; order: number; parent?: string },
  ruleRkeys: (string | undefined)[],
  context: ImportContext,
): string {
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

  const occurrence = occurrenceOf(plan, task, value, place, ruleRkeys, context)
  const rkey = occurrence ? occurrenceRkey(occurrence.rule, occurrence.on) : context.newRkey()
  if (occurrence) {
    value.recurrence = occurrence.rule
    value.occurrenceOn = occurrence.on
    value.dueOn ??= occurrence.on
  }
  plan.todos.push({ rkey, value })

  return rkey
}

function occurrenceOf(
  plan: ImportPlan,
  task: ImportedTask,
  value: TodoValue,
  place: { list: string; parent?: string },
  ruleRkeys: (string | undefined)[],
  context: ImportContext,
): { on: string; rule: string } | undefined {
  if (task.occurrence) {
    const rule = ruleRkeys[task.occurrence.rule]
    return rule && DAY_RE.test(task.occurrence.on) ? { rule, on: task.occurrence.on } : undefined
  }
  if (!task.repeat || task.done || place.parent) return undefined
  const on = value.dueOn ?? context.today
  const rule = context.newRkey()
  plan.rules.push({
    rkey: rule,
    value: toRule(task.repeat, value.text, place.list, context.now, { startOn: on, lastGeneratedOn: on }),
  })
  return { rule, on }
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

function truncate(value: string, max: number, singleLine = true): string {
  const clean = singleLine ? value.replace(/\s+/g, ' ').trim() : value.trim()
  const chars = [...clean]
  return chars.length > max ? chars.slice(0, max).join('').trim() : clean
}

function nameKey(value: string): string {
  return value.replace(/\s+/g, ' ').trim().toLocaleLowerCase()
}

function validTime(value: string | undefined): string | undefined {
  if (!value) return undefined
  const time = Date.parse(value)
  return Number.isFinite(time) ? new Date(time).toISOString() : undefined
}

interface Target {
  rkey: string
  ruleTexts: Set<string>
  texts: Set<string>
  topOrder: number
}
