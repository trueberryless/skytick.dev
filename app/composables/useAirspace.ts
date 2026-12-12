import type { Airspace } from 'airspace'
import { createAirspace } from 'airspace'
import type { BrowserOAuth } from 'airspace/oauth/browser'
import { clearReminders } from '~/utils/reminders'
import { collections, scopes, spaces } from '~~/shared/atproto/collections'

export type SkytickAirspace = Airspace<typeof collections, typeof spaces>

export const SIGNIN_HANDLE_KEY = 'skytick-signin-handle'
export const SIGNIN_RETRY_KEY = 'skytick-signin-retried'
export const SIGNIN_REDIRECT_KEY = 'skytick-signin-redirect'
export const SHARE_PENDING_KEY = 'skytick-share-pending'

let _resolveAuthReady!: () => void
export const authReady: Promise<void> = new Promise((resolve) => {
  _resolveAuthReady = resolve
})
export function _markAuthReady(): void {
  _resolveAuthReady()
}

let _oauth: BrowserOAuth | null = null
let _airspace: SkytickAirspace | null = null

export function _setOAuth(client: BrowserOAuth | null) {
  _oauth = client
}

export function _setAirspace(client: SkytickAirspace | null) {
  _airspace = client
}

export interface AuthUser {
  did: string
  handle: string | null
}

export function useAuthUser() {
  return useState<AuthUser | null>('skytick-auth', () => null)
}

const IDENTITY_KEY = 'skytick-identity'

export function rememberedIdentity(): AuthUser | null {
  try {
    const raw = localStorage.getItem(IDENTITY_KEY)
    const parsed = raw ? (JSON.parse(raw) as Partial<AuthUser>) : null
    return parsed?.did ? { did: parsed.did, handle: parsed.handle ?? null } : null
  } catch {
    return null
  }
}

export function rememberIdentity(user: AuthUser | null): void {
  try {
    if (user) localStorage.setItem(IDENTITY_KEY, JSON.stringify(user))
    else localStorage.removeItem(IDENTITY_KEY)
  } catch {}
}

export type SharingAccess = 'unknown' | 'granted' | 'missing'

export function useSharingAccess() {
  return useState<SharingAccess>('skytick-sharing', () => 'unknown')
}

export interface ShareResume {
  rkey: string
  granted: boolean
}

export function useShareResume() {
  return useState<ShareResume | null>('skytick-share-resume', () => null)
}

export async function requestSharingAccess(rkey?: string): Promise<void> {
  const user = useAuthUser().value
  if (!_oauth || !user) return
  const identifier = user.handle ?? user.did
  try {
    sessionStorage.setItem(SIGNIN_HANDLE_KEY, identifier)
    sessionStorage.removeItem(SIGNIN_RETRY_KEY)
    if (rkey) sessionStorage.setItem(SHARE_PENDING_KEY, rkey)
    sessionStorage.setItem(SIGNIN_REDIRECT_KEY, window.location.pathname + window.location.search)
  } catch {}
  await _oauth.signIn(identifier, { scopes })
}

export function useConnected() {
  return useState('skytick-connected', () => false)
}

export function useHydrated() {
  return useState('skytick-hydrated', () => false)
}

export function useIsLoggedIn() {
  const user = useAuthUser()
  const hydrated = useHydrated()
  return computed(() => hydrated.value && Boolean(user.value))
}

export function useOAuth(): BrowserOAuth | null {
  return _oauth
}

export function useAirspace(): SkytickAirspace | null {
  return _airspace
}

export function onlineAirspace(): SkytickAirspace | null {
  return import.meta.client && navigator.onLine ? _airspace : null
}

export function requireAirspace(): SkytickAirspace {
  if (!_airspace) throw new Error('Skytick: not authenticated')
  return _airspace
}

const _readClients = new Map<string, SkytickAirspace>()

export function readAirspace(did: string): SkytickAirspace {
  let client = _readClients.get(did)
  if (!client) {
    client = createAirspace({ identity: did, collections, spaces })
    _readClients.set(did, client)
  }
  return client
}

export async function signOut(): Promise<void> {
  const oauth = _oauth
  const user = useAuthUser()
  const cleared = clearReminders()
  try {
    if (oauth && user.value) await oauth.revoke(user.value.did)
  } catch {}
  rememberIdentity(null)
  await cleared
  if (import.meta.client) window.location.href = '/'
}
