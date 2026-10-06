import { describe, expect, it, vi } from 'vitest'
import {
  onlineAirspace,
  readAirspace,
  rememberedIdentity,
  rememberIdentity,
  requireAirspace,
  signOut,
  useAirspace,
  useHydrated,
  useIsLoggedIn,
  useOAuth,
  _setOAuth,
} from '~/composables/useAirspace'
import { oauth } from '../support/oauth'
import { signIn } from '../support/session'
import '../support/reset'

describe('identity memory', () => {
  it('remembers and forgets the identity', () => {
    expect(rememberedIdentity()).toBeNull()
    rememberIdentity({ did: 'did:plc:me', handle: 'me.test' })
    expect(rememberedIdentity()).toEqual({ did: 'did:plc:me', handle: 'me.test' })
    localStorage.setItem('skytick-identity', JSON.stringify({ did: 'did:plc:x' }))
    expect(rememberedIdentity()).toEqual({ did: 'did:plc:x', handle: null })
    localStorage.setItem('skytick-identity', '{}')
    expect(rememberedIdentity()).toBeNull()
    localStorage.setItem('skytick-identity', 'nope')
    expect(rememberedIdentity()).toBeNull()
    rememberIdentity(null)
    expect(localStorage.getItem('skytick-identity')).toBeNull()
  })

  it('survives unavailable storage', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    expect(() => rememberIdentity({ did: 'did:plc:me', handle: null })).not.toThrow()
  })
})

describe('airspace access', () => {
  it('exposes the client and the logged in flag after hydration', () => {
    expect(useAirspace()).toBeNull()
    expect(onlineAirspace()).toBeNull()
    expect(() => requireAirspace()).toThrow('not authenticated')
    const loggedIn = useIsLoggedIn()
    expect(loggedIn.value).toBe(false)
    useHydrated().value = true
    signIn()
    expect(loggedIn.value).toBe(true)
    expect(requireAirspace()).toBe(useAirspace())
    expect(onlineAirspace()).not.toBeNull()
  })

  it('does not use the client while offline', () => {
    signIn()
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    expect(onlineAirspace()).toBeNull()
  })

  it('caches clients that read other repositories', () => {
    const a = readAirspace('did:plc:a')
    expect(a).toBe(readAirspace('did:plc:a'))
    expect(a).not.toBe(readAirspace('did:plc:b'))
  })
})

describe('signOut', () => {
  it('revokes the session and forgets the identity', async () => {
    signIn()
    _setOAuth(oauth as never)
    rememberIdentity({ did: 'did:plc:me', handle: 'me.test' })
    await signOut()
    expect(oauth.revoke).toHaveBeenCalledWith('did:plc:me')
    expect(rememberedIdentity()).toBeNull()
    expect(useOAuth()).toBe(oauth)
    _setOAuth(null)
  })

  it('still signs out when revoking fails or there is no client', async () => {
    signIn()
    _setOAuth(oauth as never)
    oauth.revoke.mockRejectedValueOnce(new Error('offline'))
    rememberIdentity({ did: 'did:plc:me', handle: 'me.test' })
    await signOut()
    expect(rememberedIdentity()).toBeNull()
    _setOAuth(null)
    await signOut()
  })
})
