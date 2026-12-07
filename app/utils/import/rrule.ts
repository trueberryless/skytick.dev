import type { Freq } from '~/utils/records'
import { dayFromText } from './values'
import type { ImportedRepeat } from './types'

const FREQS: Record<string, Freq> = { DAILY: 'daily', WEEKLY: 'weekly', MONTHLY: 'monthly', YEARLY: 'yearly' }
const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']

export function parseRrule(value: unknown): ImportedRepeat | undefined {
  if (typeof value !== 'string') return undefined
  const parts = new Map<string, string>()
  for (const part of value.replace(/^RRULE:/i, '').split(';')) {
    const [key, raw] = part.split('=')
    if (key && raw) parts.set(key.trim().toUpperCase(), raw.trim().toUpperCase())
  }
  const freq = FREQS[parts.get('FREQ') ?? '']
  if (!freq) return undefined

  const repeat: ImportedRepeat = { freq, interval: clampInterval(Number(parts.get('INTERVAL') ?? 1)) }
  const weekdays = (parts.get('BYDAY') ?? '')
    .split(',')
    .filter((day) => /^[A-Z]{2}$/.test(day))
    .map((day) => WEEKDAYS.indexOf(day))
    .filter((day) => day >= 0)
  if (freq === 'weekly' && weekdays.length) repeat.weekdays = [...new Set(weekdays)].sort()
  if (freq === 'daily' && weekdays.length && weekdays.length < 7) {
    repeat.freq = 'weekly'
    repeat.weekdays = [...new Set(weekdays)].sort()
  }
  const monthDay = Number(parts.get('BYMONTHDAY'))
  if (freq === 'monthly' && monthDay >= 1 && monthDay <= 31) repeat.monthDay = monthDay
  const endOn = dayFromText(parts.get('UNTIL'))
  if (endOn) repeat.endOn = endOn

  return repeat
}

export function clampInterval(value: number): number {
  return Number.isFinite(value) ? Math.min(999, Math.max(1, Math.floor(value))) : 1
}
