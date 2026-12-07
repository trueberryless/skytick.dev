import { describe, expect, it } from 'vitest'
import { parseEnglishDay, parseEnglishRepeat } from '~/utils/import/english-dates'
import { parseRrule } from '~/utils/import/rrule'
import { dayFromText, dayFromTime, isTruthy, nestByParent } from '~/utils/import/values'

const NOW = new Date('2026-12-07T12:00:00Z')

describe('parseEnglishRepeat', () => {
  it('reads intervals, weekdays and month days', () => {
    expect(parseEnglishRepeat('every day', NOW)).toEqual({ freq: 'daily', interval: 1 })
    expect(parseEnglishRepeat('Every 2 weeks at 9am', NOW)).toEqual({ freq: 'weekly', interval: 2 })
    expect(parseEnglishRepeat('every other month', NOW)).toEqual({ freq: 'monthly', interval: 2 })
    expect(parseEnglishRepeat('every! year', NOW)).toEqual({ freq: 'yearly', interval: 1 })
    expect(parseEnglishRepeat('annually', NOW)).toEqual({ freq: 'yearly', interval: 1 })
    expect(parseEnglishRepeat('every weekday', NOW)).toEqual({ freq: 'weekly', interval: 1, weekdays: [1, 2, 3, 4, 5] })
    expect(parseEnglishRepeat('every weekend', NOW)).toEqual({ freq: 'weekly', interval: 1, weekdays: [0, 6] })
    expect(parseEnglishRepeat('every fri, mon and wednesday', NOW)).toEqual({
      freq: 'weekly',
      interval: 1,
      weekdays: [1, 3, 5],
    })
    expect(parseEnglishRepeat('every 15th', NOW)).toEqual({ freq: 'monthly', interval: 1, monthDay: 15 })
  })

  it('keeps end dates and rejects limits it cannot represent', () => {
    expect(parseEnglishRepeat('every day until Dec 31 2026', NOW)).toEqual({
      freq: 'daily',
      interval: 1,
      endOn: '2026-12-31',
    })
    expect(parseEnglishRepeat('every monday at 9am ending Jan 5', NOW)).toEqual({
      freq: 'weekly',
      interval: 1,
      weekdays: [1],
      endOn: '2027-01-05',
    })
    expect(parseEnglishRepeat('every day starting Jan 3', NOW)).toEqual({ freq: 'daily', interval: 1 })
    expect(parseEnglishRepeat('every day until the project ends', NOW)).toBeUndefined()
    expect(parseEnglishRepeat('every day for 3 weeks', NOW)).toBeUndefined()
  })

  it('ignores anything it cannot read', () => {
    expect(parseEnglishRepeat('tomorrow', NOW)).toBeUndefined()
    expect(parseEnglishRepeat('every blue moon', NOW)).toBeUndefined()
    expect(parseEnglishRepeat('every 40th', NOW)).toBeUndefined()
  })
})

describe('parseEnglishDay', () => {
  it('reads relative days and month names with and without a year', () => {
    expect(parseEnglishDay('today', NOW)).toBe('2026-12-07')
    expect(parseEnglishDay('Tomorrow at 10:00', NOW)).toBe('2026-12-08')
    expect(parseEnglishDay('Jan 3', NOW)).toBe('2027-01-03')
    expect(parseEnglishDay('December 9th', NOW)).toBe('2026-12-09')
    expect(parseEnglishDay('3 March 2028', NOW)).toBe('2028-03-03')
    expect(parseEnglishDay('Dec 12, 2026 5pm', NOW)).toBe('2026-12-12')
  })

  it('ignores anything else', () => {
    expect(parseEnglishDay('next sprint', NOW)).toBeUndefined()
    expect(parseEnglishDay('Foo 3', NOW)).toBeUndefined()
    expect(parseEnglishDay('Jan 40', NOW)).toBeUndefined()
    expect(parseEnglishDay('Feb 30', NOW)).toBeUndefined()
    expect(parseEnglishDay('Feb 29 2027', NOW)).toBeUndefined()
    expect(parseEnglishDay('Feb 29', NOW)).toBe('2028-02-29')
  })
})

describe('parseRrule', () => {
  it('reads frequency, interval, weekdays, month day and end date', () => {
    expect(parseRrule('RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=FR,MO,MO;UNTIL=20271231T000000Z')).toEqual({
      endOn: '2027-12-31',
      freq: 'weekly',
      interval: 2,
      weekdays: [1, 5],
    })
    expect(parseRrule('FREQ=MONTHLY;BYMONTHDAY=31')).toEqual({ freq: 'monthly', interval: 1, monthDay: 31 })
    expect(parseRrule('FREQ=DAILY;BYDAY=SA,SU')).toEqual({ freq: 'weekly', interval: 1, weekdays: [0, 6] })
    expect(parseRrule('FREQ=DAILY;INTERVAL=2;BYDAY=SU,MO,TU,WE,TH,FR,SA')).toEqual({ freq: 'daily', interval: 2 })
    expect(parseRrule('FREQ=WEEKLY;INTERVAL=2;BYDAY=SU,MO,TU,WE,TH,FR,SA')).toEqual({
      freq: 'weekly',
      interval: 2,
      weekdays: [0, 1, 2, 3, 4, 5, 6],
    })
    expect(parseRrule('FREQ=YEARLY;INTERVAL=5000')).toEqual({ freq: 'yearly', interval: 999 })
    expect(parseRrule('FREQ=DAILY;INTERVAL=abc')).toEqual({ freq: 'daily', interval: 1 })
  })

  it('ignores rules it cannot represent', () => {
    expect(parseRrule('FREQ=HOURLY')).toBeUndefined()
    expect(parseRrule('FREQ=DAILY;COUNT=1')).toBeUndefined()
    expect(parseRrule('FREQ=MONTHLY;BYDAY=1MO')).toBeUndefined()
    expect(parseRrule('FREQ=MONTHLY;BYDAY=MO')).toBeUndefined()
    expect(parseRrule('FREQ=DAILY;INTERVAL=2;BYDAY=MO,TU')).toBeUndefined()
    expect(parseRrule('FREQ=MONTHLY;BYMONTHDAY=1,15')).toBeUndefined()
    expect(parseRrule('FREQ=MONTHLY;BYMONTHDAY=-1')).toBeUndefined()
    expect(parseRrule('FREQ=WEEKLY;BYMONTHDAY=3')).toBeUndefined()
    expect(parseRrule('FREQ=MONTHLY;BYSETPOS=-1;BYDAY=FR')).toBeUndefined()
    expect(parseRrule('FREQ=WEEKLY;BYMONTH=3')).toBeUndefined()
    expect(parseRrule('FREQ=DAILY;UNTIL=someday')).toBeUndefined()
    expect(parseRrule('FREQ=YEARLY;BYMONTH=3')).toEqual({ freq: 'yearly', interval: 1 })
    expect(parseRrule(42)).toBeUndefined()
  })
})

describe('import values', () => {
  it('reads days from text and times', () => {
    expect(dayFromText('20261224')).toBe('2026-12-24')
    expect(dayFromText('2026-13-01')).toBeUndefined()
    expect(dayFromText('2027-02-29')).toBeUndefined()
    expect(dayFromText('2028-02-29')).toBe('2028-02-29')
    expect(dayFromText('2026-04-31')).toBeUndefined()
    expect(dayFromText(5)).toBeUndefined()
    expect(dayFromTime('2026-12-09T23:00:00Z', 'Europe/Vienna')).toBe('2026-12-10')
    expect(dayFromTime('2026-12-09T23:00:00Z', 'Not/AZone')).toBe('2026-12-09')
    expect(dayFromTime('')).toBeUndefined()
  })

  it('reads yes-like values', () => {
    expect(['yes', 'TRUE', '1', 'x', 'Completed'].map(isTruthy)).toEqual([true, true, true, true, true])
    expect(['no', '0', '', undefined].map(isTruthy)).toEqual([false, false, false, false])
  })

  it('flattens deeper levels into one level of subtasks and keeps cycles visible', () => {
    const items = [
      { id: 'a' },
      { id: 'b', parent: 'a' },
      { id: 'c', parent: 'b' },
      { id: 'x', parent: 'y' },
      { id: 'y', parent: 'x' },
      { id: 'z', parent: 'missing' },
    ]
    const tasks = nestByParent(
      items,
      (item) => item.id,
      (item) => item.parent,
      (item) => ({ children: [], done: false, text: item.id }),
    )
    expect(tasks.map((t) => [t.text, t.children.map((c) => c.text)])).toEqual([
      ['a', ['b', 'c']],
      ['z', []],
      ['x', ['y']],
    ])
  })
})
