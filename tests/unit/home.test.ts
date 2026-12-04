import { describe, expect, it } from 'vitest'
import { isOwnHome, isSharedHome, sharedHome, sharedRefOf, targetFor, visibilityOf } from '~/utils/home'

const REF = { authority: 'did:plc:owner', skey: '3abc' }

describe('home', () => {
  it('round-trips shared references', () => {
    const home = sharedHome(REF)
    expect(home).toBe('shared:did:plc:owner/3abc')
    expect(isSharedHome(home)).toBe(true)
    expect(sharedRefOf(home)).toEqual(REF)
  })

  it('rejects homes that are not shared', () => {
    expect(isSharedHome('private')).toBe(false)
    expect(isSharedHome(undefined)).toBe(false)
    expect(sharedRefOf('public')).toBeNull()
    expect(sharedRefOf('shared:nothing')).toBeNull()
  })

  it('maps homes to a visibility and a storage target', () => {
    expect(visibilityOf(undefined)).toBe('private')
    expect(visibilityOf('public')).toBe('public')
    expect(visibilityOf(sharedHome(REF))).toBe('shared')
    expect(targetFor(undefined)).toBe('vault')
    expect(targetFor('private')).toBe('vault')
    expect(targetFor('public')).toBe('public')
    expect(targetFor(sharedHome(REF))).toBe(sharedHome(REF))
  })

  it('knows who owns a list', () => {
    expect(isOwnHome('private', undefined)).toBe(true)
    expect(isOwnHome(sharedHome(REF), 'did:plc:owner')).toBe(true)
    expect(isOwnHome(sharedHome(REF), 'did:plc:friend')).toBe(false)
  })
})
