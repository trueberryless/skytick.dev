import { afterEach, describe, expect, it, vi } from 'vitest'
import { changedAt, normalizeList, normalizeRecurrence, normalizeTodo, stamp } from '~/utils/records'

describe('normalizeTodo', () => {
  it('fills defaults and drops unknown or empty fields', () => {
    expect(normalizeTodo({ text: 'a', extra: 1 })).toEqual({
      list: '',
      text: 'a',
      done: false,
      createdAt: new Date(0).toISOString(),
    })
  })

  it('ignores doneAt on open tasks', () => {
    expect(normalizeTodo({ text: 'a', done: false, doneAt: '2026-01-01T00:00:00.000Z' }).doneAt).toBeUndefined()
    expect(normalizeTodo({ text: 'a', done: true, doneAt: '2026-01-01T00:00:00.000Z' }).doneAt).toBe(
      '2026-01-01T00:00:00.000Z',
    )
  })
})

describe('normalizeList', () => {
  it('keeps known fields', () => {
    expect(normalizeList({ name: 'Home', order: 2, icon: 'home', createdAt: 'x' })).toMatchObject({
      name: 'Home',
      order: 2,
      icon: 'home',
      createdAt: 'x',
    })
  })
})

describe('normalizeRecurrence', () => {
  it('falls back to daily and an interval of at least one', () => {
    const value = normalizeRecurrence({ freq: 'hourly', interval: 0, paused: true })
    expect(value).toMatchObject({ freq: 'daily', interval: 1, paused: true })
  })
})

describe('changedAt', () => {
  it('prefers updatedAt', () => {
    expect(changedAt({ createdAt: 'a', updatedAt: 'b' })).toBe('b')
    expect(changedAt({ createdAt: 'a' })).toBe('a')
  })
})

describe('stamp', () => {
  afterEach(() => vi.useRealTimers())

  it('never repeats a timestamp, even within one millisecond', () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-05-01T10:00:00.000Z') })
    const first = stamp()
    const second = stamp()
    expect(second > first).toBe(true)
  })
})
