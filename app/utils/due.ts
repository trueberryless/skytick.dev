import { addDays, dayKey, parseDayKey } from '~/utils/day'
import type { TodoValue } from '~/utils/records'

export type DueKind = 'overdue' | 'today' | 'tomorrow' | 'later'
export type SortMode = 'manual' | 'date'

export interface QuickDates {
  nextWeek: string
  today: string
  tomorrow: string
}

export function dueKind(dueOn: string, today: string): DueKind {
  if (dueOn < today) return 'overdue'
  if (dueOn === today) return 'today'
  const date = parseDayKey(today)
  return date && dueOn === dayKey(addDays(date, 1)) ? 'tomorrow' : 'later'
}

export function quickDates(now: Date): QuickDates {
  const daysToMonday = (8 - now.getDay()) % 7 || 7
  return {
    nextWeek: dayKey(addDays(now, daysToMonday)),
    today: dayKey(now),
    tomorrow: dayKey(addDays(now, 1)),
  }
}

export function formatDue(dueOn: string, locale: string, now: Date): string {
  const date = parseDayKey(dueOn)
  if (!date) return dueOn
  const sameYear = date.getFullYear() === now.getFullYear()
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    weekday: 'short',
    ...(sameYear ? {} : { year: 'numeric' }),
  }).format(date)
}

export function compareTasks(mode: SortMode, a: TodoValue, b: TodoValue): number {
  if (mode === 'date') {
    const da = a.dueOn ?? '9999-99-99'
    const db = b.dueOn ?? '9999-99-99'
    if (da !== db) return da < db ? -1 : 1
  }
  return (a.order ?? 0) - (b.order ?? 0) || a.createdAt.localeCompare(b.createdAt)
}
