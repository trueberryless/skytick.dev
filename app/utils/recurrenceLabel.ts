import type { Freq } from '~/utils/records'
import type { RecurrenceRule } from '~/utils/recurrence'

type Translate = (key: string, named?: Record<string, unknown>) => string

export function weekdayNames(locale: string, width: 'long' | 'short' = 'short'): string[] {
  const format = new Intl.DateTimeFormat(locale, { weekday: width, timeZone: 'UTC' })
  return Array.from({ length: 7 }, (_, i) => format.format(new Date(Date.UTC(2023, 0, 1 + i))))
}

export function describeRule(
  rule: Pick<RecurrenceRule, 'freq' | 'interval' | 'weekdays' | 'monthDay' | 'startOn'>,
  t: Translate,
  locale: string,
): string {
  const n = Math.max(1, rule.interval)
  const suffix = n === 1 ? '' : 'N'
  if (rule.freq === 'weekly') {
    const names = weekdayNames(locale)
    const days = (rule.weekdays?.length ? rule.weekdays : [new Date(`${rule.startOn}T00:00:00`).getDay()])
      .toSorted((a, b) => a - b)
      .map((d) => names[d])
    return t(`recurrence.summary.weekly${suffix}`, { n, days: new Intl.ListFormat(locale).format(days as string[]) })
  }
  if (rule.freq === 'monthly') {
    const day = rule.monthDay ?? new Date(`${rule.startOn}T00:00:00`).getDate()
    return t(`recurrence.summary.monthly${suffix}`, { n, day })
  }
  return t(`recurrence.summary.${rule.freq satisfies Freq}${suffix}`, { n })
}
