import { describe, expect, it } from 'vitest'
import { compareTasks, dueKind, formatDue, quickDates } from '~/utils/due'
import type { TodoValue } from '~/utils/records'

function task(extra: Partial<TodoValue>): TodoValue {
  return { list: 'l', text: 't', done: false, createdAt: '2026-01-01T00:00:00.000Z', ...extra }
}

describe('dueKind', () => {
  it('classifies dates relative to today', () => {
    expect(dueKind('2026-03-09', '2026-03-10')).toBe('overdue')
    expect(dueKind('2026-03-10', '2026-03-10')).toBe('today')
    expect(dueKind('2026-03-11', '2026-03-10')).toBe('tomorrow')
    expect(dueKind('2026-03-31', '2026-03-10')).toBe('later')
  })
})

describe('quickDates', () => {
  it('returns today, tomorrow and the next Monday', () => {
    expect(quickDates(new Date(2026, 11, 4))).toEqual({
      today: '2026-12-04',
      tomorrow: '2026-12-05',
      nextWeek: '2026-12-07',
    })
  })

  it('skips to the Monday after when today is a Monday', () => {
    expect(quickDates(new Date(2026, 11, 7)).nextWeek).toBe('2026-12-14')
  })
})

describe('formatDue', () => {
  it('leaves out the year for dates in the current year', () => {
    const now = new Date(2026, 0, 1)
    expect(formatDue('2026-03-10', 'en', now)).toBe('Tue, Mar 10')
    expect(formatDue('2027-03-10', 'en', now)).toBe('Wed, Mar 10, 2027')
    expect(formatDue('bad', 'en', now)).toBe('bad')
  })
})

describe('compareTasks', () => {
  it('sorts by order in manual mode', () => {
    const a = task({ order: 2, dueOn: '2026-01-01' })
    const b = task({ order: 1 })
    expect(compareTasks('manual', a, b)).toBeGreaterThan(0)
  })

  it('sorts by date first in date mode, undated last', () => {
    const early = task({ order: 5, dueOn: '2026-01-01' })
    const late = task({ order: 1, dueOn: '2026-02-01' })
    const none = task({ order: 0 })
    expect([none, late, early].sort((x, y) => compareTasks('date', x, y))).toEqual([early, late, none])
  })
})
