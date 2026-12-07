import { dayKey } from '~/utils/day'
import { clampInterval } from './rrule'
import type { ImportedRepeat } from './types'

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
const UNITS: Record<string, ImportedRepeat['freq']> = {
  day: 'daily',
  week: 'weekly',
  month: 'monthly',
  year: 'yearly',
}
const ADVERBS: Record<string, ImportedRepeat['freq']> = {
  daily: 'daily',
  weekly: 'weekly',
  monthly: 'monthly',
  yearly: 'yearly',
  annually: 'yearly',
}
const TIME_RE = /\s+(?:at\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?|\d{1,2}:\d{2}\s*(?:am|pm)?|\d{1,2}\s*(?:am|pm))$/
const EVERY_RE = /^every!?\s+(.+)$/
const END_RE = /\s+(?:until|ending|ends|through)\s+(.+)$/
const FOR_RE = /\s+for\s+\d+\s+\w+$/
const START_RE = /\s+(?:starting|from|beginning)\s+.+$/
const AT_RE = /\s+at\s+.+$/
const INTERVAL_RE = /^(?:(other)|(\d+))?\s*(day|week|month|year)s?$/
const MONTH_DAY_RE = /^(\d{1,2})(?:st|nd|rd|th)$/
const MONTH_NAME_DAY_RE = /^([a-z]{3})[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?(?:\s+(\d{4}))?$/
const DAY_MONTH_NAME_RE = /^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3})[a-z]*\.?,?(?:\s+(\d{4}))?$/

export function parseEnglishRepeat(value: string, now: Date): ImportedRepeat | undefined {
  const text = value.trim().toLowerCase()
  const boundary = END_RE.exec(text)
  const body = boundary ? text.slice(0, boundary.index) : text
  if (FOR_RE.test(body)) return undefined
  const repeat = parseRepeatBody(body.replace(START_RE, '').replace(AT_RE, '').trim())
  if (!repeat || !boundary) return repeat
  const endOn = parseEnglishDay(boundary[1]!, now)
  return endOn ? { ...repeat, endOn } : undefined
}

function parseRepeatBody(text: string): ImportedRepeat | undefined {
  const adverb = ADVERBS[text]
  if (adverb) return { freq: adverb, interval: 1 }
  const match = EVERY_RE.exec(text)
  if (!match) return undefined
  const rest = match[1]!.trim()

  const interval = INTERVAL_RE.exec(rest)
  if (interval) {
    const count = interval[1] ? 2 : Number(interval[2] ?? 1)
    return { freq: UNITS[interval[3]!]!, interval: clampInterval(count) }
  }
  if (rest === 'weekday' || rest === 'workday') return { freq: 'weekly', interval: 1, weekdays: [1, 2, 3, 4, 5] }
  if (rest === 'weekend') return { freq: 'weekly', interval: 1, weekdays: [0, 6] }
  const monthDay = MONTH_DAY_RE.exec(rest)
  if (monthDay && Number(monthDay[1]) <= 31) return { freq: 'monthly', interval: 1, monthDay: Number(monthDay[1]) }

  const days = rest
    .split(/\s*(?:,|\band\b)\s*/)
    .filter(Boolean)
    .map((day) => WEEKDAYS.indexOf(day.slice(0, 3)))
  if (days.length && days.every((day) => day >= 0)) {
    return { freq: 'weekly', interval: 1, weekdays: [...new Set(days)].sort() }
  }
  return undefined
}

export function parseEnglishDay(value: string, now: Date): string | undefined {
  const text = value.trim().toLowerCase().replace(TIME_RE, '')
  if (text === 'today') return dayKey(now)
  if (text === 'tomorrow') return dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1))
  const monthFirst = MONTH_NAME_DAY_RE.exec(text)
  const dayFirst = DAY_MONTH_NAME_RE.exec(text)
  const month = MONTHS.indexOf((monthFirst?.[1] ?? dayFirst?.[2] ?? '').slice(0, 3))
  const day = Number(monthFirst?.[2] ?? dayFirst?.[1])
  if (month < 0 || !day) return undefined
  const year = Number(monthFirst?.[3] ?? dayFirst?.[3]) || guessYear(month, day, now)
  return isRealDay(year, month, day) ? dayKey(new Date(year, month, day)) : undefined
}

function guessYear(month: number, day: number, now: Date): number {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  for (let year = now.getFullYear(); year < now.getFullYear() + 8; year++) {
    if (isRealDay(year, month, day) && new Date(year, month, day) >= today) return year
  }
  return now.getFullYear()
}

function isRealDay(year: number, month: number, day: number): boolean {
  const date = new Date(year, month, day)
  return date.getFullYear() === year && date.getMonth() === month && date.getDate() === day
}
