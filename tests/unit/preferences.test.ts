import { describe, expect, it } from 'vitest'
import { decideSync, mergePreferences, normalizePreferences, serializePreferences } from '~/utils/preferences'

const AT = '2026-12-07T12:00:00.000Z'

describe('normalizePreferences', () => {
  it('keeps valid values and drops the rest', () => {
    expect(
      normalizePreferences({
        accent: '#10b981',
        dateSortedLists: ['a', 3, 'b'],
        hideDone: true,
        locale: 'pt-BR',
        updatedAt: AT,
        extra: 1,
      }),
    ).toEqual({
      accent: '#10b981',
      dateSortedLists: ['a', 'b'],
      hideDone: true,
      locale: 'pt-BR',
      updatedAt: AT,
    })
  })

  it('ignores the settings that belong to each device', () => {
    expect(
      normalizePreferences({
        hideDone: true,
        singleKey: false,
        theme: 'dark',
        updatedAt: AT,
        viewCompact: 'board',
        viewWide: 'focus',
      }),
    ).toEqual({ hideDone: true, updatedAt: AT })
  })

  it('rejects records without a valid time', () => {
    expect(normalizePreferences(null)).toBeNull()
    expect(normalizePreferences('x')).toBeNull()
    expect(normalizePreferences({ accent: '#000000' })).toBeNull()
    expect(normalizePreferences({ updatedAt: 'soon' })).toBeNull()
  })

  it('ignores malformed values', () => {
    expect(normalizePreferences({ accent: 'red', locale: '../../x', hideDone: 'yes', updatedAt: AT })).toEqual({
      updatedAt: AT,
    })
  })
})

describe('serializePreferences', () => {
  it('does not depend on key order', () => {
    expect(serializePreferences({ hideDone: true, accent: '#000000' })).toBe(
      serializePreferences({ accent: '#000000', hideDone: true }),
    )
  })
})

describe('decideSync', () => {
  const remote = { updatedAt: AT }

  it('applies a newer remote record or the first one this device sees', () => {
    expect(decideSync(remote, { synced: true, updatedAt: '2026-12-01T00:00:00.000Z' })).toBe('apply')
    expect(decideSync(remote, { synced: false })).toBe('apply')
  })

  it('pushes when there is nothing remote or local changes are newer', () => {
    expect(decideSync(null, { synced: true, updatedAt: AT })).toBe('push')
    expect(decideSync(remote, { synced: false, updatedAt: '2026-12-08T00:00:00.000Z' })).toBe('push')
  })

  it('does nothing when both sides agree', () => {
    expect(decideSync(remote, { synced: true, updatedAt: AT })).toBe('none')
  })
})

describe('mergePreferences', () => {
  it('takes the remote values the app can use and keeps the rest', () => {
    const base = { accent: '#000000', dateSortedLists: [], hideDone: false, locale: 'en' }
    expect(
      mergePreferences(
        base,
        { dateSortedLists: ['b', 'a'], hideDone: true, locale: 'xx', updatedAt: AT },
        (code) => code === 'de',
      ),
    ).toEqual({ ...base, dateSortedLists: ['a', 'b'], hideDone: true })
  })
})
