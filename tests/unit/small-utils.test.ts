import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { accessibleAccents } from '~/utils/contrast'
import { pluralCategories, pluralRule } from '~/utils/plural'
import { chunks, retryAfterMs, retryOnRateLimit, sleep } from '~/utils/ratelimit'
import { describeRule, weekdayNames } from '~/utils/recurrenceLabel'

describe('accessibleAccents', () => {
  it('returns null for invalid colors', () => {
    expect(accessibleAccents('nope')).toBeNull()
    expect(accessibleAccents('#12')).toBeNull()
  })

  it('darkens for light mode and lightens for dark mode', () => {
    const { light, dark } = accessibleAccents('#888888')!
    expect(parseInt(light.slice(1, 3), 16)).toBeLessThan(0x88)
    expect(parseInt(dark.slice(1, 3), 16)).toBeGreaterThan(0x88)
  })

  it('expands short hex and falls back to the extreme when no mix is accessible', () => {
    expect(accessibleAccents('#000')!.light).toBe('#000000')
    expect(accessibleAccents('#fff')!.dark).toBe('#ffffff')
    expect(accessibleAccents('#fff')!.light).toMatch(/^#[0-9a-f]{6}$/)
  })
})

describe('plural helpers', () => {
  it('orders categories from zero to other', () => {
    expect(pluralCategories('en')).toEqual(['one', 'other'])
    expect(pluralCategories('ar')).toEqual(['zero', 'one', 'two', 'few', 'many', 'other'])
  })

  it('picks the form index for a count', () => {
    const en = pluralRule('en')
    expect(en(1, 2)).toBe(0)
    expect(en(5, 2)).toBe(1)
    expect(en(5, 1)).toBe(0)
    expect(pluralRule('ja')(3, 2)).toBe(0)
  })
})

describe('chunks', () => {
  it('splits into batches', () => {
    expect(chunks([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]])
    expect(chunks([])).toEqual([])
    expect(chunks(Array.from({ length: 11 }, (_, i) => i))).toHaveLength(2)
  })
})

describe('retryAfterMs', () => {
  it('ignores errors that are not rate limits', () => {
    expect(retryAfterMs(new Error('boom'))).toBeNull()
    expect(retryAfterMs(undefined)).toBeNull()
  })

  it('detects a rate limit by status or message', () => {
    expect(retryAfterMs({ status: 429 })).toBe(60_000)
    expect(retryAfterMs({ statusCode: 429 })).toBe(60_000)
    expect(retryAfterMs({ cause: { status: 429 } })).toBe(60_000)
    expect(retryAfterMs(new Error('Too Many Requests'))).toBe(60_000)
  })

  it('honours retry-after and ratelimit-reset headers', () => {
    expect(retryAfterMs({ status: 429, headers: { 'retry-after': '3' } })).toBe(3000)
    expect(retryAfterMs({ status: 429, headers: new Headers({ 'Retry-After': '3' }) })).toBe(3000)
    vi.spyOn(Date, 'now').mockReturnValue(1_000_000)
    expect(retryAfterMs({ status: 429, headers: new Headers({ 'RateLimit-Reset': '1005' }) })).toBe(5000)
    expect(retryAfterMs({ status: 429, headers: { 'ratelimit-reset': '1005' } })).toBe(5000)
    expect(retryAfterMs({ status: 429, headers: { 'ratelimit-reset': '1' } })).toBe(1000)
  })
})

describe('retryOnRateLimit', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('retries after the wait and returns the result', async () => {
    const fn = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce({ status: 429, headers: { 'retry-after': '2' } })
      .mockResolvedValue('ok')
    const result = retryOnRateLimit(fn)
    await vi.advanceTimersByTimeAsync(2000)
    await expect(result).resolves.toBe('ok')
    expect(fn).toHaveBeenCalledTimes(2)
  })

  it('rethrows other errors immediately', async () => {
    await expect(retryOnRateLimit(() => Promise.reject(new Error('nope')))).rejects.toThrow('nope')
  })

  it('sleeps for the given time', async () => {
    const done = vi.fn()
    void sleep(500).then(done)
    await vi.advanceTimersByTimeAsync(499)
    expect(done).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(done).toHaveBeenCalled()
  })
})

describe('recurrence labels', () => {
  const t = (key: string, named?: Record<string, unknown>) => `${key}|${JSON.stringify(named)}`

  it('lists weekday names starting on Sunday', () => {
    expect(weekdayNames('en')).toEqual(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'])
    expect(weekdayNames('en', 'long')[1]).toBe('Monday')
  })

  it('describes daily and yearly rules with and without an interval', () => {
    const base = { weekdays: undefined, monthDay: undefined, startOn: '2024-01-01' }
    expect(describeRule({ ...base, freq: 'daily', interval: 1 }, t, 'en')).toBe('recurrence.summary.daily|{"n":1}')
    expect(describeRule({ ...base, freq: 'yearly', interval: 3 }, t, 'en')).toBe('recurrence.summary.yearlyN|{"n":3}')
  })

  it('describes weekly rules with sorted days or the start weekday', () => {
    const base = { freq: 'weekly' as const, interval: 2, monthDay: undefined }
    expect(describeRule({ ...base, weekdays: [5, 1], startOn: '2024-01-01' }, t, 'en')).toBe(
      'recurrence.summary.weeklyN|{"n":2,"days":"Mon and Fri"}',
    )
    expect(describeRule({ ...base, interval: 0, weekdays: [], startOn: '2024-01-03' }, t, 'en')).toBe(
      'recurrence.summary.weekly|{"n":1,"days":"Wed"}',
    )
  })

  it('describes monthly rules by month day or the start day', () => {
    const base = { freq: 'monthly' as const, weekdays: undefined }
    expect(describeRule({ ...base, interval: 1, monthDay: 15, startOn: '2024-01-01' }, t, 'en')).toBe(
      'recurrence.summary.monthly|{"n":1,"day":15}',
    )
    expect(describeRule({ ...base, interval: 2, monthDay: undefined, startOn: '2024-01-09' }, t, 'en')).toBe(
      'recurrence.summary.monthlyN|{"n":2,"day":9}',
    )
  })
})
