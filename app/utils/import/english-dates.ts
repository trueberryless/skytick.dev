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
const INTERVAL_RE = /^(?:(other)|(\d+))?\s*(day|week|month|year)s?$/
const MONTH_DAY_RE = /^(\d{1,2})(?:st|nd|rd|th)$/
const MONTH_NAME_DAY_RE = /^([a-z]{3})[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?(?:\s+(\d{4}))?$/
const DAY_MONTH_NAME_RE = /^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3})[a-z]*\.?,?(?:\s+(\d{4}))?$/

export function parseEnglishRepeat(value: string): ImportedRepeat | undefined {
  const text = value.trim().toLowerCase()
  const adverb = ADVERBS[text]
  if (adverb) return { freq: adverb, interval: 1 }
  const match = EVERY_RE.exec(text)
  if (!match) return undefined
  const rest = match[1]!.replace(/\s+(?:at|starting|from|until|ending)\b.*$/, '').trim()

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
  if (month < 0 || !day || day > 31) return undefined
  const year = Number(monthFirst?.[3] ?? dayFirst?.[3]) || guessYear(month, day, now)
  return dayKey(new Date(year, month, day))
}

function guessYear(month: number, day: number, now: Date): number {
  const candidate = new Date(now.getFullYear(), month, day)
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  return candidate < today ? now.getFullYear() + 1 : now.getFullYear()
}
