import { describe, expect, it } from 'vitest'
import {
  latestDueOccurrence,
  nextOccurrence,
  occurrenceRkey,
  occurrencesBetween,
  occursOn,
  planGeneration,
  type RecurrenceRule,
} from '~/utils/recurrence'
import type { RecurrenceValue } from '~/utils/records'

const daily: RecurrenceRule = { freq: 'daily', interval: 1, startOn: '2026-01-01' }

describe('occursOn', () => {
  it('repeats every day', () => {
    expect(occursOn(daily, '2026-01-01')).toBe(true)
    expect(occursOn(daily, '2026-06-30')).toBe(true)
    expect(occursOn(daily, '2025-12-31')).toBe(false)
  })

  it('honours the interval', () => {
    const rule: RecurrenceRule = { ...daily, interval: 3 }
    expect(occursOn(rule, '2026-01-04')).toBe(true)
    expect(occursOn(rule, '2026-01-05')).toBe(false)
  })

  it('stops after the end date and while paused', () => {
    expect(occursOn({ ...daily, endOn: '2026-01-10' }, '2026-01-11')).toBe(false)
    expect(occursOn({ ...daily, paused: true }, '2026-01-02')).toBe(false)
  })

  it('repeats weekly on the weekday of the start date by default', () => {
    const rule: RecurrenceRule = { freq: 'weekly', interval: 1, startOn: '2026-01-05' }
    expect(occursOn(rule, '2026-01-12')).toBe(true)
    expect(occursOn(rule, '2026-01-13')).toBe(false)
  })

  it('repeats weekly on chosen weekdays and every other week', () => {
    const rule: RecurrenceRule = { freq: 'weekly', interval: 2, weekdays: [1, 3], startOn: '2026-01-05' }
    expect(occurrencesBetween(rule, '2026-01-05', '2026-01-31')).toEqual([
      '2026-01-05',
      '2026-01-07',
      '2026-01-19',
      '2026-01-21',
    ])
  })

  it('clamps monthly rules to the last day of short months', () => {
    const rule: RecurrenceRule = { freq: 'monthly', interval: 1, monthDay: 31, startOn: '2026-01-31' }
    expect(occurrencesBetween(rule, '2026-01-01', '2026-04-30')).toEqual([
      '2026-01-31',
      '2026-02-28',
      '2026-03-31',
      '2026-04-30',
    ])
  })

  it('repeats yearly and handles leap days', () => {
    const rule: RecurrenceRule = { freq: 'yearly', interval: 1, startOn: '2024-02-29' }
    expect(occursOn(rule, '2025-02-28')).toBe(true)
    expect(occursOn(rule, '2028-02-29')).toBe(true)
    expect(occursOn(rule, '2025-03-01')).toBe(false)
  })
})

describe('occurrencesBetween', () => {
  it('returns nothing for an inverted or invalid range', () => {
    expect(occurrencesBetween(daily, '2026-02-01', '2026-01-01')).toEqual([])
    expect(occurrencesBetween(daily, 'nope', '2026-01-01')).toEqual([])
  })
})

describe('nextOccurrence', () => {
  it('finds the next day after a date', () => {
    expect(nextOccurrence({ ...daily, interval: 2 }, '2026-01-01')).toBe('2026-01-03')
  })

  it('returns null once the rule has ended', () => {
    expect(nextOccurrence({ ...daily, endOn: '2026-01-05' }, '2026-01-05')).toBeNull()
    expect(nextOccurrence(daily, 'nope')).toBeNull()
  })
})

describe('latestDueOccurrence', () => {
  it('generates only the newest missed occurrence', () => {
    expect(latestDueOccurrence({ ...daily, lastGeneratedOn: '2026-01-02' }, '2026-01-10')).toBe('2026-01-10')
  })

  it('starts at the start date', () => {
    expect(latestDueOccurrence({ ...daily, startOn: '2026-01-05' }, '2026-01-03')).toBeNull()
    expect(latestDueOccurrence({ ...daily, startOn: '2026-01-05' }, '2026-01-05')).toBe('2026-01-05')
  })

  it('does nothing when today was already generated', () => {
    expect(latestDueOccurrence({ ...daily, lastGeneratedOn: '2026-01-10' }, '2026-01-10')).toBeNull()
  })
})

describe('occurrenceRkey', () => {
  it('is deterministic, TID-shaped and unique per day', () => {
    const a = occurrenceRkey('rule1', '2026-01-01')
    expect(a).toBe(occurrenceRkey('rule1', '2026-01-01'))
    expect(a).toMatch(/^[234567abcdefghij][234567abcdefghijklmnopqrstuvwxyz]{12}$/)
    expect(a).not.toBe(occurrenceRkey('rule1', '2026-01-02'))
    expect(a).not.toBe(occurrenceRkey('rule2', '2026-01-01'))
  })
})

describe('planGeneration', () => {
  const value: RecurrenceValue = {
    ...daily,
    list: 'list1',
    text: 'Water plants',
    createdAt: '2026-01-01T00:00:00.000Z',
  }
  const order = () => -1

  it('creates the due task once and marks the rule', () => {
    const plan = planGeneration([{ rkey: 'r1', value }], new Set(), '2026-01-03', 'now', order)
    expect(plan.todos).toHaveLength(1)
    expect(plan.todos[0]!.value).toMatchObject({
      text: 'Water plants',
      list: 'list1',
      occurrenceOn: '2026-01-03',
      recurrence: 'r1',
      done: false,
    })
    expect(plan.rules).toEqual([{ rkey: 'r1', lastGeneratedOn: '2026-01-03' }])
  })

  it('does not duplicate a task that already exists', () => {
    const first = planGeneration([{ rkey: 'r1', value }], new Set(), '2026-01-03', 'now', order)
    const again = planGeneration([{ rkey: 'r1', value }], new Set([first.todos[0]!.rkey]), '2026-01-03', 'now', order)
    expect(again.todos).toEqual([])
    expect(again.rules).toHaveLength(1)
  })
})

describe('reminders on generated tasks', () => {
  it('sets the reminder to the configured hour of the occurrence day', () => {
    const value: RecurrenceValue = {
      ...daily,
      list: 'l',
      text: 'Pills',
      remindHour: 8,
      createdAt: '2026-01-01T00:00:00.000Z',
    }
    const plan = planGeneration([{ rkey: 'r', value }], new Set(), '2026-03-04', 'now', () => 0)
    const at = new Date(plan.todos[0]!.value.remindAt!)
    expect([at.getFullYear(), at.getMonth(), at.getDate(), at.getHours(), at.getMinutes()]).toEqual([2026, 2, 4, 8, 0])
  })

  it('has no reminder without a remind hour', () => {
    const value: RecurrenceValue = { ...daily, list: 'l', text: 'x', createdAt: '2026-01-01T00:00:00.000Z' }
    expect(
      planGeneration([{ rkey: 'r', value }], new Set(), '2026-03-04', 'now', () => 0).todos[0]!.value.remindAt,
    ).toBeUndefined()
  })
})
