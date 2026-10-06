import { describe, expect, it } from 'vitest'
import { isOverdue, linkLabel, normalizeLink, splitReminder, toReminderIso } from '~/utils/taskFields'

describe('normalizeLink', () => {
  it('adds https to bare hosts and keeps http(s) links', () => {
    expect(normalizeLink('example.com/a')).toBe('https://example.com/a')
    expect(normalizeLink(' http://example.com ')).toBe('http://example.com/')
  })

  it('returns an empty string for blank input and null for unusable links', () => {
    expect(normalizeLink('  ')).toBe('')
    expect(normalizeLink('javascript:alert(1)')).toBeNull()
    expect(normalizeLink('https://')).toBeNull()
  })
})

describe('linkLabel', () => {
  it('shows the host without www', () => {
    expect(linkLabel('https://www.example.com/path')).toBe('example.com')
    expect(linkLabel('not a url')).toBe('not a url')
  })
})

describe('reminder helpers', () => {
  it('round-trips a local day and hour', () => {
    const iso = toReminderIso('2026-03-04', 9)!
    expect(splitReminder(iso)).toEqual({ day: '2026-03-04', hour: 9 })
  })

  it('rejects invalid input', () => {
    expect(toReminderIso('2026-3-4', 9)).toBeNull()
    expect(toReminderIso('2026-03-04', 24)).toBeNull()
    expect(splitReminder(undefined)).toBeNull()
    expect(splitReminder('nope')).toBeNull()
  })
})

describe('isOverdue', () => {
  it('is overdue only for open tasks with a past deadline', () => {
    expect(isOverdue('2026-01-01', false, '2026-01-02')).toBe(true)
    expect(isOverdue('2026-01-01', true, '2026-01-02')).toBe(false)
    expect(isOverdue('2026-01-02', false, '2026-01-02')).toBe(false)
    expect(isOverdue(undefined, false, '2026-01-02')).toBe(false)
  })
})
