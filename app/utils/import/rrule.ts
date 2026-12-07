import type { Freq } from '~/utils/records'
import { dayFromText } from './values'
import type { ImportedRepeat } from './types'

const FREQS: Record<string, Freq> = { DAILY: 'daily', WEEKLY: 'weekly', MONTHLY: 'monthly', YEARLY: 'yearly' }
const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']
const UNSUPPORTED_PARTS = ['BYSETPOS', 'BYWEEKNO', 'BYYEARDAY']

export function parseRrule(value: unknown): ImportedRepeat | undefined {
  if (typeof value !== 'string') return undefined
  const parts = new Map<string, string>()
  for (const part of value.replace(/^RRULE:/i, '').split(';')) {
    const [key, raw] = part.split('=')
    if (key && raw) parts.set(key.trim().toUpperCase(), raw.trim().toUpperCase())
  }
  const freq = FREQS[parts.get('FREQ') ?? '']
  if (!freq) return undefined

  if (parts.has('COUNT') || UNSUPPORTED_PARTS.some((part) => parts.has(part))) return undefined
  if (parts.has('BYMONTH') && freq !== 'yearly') return undefined

  const repeat: ImportedRepeat = { freq, interval: clampInterval(Number(parts.get('INTERVAL') ?? 1)) }
  const byDay = parts.get('BYDAY')?.split(',') ?? []
  if (byDay.some((day) => !WEEKDAYS.includes(day))) return undefined
  const weekdays = [...new Set(byDay.map((day) => WEEKDAYS.indexOf(day)))].sort()
  if (weekdays.length) {
    if (freq === 'monthly' || freq === 'yearly') return undefined
    const everyDay = weekdays.length === 7
    if (freq === 'weekly') repeat.weekdays = weekdays
    else if (!everyDay && repeat.interval > 1) return undefined
    else if (!everyDay) {
      repeat.freq = 'weekly'
      repeat.weekdays = weekdays
    }
  }
  const byMonthDay = parts.get('BYMONTHDAY')
  if (byMonthDay !== undefined) {
    const monthDay = Number(byMonthDay)
    if (freq !== 'monthly' || !Number.isInteger(monthDay) || monthDay < 1 || monthDay > 31) return undefined
    repeat.monthDay = monthDay
  }
  const endOn = dayFromText(parts.get('UNTIL'))
  if (endOn) repeat.endOn = endOn
  else if (parts.has('UNTIL')) return undefined

  return repeat
}

export function clampInterval(value: number): number {
  return Number.isFinite(value) ? Math.min(999, Math.max(1, Math.floor(value))) : 1
}
