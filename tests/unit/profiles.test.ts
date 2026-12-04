import { describe, expect, it, vi } from 'vitest'
import { fetchProfiles, isDid, normalizeHandle, resolveHandle, searchProfiles } from '~/utils/profiles'

function fetcher(body: unknown, ok = true) {
  return vi.fn(async (_url: URL) => ({ ok, json: async () => body }) as Response)
}

describe('profiles', () => {
  it('recognises DIDs and handles', () => {
    expect(isDid('did:plc:abc123')).toBe(true)
    expect(isDid('alice.test')).toBe(false)
    expect(normalizeHandle(' @Alice.Bsky.Social ')).toBe('alice.bsky.social')
    expect(normalizeHandle('not a handle')).toBeNull()
  })

  it('fetches profiles in one request and keeps only the fields it shows', async () => {
    const fetch = fetcher({ profiles: [{ did: 'did:plc:a', handle: 'a.test', displayName: 'A', extra: 1 }] })
    expect(await fetchProfiles([], fetch)).toEqual([])
    expect(await fetchProfiles(['did:plc:a'], fetch)).toEqual([
      { did: 'did:plc:a', handle: 'a.test', displayName: 'A' },
    ])
    expect(fetch.mock.calls[0]![0].searchParams.getAll('actors')).toEqual(['did:plc:a'])
    expect(await fetchProfiles(['did:plc:a'], fetcher({}, false))).toEqual([])
  })

  it('searches only once two characters were typed', async () => {
    const fetch = fetcher({ actors: [{ did: 'did:plc:b', handle: 'bob.test', avatar: 'https://x/y.jpg' }] })
    expect(await searchProfiles('@b', fetch)).toEqual([])
    expect(await searchProfiles('@bo', fetch)).toEqual([
      { did: 'did:plc:b', handle: 'bob.test', avatar: 'https://x/y.jpg' },
    ])
    expect(fetch.mock.calls[0]![0].searchParams.get('q')).toBe('bo')
    expect(await searchProfiles('bob', fetcher({}, false))).toEqual([])
    expect(await searchProfiles('bob', fetcher({}))).toEqual([])
  })

  it('resolves a handle to a DID', async () => {
    expect(await resolveHandle('a.test', fetcher({ did: 'did:plc:a' }))).toBe('did:plc:a')
    expect(await resolveHandle('a.test', fetcher({ did: 'nope' }))).toBeNull()
    expect(await resolveHandle('a.test', fetcher({}, false))).toBeNull()
  })
})
