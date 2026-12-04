import { describe, expect, it } from 'vitest'
import { hasSharedScopes, scopes, sharedScopes } from '~~/shared/atproto/collections'
import { FALLBACK_SCOPES } from '~~/shared/atproto/oauth'
import { _setSharedBackend, collectionForNsid, parseSpaceUri, sharedBackend, spaceUriFor } from '~/utils/shared-backend'

describe('space URIs', () => {
  it('parses and builds shared space URIs', () => {
    const uri = spaceUriFor('dev.skytick.shared', { authority: 'did:plc:a', skey: '3k' })
    expect(uri).toBe('at:space/did:plc:a/dev.skytick.shared/3k')
    expect(parseSpaceUri(`${uri}/did:plc:b/dev.skytick.todo/1`)).toEqual({
      authority: 'did:plc:a',
      skey: '3k',
      type: 'dev.skytick.shared',
    })
    expect(parseSpaceUri('at://did:plc:a/dev.skytick.todo/1')).toBeNull()
  })

  it('maps record NSIDs to collections', () => {
    expect(collectionForNsid('dev.skytick.todo')).toBe('todo')
    expect(collectionForNsid('app.bsky.feed.post')).toBeNull()
  })

  it('holds the active backend', () => {
    expect(sharedBackend()).toBeNull()
    _setSharedBackend({} as never)
    expect(sharedBackend()).toEqual({})
    _setSharedBackend(null)
  })
})

describe('sharing scopes', () => {
  it('requests access to own and joined shared lists', () => {
    expect(sharedScopes).toEqual([
      'space:dev.skytick.shared?manage=create&manage=update&manage=delete',
      'space:dev.skytick.shared?authority=*',
    ])
    expect(scopes).toEqual(expect.arrayContaining(sharedScopes))
  })

  it('detects whether a session was granted sharing', () => {
    expect(hasSharedScopes(scopes.join(' '))).toBe(true)
    expect(hasSharedScopes('atproto repo:dev.skytick.todo')).toBe(false)
    expect(hasSharedScopes(undefined)).toBe(false)
  })

  it('falls back to private lists only, then to public records only', () => {
    expect(FALLBACK_SCOPES[0]).not.toEqual(expect.arrayContaining(sharedScopes))
    expect(FALLBACK_SCOPES[0]!.some((s) => s.startsWith('space:dev.skytick.vault'))).toBe(true)
    expect(FALLBACK_SCOPES[1]!.some((s) => s.startsWith('space:'))).toBe(false)
  })
})
