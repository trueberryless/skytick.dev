import { dayKey } from '~/utils/day'

export const MAX_DESCRIPTION = 2000
export const MAX_LINK = 2000

export function normalizeLink(input: string): string | null {
  const value = input.trim()
  if (!value) return ''
  const candidate = /^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`
  try {
    const url = new URL(candidate)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null
  } catch {
    return null
  }
}

export function linkLabel(link: string): string {
  try {
    return new URL(link).hostname.replace(/^www\./, '')
  } catch {
    return link
  }
}

export function toReminderIso(day: string, hour: number): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day)
  if (!match || !Number.isInteger(hour) || hour < 0 || hour > 23) return null
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), hour, 0, 0, 0).toISOString()
}

export function splitReminder(iso: string | undefined): { day: string; hour: number } | null {
  if (!iso) return null
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? null : { day: dayKey(date), hour: date.getHours() }
}

export function isOverdue(dueOn: string | undefined, done: boolean, today = dayKey(new Date())): boolean {
  return !done && Boolean(dueOn) && dueOn! < today
}
