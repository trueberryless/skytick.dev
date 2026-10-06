import { addDays, dayKey, parseDayKey } from '~/utils/day'
import { nextTid } from '~/utils/tid'
import type { Freq, RecurrenceValue, TodoValue } from '~/utils/records'

export interface RecurrenceRule {
  freq: Freq
  interval: number
  weekdays?: number[]
  monthDay?: number
  startOn: string
  endOn?: string
  paused?: boolean
  lastGeneratedOn?: string
}

export const MAX_CATCH_UP_DAYS = 3660

const MS_PER_DAY = 86_400_000
const TID_ALPHABET = '234567abcdefghijklmnopqrstuvwxyz'
const TID_FIRST = '234567abcdefghij'

function dayNumber(key: string): number | null {
  const d = parseDayKey(key)
  return d ? Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / MS_PER_DAY) : null
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
}

export function occursOn(rule: RecurrenceRule, key: string): boolean {
  const start = parseDayKey(rule.startOn)
  const day = parseDayKey(key)
  if (!start || !day || rule.paused) return false
  if (key < rule.startOn || (rule.endOn && key > rule.endOn)) return false
  const interval = Math.max(1, Math.floor(rule.interval))

  if (rule.freq === 'daily') {
    return (dayNumber(key)! - dayNumber(rule.startOn)!) % interval === 0
  }

  if (rule.freq === 'weekly') {
    const weekdays = rule.weekdays?.length ? rule.weekdays : [start.getDay()]
    if (!weekdays.includes(day.getDay())) return false
    const startWeek = dayNumber(rule.startOn)! - start.getDay()
    const week = Math.floor((dayNumber(key)! - day.getDay() - startWeek) / 7)
    return week % interval === 0
  }

  if (rule.freq === 'monthly') {
    const months = (day.getFullYear() - start.getFullYear()) * 12 + day.getMonth() - start.getMonth()
    if (months % interval !== 0) return false
    const target = Math.min(rule.monthDay ?? start.getDate(), daysInMonth(day.getFullYear(), day.getMonth()))
    return day.getDate() === target
  }

  const years = day.getFullYear() - start.getFullYear()
  if (years % interval !== 0 || day.getMonth() !== start.getMonth()) return false
  return day.getDate() === Math.min(start.getDate(), daysInMonth(day.getFullYear(), day.getMonth()))
}

export function occurrencesBetween(rule: RecurrenceRule, from: string, to: string): string[] {
  const start = parseDayKey(from)
  if (!start || from > to) return []
  const out: string[] = []
  let d = start
  for (let i = 0; i < MAX_CATCH_UP_DAYS; i++) {
    const key = dayKey(d)
    if (key > to) break
    if (occursOn(rule, key)) out.push(key)
    d = addDays(d, 1)
  }
  return out
}

export function nextOccurrence(rule: RecurrenceRule, after: string): string | null {
  const from = parseDayKey(after)
  if (!from) return null
  let d = addDays(from, 1)
  for (let i = 0; i < MAX_CATCH_UP_DAYS; i++) {
    const key = dayKey(d)
    if (rule.endOn && key > rule.endOn) return null
    if (occursOn(rule, key)) return key
    d = addDays(d, 1)
  }
  return null
}

export function latestDueOccurrence(rule: RecurrenceRule, today: string): string | null {
  const from = rule.lastGeneratedOn ? dayKey(addDays(parseDayKey(rule.lastGeneratedOn) ?? new Date(), 1)) : rule.startOn
  const occurrences = occurrencesBetween(rule, from < rule.startOn ? rule.startOn : from, today)
  return occurrences.at(-1) ?? null
}

export function remindAtFor(day: string, hour: number): string {
  const d = parseDayKey(day) ?? new Date()
  d.setHours(hour, 0, 0, 0)
  return d.toISOString()
}

export function occurrenceRkey(ruleRkey: string, day: string): string {
  let hash = 0xcbf29ce484222325n
  for (const char of `${ruleRkey}\u0000${day}`) {
    hash ^= BigInt(char.codePointAt(0)!)
    hash = (hash * 0x100000001b3n) & 0xffffffffffffffffn
  }
  let out = ''
  for (let i = 0; i < 12; i++) {
    out = TID_ALPHABET[Number(hash & 31n)] + out
    hash = (hash >> 5n) | ((hash & 31n) << 59n)
  }
  return `${TID_FIRST[Number(hash & 15n)]}${out}`
}

export interface GeneratedTodo {
  rkey: string
  value: TodoValue
}

export interface GenerationPlan {
  todos: GeneratedTodo[]
  rules: { rkey: string; lastGeneratedOn: string }[]
}

export function planGeneration(
  rules: { rkey: string; value: RecurrenceValue }[],
  existing: ReadonlySet<string>,
  today: string,
  now: string,
  order: () => number,
): GenerationPlan {
  const plan: GenerationPlan = { todos: [], rules: [] }
  for (const { rkey, value } of rules) {
    const day = latestDueOccurrence(value, today)
    if (!day) continue
    const todoRkey = occurrenceRkey(rkey, day)
    if (!existing.has(todoRkey)) {
      plan.todos.push({
        rkey: todoRkey,
        value: {
          list: value.list,
          text: value.text,
          done: false,
          order: order(),
          dueOn: day,
          ...(value.remindHour === undefined ? {} : { remindAt: remindAtFor(day, value.remindHour) }),
          recurrence: rkey,
          occurrenceOn: day,
          createdAt: now,
        },
      })
    }
    plan.rules.push({ rkey, lastGeneratedOn: day })
  }
  return plan
}

export function newRkey(): string {
  return nextTid()
}
