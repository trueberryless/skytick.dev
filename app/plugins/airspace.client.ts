import type { OAuthSession } from '@atproto/oauth-client-browser'
import { createAirspace } from 'airspace'
import { createBrowserOAuth } from 'airspace/oauth/browser'
import { createLexSpaceBackend } from '~/utils/lex-space'
import { _setSharedBackend } from '~/utils/shared-backend'
import { collections, hasSharedScopes, spaces } from '~~/shared/atproto/collections'
import { FALLBACK_SCOPES, clientMetadataOptions } from '~~/shared/atproto/oauth'

const RECONNECT_MS = 30 * 1000

export default defineNuxtPlugin((nuxtApp) => {
  const authUser = useAuthUser()
  const router = useRouter()
  const connected = useConnected()
  const online = useOnline()
  const toast = useToast()
  const historyLog = useHistoryLog()
  const sharing = useSharingAccess()
  const shareResume = useShareResume()
  const origin = window.location.origin
  const remembered = rememberedIdentity()
  let oauth: Awaited<ReturnType<typeof createBrowserOAuth>> | null = null
  let connecting: Promise<void> | null = null
  let retryTimer: ReturnType<typeof setTimeout> | undefined

  if (remembered) authUser.value = remembered

  watch(authUser, (user) => {
    if (user) rememberIdentity(user)
  })

  function scheduleReconnect(delay = RECONNECT_MS) {
    clearTimeout(retryTimer)
    retryTimer = setTimeout(() => void reconnect(), delay)
  }

  function reconnect(): Promise<void> {
    if (connected.value || !authUser.value || !online.value) return Promise.resolve()
    connecting ??= connect().finally(() => (connecting = null))
    return connecting
  }

  async function restore(client: NonNullable<typeof oauth>, fromCallback: boolean) {
    const did = authUser.value?.did
    if (did && !fromCallback) {
      const session = await client.client.restore(did, false)
      return { did: session.did, session, state: null }
    }
    return client.init({ refresh: false })
  }

  async function connect(): Promise<void> {
    try {
      oauth ??= await createBrowserOAuth({
        ...clientMetadataOptions(origin),
        allowHttp: origin.startsWith('http://'),
      })
      _setOAuth(oauth)
    } catch (err) {
      console.error('[skytick] OAuth client init failed', err)
      if (authUser.value) scheduleReconnect()
      return
    }

    const fromCallback = Boolean(oauth.client.readCallbackParams())
    try {
      const result = await restore(oauth, fromCallback)
      if (!result) {
        endSession()
        return
      }
      if (await clearIfAccountChanged(result.did)) historyLog.state.value = {}

      _setAirspace(createAirspace({ identity: result.did, collections, spaces, session: result.session }))
      const handle = authUser.value?.did === result.did ? authUser.value.handle : null
      authUser.value = { did: result.did, handle }
      connected.value = true
      safeRemove(SIGNIN_HANDLE_KEY)
      safeRemove(SIGNIN_RETRY_KEY)
      if (result.state && window.location.hash) {
        history.replaceState(null, '', window.location.pathname + window.location.search)
      }
      const redirect = safeGet(SIGNIN_REDIRECT_KEY)
      safeRemove(SIGNIN_REDIRECT_KEY)
      if (result.state && redirect) void router.replace(redirect)
      void verifySession(result.session)
      const pending = takePendingShare()
      void enableSharing(result.session).then(() => {
        if (pending && fromCallback) shareResume.value = { rkey: pending, granted: sharing.value === 'granted' }
      })
    } catch (err) {
      const message = String((err as Error)?.message ?? err)
      const handle = safeGet(SIGNIN_HANDLE_KEY)
      const alreadyRetried = safeGet(SIGNIN_RETRY_KEY)
      const isScopeError = /scope|space declaration|retrieve space/i.test(message)
      const step = Number(alreadyRetried ?? 0)
      if (handle && step < FALLBACK_SCOPES.length && isScopeError) {
        safeSet(SIGNIN_RETRY_KEY, String(step + 1))
        try {
          await oauth.signIn(handle, { scopes: FALLBACK_SCOPES[step] })
          return
        } catch (retryErr) {
          console.error('[skytick] scope-fallback sign-in failed', retryErr)
        }
      }
      safeRemove(SIGNIN_HANDLE_KEY)
      safeRemove(SIGNIN_RETRY_KEY)
      const pending = takePendingShare()
      if (pending && fromCallback) shareResume.value = { rkey: pending, granted: false }
      if (await isSessionLost(err)) {
        endSession()
        return
      }
      console.error('[skytick] OAuth init failed', err)
      if (authUser.value) scheduleReconnect(pending && fromCallback ? 0 : RECONNECT_MS)
    }
  }

  async function enableSharing(session: OAuthSession) {
    try {
      const info = await session.getTokenInfo()
      sharing.value = hasSharedScopes(info.scope) ? 'granted' : 'missing'
      if (sharing.value === 'granted') _setSharedBackend(await createLexSpaceBackend(session as never))
    } catch (err) {
      console.error('[skytick] could not enable shared lists', err)
      sharing.value = 'missing'
    }
  }

  async function verifySession(session: OAuthSession) {
    try {
      await session.getTokenInfo()
    } catch (err) {
      if (await isSessionLost(err)) endSession()
    }
  }

  function endSession() {
    const hadUser = Boolean(authUser.value)
    _setAirspace(null)
    _setSharedBackend(null)
    sharing.value = 'unknown'
    connected.value = false
    rememberIdentity(null)
    authUser.value = null
    if (!hadUser) return

    const t = nuxtApp.vueApp.config.globalProperties.$t as (key: string) => string
    toast.add({
      id: 'session-expired',
      title: t('login.expired'),
      icon: 'i-lucide-log-in',
      color: 'warning',
      actions: [{ label: t('common.signIn'), onClick: () => void router.push('/login') }],
    })
  }

  watch(online, (isOnline) => {
    if (isOnline) void reconnect()
  })

  if (remembered) {
    _markAuthReady()
    if (online.value) connecting = connect().finally(() => (connecting = null))
    return
  }
  connecting = connect().finally(() => {
    connecting = null
    _markAuthReady()
  })
})

const LAST_DID_KEY = 'skytick-last-did'

async function isSessionLost(err: unknown): Promise<boolean> {
  const { TokenInvalidError, TokenRefreshError, TokenRevokedError } = await import('@atproto/oauth-client-browser')
  return err instanceof TokenRefreshError || err instanceof TokenRevokedError || err instanceof TokenInvalidError
}

async function clearIfAccountChanged(did: string): Promise<boolean> {
  let last: string | null = null
  try {
    last = localStorage.getItem(LAST_DID_KEY)
  } catch {
    last = null
  }
  const changed = Boolean(last && last !== did)
  if (changed) {
    try {
      await clearLocalData()
    } catch (err) {
      console.error('[skytick] failed to clear local data on account switch', err)
    }
    try {
      localStorage.removeItem('skytick-accent')
      localStorage.removeItem('skytick-active-list')
    } catch {}
    usePreferencesMeta().value = { synced: false }
  }
  try {
    localStorage.setItem(LAST_DID_KEY, did)
  } catch {}
  return changed
}

function takePendingShare(): string | null {
  const pending = safeGet(SHARE_PENDING_KEY)
  safeRemove(SHARE_PENDING_KEY)
  return pending
}

function safeGet(key: string): string | null {
  try {
    return sessionStorage.getItem(key)
  } catch {
    return null
  }
}
function safeSet(key: string, value: string): void {
  try {
    sessionStorage.setItem(key, value)
  } catch {}
}
function safeRemove(key: string): void {
  try {
    sessionStorage.removeItem(key)
  } catch {}
}
