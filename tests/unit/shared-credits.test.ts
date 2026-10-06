import { describe, expect, it } from 'vitest'
import { HANDLE_FIELD, HANDLE_HEADING, isDid, normalizeHandle } from '~~/shared/credits'

describe('handle field', () => {
  it('exposes the form field and its heading', () => {
    expect(HANDLE_FIELD).toBe('handle')
    expect(HANDLE_HEADING).toContain('handle')
  })
})

describe('isDid', () => {
  it('accepts plc and web DIDs', () => {
    expect(isDid('did:plc:pbjvqaziagcyv2vqodldn5op')).toBe(true)
    expect(isDid('did:web:example.com')).toBe(true)
  })

  it('rejects everything else', () => {
    expect(isDid('did:plc:short')).toBe(false)
    expect(isDid('did:key:abc')).toBe(false)
    expect(isDid(4)).toBe(false)
  })
})

describe('normalizeHandle', () => {
  it('strips prefixes and lowercases', () => {
    expect(normalizeHandle('  @Alice.Bsky.Social ')).toBe('alice.bsky.social')
    expect(normalizeHandle('at://bob.example.com')).toBe('bob.example.com')
  })

  it('rejects invalid handles', () => {
    expect(normalizeHandle('nodots')).toBeNull()
    expect(normalizeHandle('a.b-')).toBeNull()
    expect(normalizeHandle(`${'a'.repeat(250)}.com`)).toBeNull()
  })
})
