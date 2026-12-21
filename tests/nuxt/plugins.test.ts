import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { effectScope } from 'vue'
import {
  _markAuthReady,
  useAirspace,
  useAuthUser,
  useConnected,
  useHydrated,
  useShareResume,
  rememberedIdentity,
} from '~/composables/useAirspace'
import airspacePlugin from '~/plugins/airspace.client'
import hydratedPlugin from '~/plugins/hydrated.client'
import installPromptPlugin from '~/plugins/install-prompt.client'
import offlinePlugin from '~/plugins/offline.client'
import serviceWorkerPlugin from '~/plugins/service-worker.client'
import todosPlugin from '~/plugins/todos.client'
import { dayKey } from '~/utils/day'
import { getDb } from '~/utils/db'
import { sharedBackend } from '~/utils/shared-backend'
import { stubNavigator } from '../support/navigator'
import { createBrowserOAuth, createSession, oauth } from '../support/oauth'
import { signIn } from '../support/session'
import '../support/reset'

vi.mock('airspace', async (importOriginal) => {
  const support = await import('../support/airspace')
  return { ...(await importOriginal<typeof import('airspace')>()), createAirspace: () => support.createFakeAirspace() }
})

vi.mock('~/utils/lex-space', () => ({
  createLexSpaceBackend: vi.fn(async () => ({ discover: vi.fn(async () => []) })),
}))

function run(plugin: unknown) {
  const app = useNuxtApp()
  const definition = plugin as { setup?: (a: unknown) => unknown } | ((a: unknown) => unknown)
  return app.runWithContext(() => (typeof definition === 'function' ? definition(app) : definition.setup!(app)))
}

function hurry(delays: number[]) {
  const real = globalThis.setTimeout
  vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void, ms?: number, ...rest: unknown[]) =>
    real(fn, ms !== undefined && delays.includes(ms) ? 0 : ms, ...rest)) as typeof setTimeout)
}

beforeEach(() => {
  oauth.init.mockReset().mockResolvedValue(null)
  oauth.client.restore.mockReset().mockImplementation(async (did: string) => createSession(did))
  oauth.client.readCallbackParams.mockReset().mockReturnValue(null)
  oauth.signIn.mockClear()
  createBrowserOAuth.mockClear()
  _markAuthReady()
})

afterEach(() => vi.useRealTimers())

describe('hydrated plugin', () => {
  it('marks the app hydrated at once when it is not hydrating', () => {
    const state = useHydrated()
    state.value = false
    const plugin = hydratedPlugin as unknown as { setup: (a: unknown) => void }
    plugin.setup({ isHydrating: false })
    expect(state.value).toBe(true)
  })

  it('waits for the first suspense to resolve while hydrating', () => {
    const state = useHydrated()
    state.value = false
    let resolve = () => {}
    const plugin = hydratedPlugin as unknown as { setup: (a: unknown) => void }
    plugin.setup({ isHydrating: true, hooks: { hookOnce: (_: string, cb: () => void) => (resolve = cb) } })
    expect(state.value).toBe(false)
    resolve()
    expect(state.value).toBe(true)
  })
})

describe('todos plugin', () => {
  it('loads the tasks and runs the recurrence when the day changes', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
    vi.setSystemTime(new Date('2026-06-15T23:59:00'))
    await run(todosPlugin)
    await vi.waitFor(async () => expect(await getDb().lists.count()).toBe(1))
    const todos = useTodos()
    await todos.addRule('Daily', todos.activeListId.value, {
      freq: 'daily',
      interval: 1,
      startOn: dayKey(new Date()),
    })
    const before = await getDb().todos.count()

    vi.setSystemTime(new Date('2026-06-15T23:59:30'))
    await vi.advanceTimersByTimeAsync(60_000)
    vi.setSystemTime(new Date('2026-06-16T00:01:00'))
    await vi.advanceTimersByTimeAsync(60_000)
    await vi.waitFor(async () => expect(await getDb().todos.count()).toBeGreaterThan(before))
  })

  it('rolls over when the tab becomes visible again', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-06-15T12:00:00'))
    await run(todosPlugin)
    await vi.waitFor(async () => expect(await getDb().lists.count()).toBe(1))
    const todos = useTodos()
    await todos.addRule('Daily', todos.activeListId.value, { freq: 'daily', interval: 1, startOn: '2026-06-15' })
    const before = await getDb().todos.count()
    vi.setSystemTime(new Date('2026-06-17T12:00:00'))
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    expect(await getDb().todos.count()).toBe(before)
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.waitFor(async () => expect(await getDb().todos.count()).toBeGreaterThan(before))
  })
})

describe('sync plugin', () => {
  it('does nothing while signed out', async () => {
    await run(offlinePlugin)
    await vi.waitFor(() => expect(useSync().pending.value).toBe(0))
    expect(await getDb().outbox.count()).toBe(0)
  })

  it('uploads queued changes and pulls remote ones', async () => {
    const airspace = signIn()
    useConnected().value = true
    useHydrated().value = true
    airspace.vault.todo.rows.set('remote1', {
      text: 'from elsewhere',
      done: false,
      list: 'l',
      createdAt: '2026-01-01T00:00:00.000Z',
    })
    await run(offlinePlugin)
    await vi.waitFor(async () => expect(await getDb().todos.get('remote1')).toBeTruthy())
  })

  it('syncs again when the connection comes back and when the tab returns after a while', async () => {
    const airspace = signIn()
    useHydrated().value = true
    await run(offlinePlugin)
    airspace.vault.todo.list.mockClear()
    useConnected().value = true
    await vi.waitFor(() => expect(airspace.vault.todo.list).toHaveBeenCalled())

    airspace.vault.todo.list.mockClear()
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 10 * 60 * 1000)
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.waitFor(() => expect(airspace.vault.todo.list).toHaveBeenCalled())
  })

  it('does not sync a tab that was visible a moment ago', async () => {
    const airspace = signIn()
    useConnected().value = true
    useHydrated().value = true
    await run(offlinePlugin)
    await vi.waitFor(() => expect(airspace.vault.todo.list).toHaveBeenCalled())
    await vi.waitFor(() => expect(useSync().pending.value).toBe(0))
    airspace.vault.todo.list.mockClear()
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    document.dispatchEvent(new Event('visibilitychange'))
    expect(airspace.vault.todo.list).not.toHaveBeenCalled()
  })

  it('checks shared lists more often', async () => {
    const airspace = signIn()
    useConnected().value = true
    useHydrated().value = true
    await getDb().lists.put({
      rkey: 'sk',
      value: { name: 'Shared', createdAt: '2026-01-01T00:00:00.000Z' },
      synced: true,
      home: 'shared:did:plc:me/sk',
    })
    await run(offlinePlugin)
    await vi.waitFor(() => expect(airspace.vault.todo.list).toHaveBeenCalled())
    await vi.waitFor(() => expect(useTodos().lists.value.some((l) => l.rkey === 'sk')).toBe(true))
    airspace.vault.todo.list.mockClear()
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 60 * 1000)
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.waitFor(() => expect(airspace.vault.todo.list).toHaveBeenCalled())
  })
})

describe('airspace plugin', () => {
  const session = createSession()

  function remember() {
    localStorage.setItem('skytick-identity', JSON.stringify({ did: 'did:plc:me', handle: 'me.test' }))
  }

  it('signs in with a restored session and follows the saved redirect', async () => {
    oauth.init.mockResolvedValue({ did: 'did:plc:me', session, state: 'x' })
    sessionStorage.setItem('skytick-signin-redirect', '/settings')
    sessionStorage.setItem('skytick-signin-handle', 'me.test')
    sessionStorage.setItem('skytick-signin-retried', '1')
    history.replaceState(null, '', '/#state=abc')
    const replace = vi.spyOn(useRouter(), 'replace').mockResolvedValue(undefined)
    await run(airspacePlugin)
    await vi.waitFor(() => expect(useConnected().value).toBe(true))
    expect(oauth.init).toHaveBeenCalledWith({ refresh: false })
    expect(useAirspace()).not.toBeNull()
    expect(useAuthUser().value).toMatchObject({ did: 'did:plc:me' })
    expect(sessionStorage.getItem('skytick-signin-handle')).toBeNull()
    expect(sessionStorage.getItem('skytick-signin-retried')).toBeNull()
    expect(localStorage.getItem('skytick-last-did')).toBe('did:plc:me')
    expect(window.location.hash).toBe('')
    await vi.waitFor(() => expect(replace).toHaveBeenCalledWith('/settings'))
    await vi.waitFor(() => expect(rememberedIdentity()).toMatchObject({ did: 'did:plc:me' }))
  })

  it('keeps the handle of an already known user and does not redirect without a state', async () => {
    useAuthUser().value = { did: 'did:plc:me', handle: 'me.test' }
    const replace = vi.spyOn(useRouter(), 'replace').mockResolvedValue(undefined)
    await run(airspacePlugin)
    await vi.waitFor(() => expect(useConnected().value).toBe(true))
    expect(useAuthUser().value).toEqual({ did: 'did:plc:me', handle: 'me.test' })
    expect(replace).not.toHaveBeenCalled()
  })

  it('clears local data and the undo history when a different account signs in', async () => {
    localStorage.setItem('skytick-last-did', 'did:plc:other')
    localStorage.setItem('skytick-accent', '#fff')
    localStorage.setItem('skytick-active-list', 'x')
    localStorage.setItem('skytick-preferences', JSON.stringify({ synced: true, updatedAt: '2030-01-01T00:00:00.000Z' }))
    const log = useHistoryLog()
    log.state.value = { home: { undo: [{ kind: 'data', at: 1, summary: 'theirs', changes: [] }], redo: [] } }
    await getDb().todos.put({ rkey: 't', value: {} as never, synced: true })
    oauth.init.mockResolvedValue({ did: 'did:plc:me', session })
    await run(airspacePlugin)
    await vi.waitFor(() => expect(localStorage.getItem('skytick-last-did')).toBe('did:plc:me'))
    expect(localStorage.getItem('skytick-accent')).toBeNull()
    expect(localStorage.getItem('skytick-active-list')).toBeNull()
    expect(JSON.parse(localStorage.getItem('skytick-preferences')!)).toEqual({ synced: false })
    expect(await getDb().todos.count()).toBe(0)
    await vi.waitFor(() => expect(log.canUndo.value).toBe(false))
    expect(JSON.parse(localStorage.getItem('skytick-history')!)).toEqual({})
  })

  it('keeps the undo history when the same account signs in again', async () => {
    localStorage.setItem('skytick-last-did', 'did:plc:me')
    const log = useHistoryLog()
    log.state.value = { home: { undo: [{ kind: 'data', at: 1, summary: 'mine', changes: [] }], redo: [] } }
    oauth.init.mockResolvedValue({ did: 'did:plc:me', session })
    await run(airspacePlugin)
    await vi.waitFor(() => expect(useConnected().value).toBe(true))
    expect(log.canUndo.value).toBe(true)
  })

  it('still signs in when local data cannot be cleared on an account switch', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    localStorage.setItem('skytick-last-did', 'did:plc:other')
    vi.spyOn(getDb().tables[0]!, 'clear').mockRejectedValue(new Error('idb'))
    oauth.init.mockResolvedValue({ did: 'did:plc:me', session })
    await run(airspacePlugin)
    await vi.waitFor(() => expect(localStorage.getItem('skytick-last-did')).toBe('did:plc:me'))
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('account switch'), expect.anything())
  })

  it('signs the remembered user in at once without waiting for the network', async () => {
    remember()
    oauth.client.restore.mockReturnValueOnce(new Promise(() => undefined))
    await run(airspacePlugin)
    expect(useAuthUser().value).toMatchObject({ did: 'did:plc:me', handle: 'me.test' })
    expect(useConnected().value).toBe(false)
  })

  it('restores the remembered session from storage and checks the tokens in the background', async () => {
    remember()
    const restored = createSession()
    oauth.client.restore.mockResolvedValueOnce(restored)
    await run(airspacePlugin)
    await vi.waitFor(() => expect(useConnected().value).toBe(true))
    expect(oauth.client.restore).toHaveBeenCalledWith('did:plc:me', false)
    expect(oauth.init).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(restored.getTokenInfo).toHaveBeenCalled())
    expect(useAuthUser().value).toMatchObject({ did: 'did:plc:me', handle: 'me.test' })
  })

  it('handles a sign-in redirect even when a user is remembered', async () => {
    remember()
    oauth.client.readCallbackParams.mockReturnValueOnce(new URLSearchParams('state=x&code=y'))
    oauth.init.mockResolvedValue({ did: 'did:plc:me', session, state: 'x' })
    await run(airspacePlugin)
    await vi.waitFor(() => expect(useConnected().value).toBe(true))
    expect(oauth.init).toHaveBeenCalled()
    expect(oauth.client.restore).not.toHaveBeenCalled()
  })

  it('signs out and offers to sign in again when the session has expired', async () => {
    const { TokenRefreshError } = await import('@atproto/oauth-client-browser')
    remember()
    const restored = createSession()
    restored.getTokenInfo.mockRejectedValueOnce(new TokenRefreshError('did:plc:me', 'revoked'))
    oauth.client.restore.mockResolvedValueOnce(restored)
    const push = vi.spyOn(useRouter(), 'push').mockResolvedValue(undefined)
    await run(airspacePlugin)
    await vi.waitFor(() => expect(useAuthUser().value).toBeNull())
    expect(useConnected().value).toBe(false)
    expect(useAirspace()).toBeNull()
    expect(localStorage.getItem('skytick-identity')).toBeNull()
    const expired = () => useToast().toasts.value.find((t) => t.id === 'session-expired')
    await vi.waitFor(() => expect(expired()).toBeDefined())
    ;(expired()!.actions![0]!.onClick as () => void)()
    expect(push).toHaveBeenCalledWith('/login')
  })

  it('forgets the identity when the stored session is gone', async () => {
    const { TokenRefreshError } = await import('@atproto/oauth-client-browser')
    remember()
    oauth.client.restore.mockRejectedValueOnce(new TokenRefreshError('did:plc:me', 'deleted'))
    await run(airspacePlugin)
    await vi.waitFor(() => expect(localStorage.getItem('skytick-identity')).toBeNull())
    expect(useAuthUser().value).toBeNull()
  })

  it('stays signed out quietly when there is no session at all', async () => {
    await run(airspacePlugin)
    await vi.waitFor(() => expect(oauth.init).toHaveBeenCalled())
    expect(useAuthUser().value).toBeNull()
    expect(useToast().toasts.value.some((t) => t.id === 'session-expired')).toBe(false)
  })

  it('retries the sign in with reduced scopes once when scopes are missing', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    sessionStorage.setItem('skytick-signin-handle', 'me.test')
    oauth.init.mockRejectedValue(new Error('missing scope declaration'))
    await run(airspacePlugin)
    await vi.waitFor(() =>
      expect(oauth.signIn).toHaveBeenCalledWith('me.test', expect.objectContaining({ scopes: expect.anything() })),
    )
    expect(sessionStorage.getItem('skytick-signin-retried')).toBe('1')
  })

  it('drops the sharing scopes first and the private space second', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    sessionStorage.setItem('skytick-signin-handle', 'me.test')
    sessionStorage.setItem('skytick-signin-retried', '1')
    oauth.init.mockRejectedValue(new Error('missing scope'))
    await run(airspacePlugin)
    await vi.waitFor(() => expect(oauth.signIn).toHaveBeenCalled())
    const { scopes } = (oauth.signIn.mock.calls.at(-1) as unknown[])[1] as { scopes: string[] }
    expect(scopes.some((s) => s.startsWith('space:'))).toBe(false)
    expect(sessionStorage.getItem('skytick-signin-retried')).toBe('2')
  })

  it('stops retrying once every fallback was tried', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    sessionStorage.setItem('skytick-signin-handle', 'me.test')
    sessionStorage.setItem('skytick-signin-retried', '2')
    oauth.init.mockRejectedValue(new Error('missing scope'))
    await run(airspacePlugin)
    await vi.waitFor(() => expect(sessionStorage.getItem('skytick-signin-handle')).toBeNull())
    expect(oauth.signIn).not.toHaveBeenCalled()
  })

  it('enables shared lists when the session was granted the sharing scopes', async () => {
    const { scopes } = await import('~~/shared/atproto/collections')
    const granted = { ...createSession(), getTokenInfo: vi.fn(async () => ({ scope: scopes.join(' ') })) }
    oauth.init.mockResolvedValue({ did: 'did:plc:me', session: granted })
    await run(airspacePlugin)
    await vi.waitFor(() => expect(useSharingAccess().value).toBe('granted'))
    expect(sharedBackend()).not.toBeNull()
  })

  it('asks for sharing when the session lacks the scopes or the check fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    oauth.init.mockResolvedValue({
      did: 'did:plc:me',
      session: { ...createSession(), getTokenInfo: vi.fn(async () => ({ scope: 'atproto' })) },
    })
    await run(airspacePlugin)
    await vi.waitFor(() => expect(useSharingAccess().value).toBe('missing'))
    expect(sharedBackend()).toBeNull()
  })

  it('treats a failed token check as missing sharing access', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const failing = { ...createSession(), getTokenInfo: vi.fn(async () => Promise.reject(new Error('offline'))) }
    oauth.init.mockResolvedValue({ did: 'did:plc:me', session: failing })
    await run(airspacePlugin)
    await vi.waitFor(() => expect(useSharingAccess().value).toBe('missing'))
  })

  it('signs in again with every scope to allow sharing', async () => {
    oauth.init.mockResolvedValue({ did: 'did:plc:me', session })
    await run(airspacePlugin)
    await vi.waitFor(() => expect(useConnected().value).toBe(true))
    useAuthUser().value = { did: 'did:plc:me', handle: 'me.test' }
    await requestSharingAccess()
    const { scopes } = await import('~~/shared/atproto/collections')
    expect(oauth.signIn).toHaveBeenCalledWith('me.test', { scopes })
    expect(sessionStorage.getItem('skytick-signin-handle')).toBe('me.test')
    expect(sessionStorage.getItem('skytick-signin-redirect')).toBe('/')
  })

  it('remembers which list to share while the permission is requested', async () => {
    oauth.init.mockResolvedValue({ did: 'did:plc:me', session })
    await run(airspacePlugin)
    await vi.waitFor(() => expect(useConnected().value).toBe(true))
    useAuthUser().value = { did: 'did:plc:me', handle: 'me.test' }
    await requestSharingAccess('list1')
    expect(sessionStorage.getItem('skytick-share-pending')).toBe('list1')
  })

  it('resumes sharing the list once the permission was granted', async () => {
    const { scopes } = await import('~~/shared/atproto/collections')
    const granted = { ...createSession(), getTokenInfo: vi.fn(async () => ({ scope: scopes.join(' ') })) }
    sessionStorage.setItem('skytick-share-pending', 'list1')
    oauth.client.readCallbackParams.mockReturnValue(new URLSearchParams('state=s&code=c'))
    oauth.init.mockResolvedValue({ did: 'did:plc:me', session: granted, state: 's' })
    await run(airspacePlugin)
    await vi.waitFor(() => expect(useShareResume().value).toEqual({ rkey: 'list1', granted: true }))
    expect(sessionStorage.getItem('skytick-share-pending')).toBeNull()
  })

  it('resumes with a refusal when the permission was denied', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    hurry([0])
    remember()
    sessionStorage.setItem('skytick-share-pending', 'list1')
    oauth.client.readCallbackParams.mockReturnValueOnce(new URLSearchParams('state=s&error=access_denied'))
    oauth.init.mockRejectedValueOnce(new Error('access_denied'))
    await run(airspacePlugin)
    await vi.waitFor(() => expect(useShareResume().value).toEqual({ rkey: 'list1', granted: false }))
    await vi.waitFor(() => expect(useConnected().value).toBe(true))
  })

  it('ignores a leftover pending list when the page was not a sign in callback', async () => {
    const { scopes } = await import('~~/shared/atproto/collections')
    const granted = { ...createSession(), getTokenInfo: vi.fn(async () => ({ scope: scopes.join(' ') })) }
    sessionStorage.setItem('skytick-share-pending', 'list1')
    oauth.init.mockResolvedValue({ did: 'did:plc:me', session: granted })
    await run(airspacePlugin)
    await vi.waitFor(() => expect(useSharingAccess().value).toBe('granted'))
    expect(useShareResume().value).toBeNull()
    expect(sessionStorage.getItem('skytick-share-pending')).toBeNull()
  })

  it('gives up when the reduced scope sign in fails too', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    sessionStorage.setItem('skytick-signin-handle', 'me.test')
    oauth.init.mockRejectedValue(new Error('scope'))
    oauth.signIn.mockRejectedValueOnce(new Error('denied'))
    await run(airspacePlugin)
    await vi.waitFor(() =>
      expect(console.error).toHaveBeenCalledWith(expect.stringContaining('scope-fallback'), expect.anything()),
    )
    await vi.waitFor(() => expect(sessionStorage.getItem('skytick-signin-handle')).toBeNull())
  })

  it('keeps the remembered user signed in and retries when the network fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    hurry([30_000])
    remember()
    oauth.client.restore.mockRejectedValueOnce(new Error('network down'))
    await run(airspacePlugin)
    await vi.waitFor(() => expect(console.error).toHaveBeenCalled())
    expect(useAuthUser().value).toMatchObject({ did: 'did:plc:me' })
    expect(localStorage.getItem('skytick-identity')).not.toBeNull()
    await vi.waitFor(() => expect(useConnected().value).toBe(true))
    expect(oauth.client.restore).toHaveBeenCalledTimes(2)
  })

  it('keeps the user signed in when the token check fails for another reason', async () => {
    remember()
    const restored = createSession()
    restored.getTokenInfo.mockRejectedValueOnce(new Error('offline'))
    oauth.client.restore.mockResolvedValueOnce(restored)
    await run(airspacePlugin)
    await vi.waitFor(() => expect(restored.getTokenInfo).toHaveBeenCalled())
    await new Promise((r) => setTimeout(r, 20))
    expect(useAuthUser().value).toMatchObject({ did: 'did:plc:me' })
    expect(useConnected().value).toBe(true)
  })

  it('keeps going when the oauth client cannot be created and retries later', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    hurry([30_000])
    remember()
    createBrowserOAuth.mockRejectedValueOnce(new Error('metadata'))
    await run(airspacePlugin)
    await vi.waitFor(() =>
      expect(console.error).toHaveBeenCalledWith(expect.stringContaining('client init'), expect.anything()),
    )
    expect(useAuthUser().value).toMatchObject({ did: 'did:plc:me' })
    await vi.waitFor(() => expect(useConnected().value).toBe(true))
  })

  it('restores a remembered user without connecting while offline, and connects when back online', async () => {
    remember()
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    window.dispatchEvent(new Event('offline'))
    await run(airspacePlugin)
    expect(useAuthUser().value).toMatchObject({ did: 'did:plc:me' })
    expect(oauth.client.restore).not.toHaveBeenCalled()
    onLine.mockReturnValue(true)
    window.dispatchEvent(new Event('online'))
    await vi.waitFor(() => expect(useConnected().value).toBe(true))
  })

  it('does not reconnect when already connected or signed out', async () => {
    await run(airspacePlugin)
    await vi.waitFor(() => expect(oauth.init).toHaveBeenCalledTimes(1))
    window.dispatchEvent(new Event('offline'))
    window.dispatchEvent(new Event('online'))
    await new Promise<void>((r) => queueMicrotask(r))
    expect(oauth.init).toHaveBeenCalledTimes(1)
  })
})

describe('service worker plugin', () => {
  type Guard = (to: { fullPath: string; path: string }, from: { path: string }) => unknown

  function createContainer(registration: EventTarget, controller: unknown = {}) {
    const container = Object.assign(new EventTarget(), {
      controller,
      register: vi.fn(async () => registration),
    })
    stubNavigator({ onLine: true, serviceWorker: container })
    return container
  }

  function createRegistration(waiting: unknown = null) {
    return Object.assign(new EventTarget(), {
      waiting,
      installing: null as unknown,
      update: vi.fn(async () => undefined),
    })
  }

  function createWorker() {
    return Object.assign(new EventTarget(), { state: 'installing', postMessage: vi.fn() })
  }

  function serveBuild(id: string | null) {
    const fetch = vi.fn(async () =>
      id === null ? Promise.reject(new TypeError('offline')) : { ok: true, json: async () => ({ id }) },
    )
    vi.stubGlobal('fetch', fetch)
    return fetch
  }

  function currentBuild() {
    return useRuntimeConfig().app.buildId
  }

  function stubLocation() {
    const location = { ...window.location, assign: vi.fn(), reload: vi.fn() }
    vi.stubGlobal('location', location)
    return location
  }

  function hide() {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
  }

  async function start() {
    const app = useNuxtApp()
    let guard: Guard = () => undefined
    vi.spyOn(useRouter(), 'beforeResolve').mockImplementation(((fn: Guard) => {
      guard = fn
      return () => undefined
    }) as never)
    const scope = effectScope()
    onTestFinished(() => scope.stop())
    await scope.run(() => run(serviceWorkerPlugin))
    await app.callHook('app:mounted', app.vueApp)
    await new Promise((r) => setTimeout(r, 0))
    return (to: string, from = '/') => guard({ fullPath: to, path: to.split('?')[0]! }, { path: from })
  }

  it('registers the service worker without caching its script', async () => {
    const container = createContainer(createRegistration())
    await start()
    expect(container.register).toHaveBeenCalledWith('/sw.js', { scope: '/', updateViaCache: 'none' })
  })

  it('checks for a new version when the app returns to the foreground, goes online or on a timer', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
    const registration = createRegistration()
    createContainer(registration)
    await start()

    document.dispatchEvent(new Event('visibilitychange'))
    await vi.waitFor(() => expect(registration.update).toHaveBeenCalledTimes(1))

    window.dispatchEvent(new Event('online'))
    await new Promise((r) => setTimeout(r, 20))
    expect(registration.update).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(31 * 60 * 1000)
    await vi.waitFor(() => expect(registration.update).toHaveBeenCalledTimes(2))
  })

  it('skips the check while offline', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
    const registration = createRegistration()
    createContainer(registration)
    stubNavigator({ onLine: false })
    await start()
    await vi.advanceTimersByTimeAsync(31 * 60 * 1000)
    expect(registration.update).not.toHaveBeenCalled()
  })

  it('activates a waiting version at once when the page already runs it', async () => {
    serveBuild(currentBuild())
    const location = stubLocation()
    const waiting = createWorker()
    createContainer(createRegistration(waiting))
    const navigate = await start()

    await vi.waitFor(() => expect(waiting.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' }, []))
    expect(navigate('/settings')).toBeUndefined()
    expect(location.assign).not.toHaveBeenCalled()
    expect(location.reload).not.toHaveBeenCalled()
  })

  it('switches to a new version on the next page change, once it has taken over', async () => {
    serveBuild('newer')
    const location = stubLocation()
    const registration = createRegistration()
    const container = createContainer(registration)
    const navigate = await start()

    const worker = createWorker()
    registration.installing = worker
    registration.dispatchEvent(new Event('updatefound'))
    worker.state = 'installed'
    registration.waiting = worker
    worker.dispatchEvent(new Event('statechange'))
    await new Promise((r) => setTimeout(r, 0))
    expect(worker.postMessage).not.toHaveBeenCalled()

    expect(navigate('/?list=abc')).toBeUndefined()
    expect(navigate('/settings?tab=data')).toBe(false)
    expect(worker.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' }, [])
    expect(location.assign).not.toHaveBeenCalled()

    container.dispatchEvent(new Event('controllerchange'))
    expect(location.assign).toHaveBeenCalledExactlyOnceWith('/settings?tab=data')
  })

  it('moves on anyway when the new version never takes over', async () => {
    serveBuild('newer')
    const location = stubLocation()
    createContainer(createRegistration(createWorker()))
    const navigate = await start()
    await new Promise((r) => setTimeout(r, 0))

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    expect(navigate('/settings')).toBe(false)
    await vi.advanceTimersByTimeAsync(5000)
    expect(location.assign).toHaveBeenCalledExactlyOnceWith('/settings')
  })

  it('switches while the app is in the background unless someone is typing', async () => {
    serveBuild('newer')
    const location = stubLocation()
    const waiting = createWorker()
    const container = createContainer(createRegistration(waiting))
    await start()
    await new Promise((r) => setTimeout(r, 0))

    const input = document.createElement('input')
    document.body.append(input)
    onTestFinished(() => input.remove())
    input.focus()
    hide()
    expect(waiting.postMessage).not.toHaveBeenCalled()

    input.blur()
    hide()
    expect(waiting.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' }, [])
    container.dispatchEvent(new Event('controllerchange'))
    expect(location.reload).toHaveBeenCalledOnce()
  })

  it('does not treat the first install as an update', async () => {
    const fetch = serveBuild('newer')
    const registration = createRegistration()
    createContainer(registration, null)
    const navigate = await start()

    const worker = createWorker()
    registration.installing = worker
    registration.dispatchEvent(new Event('updatefound'))
    worker.state = 'installed'
    worker.dispatchEvent(new Event('statechange'))
    await new Promise((r) => setTimeout(r, 0))

    expect(fetch).not.toHaveBeenCalled()
    expect(navigate('/settings')).toBeUndefined()
  })

  it('follows a new version that another tab activated', async () => {
    serveBuild('newer')
    const location = stubLocation()
    const container = createContainer(createRegistration())
    const navigate = await start()

    container.dispatchEvent(new Event('controllerchange'))
    await new Promise((r) => setTimeout(r, 0))
    expect(navigate('/settings')).toBe(false)
    expect(location.assign).toHaveBeenCalledExactlyOnceWith('/settings')
  })

  it('stays put when a new worker takes over and the build cannot be checked', async () => {
    serveBuild(null)
    const container = createContainer(createRegistration())
    const navigate = await start()
    container.dispatchEvent(new Event('controllerchange'))
    await new Promise((r) => setTimeout(r, 0))
    expect(navigate('/settings')).toBeUndefined()
  })

  it('stays on the page when someone comes back before the new version takes over', async () => {
    serveBuild('newer')
    const location = stubLocation()
    const waiting = createWorker()
    const container = createContainer(createRegistration(waiting))
    await start()
    await new Promise((r) => setTimeout(r, 0))

    hide()
    expect(waiting.postMessage).toHaveBeenCalledOnce()
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    container.dispatchEvent(new Event('controllerchange'))
    expect(location.reload).not.toHaveBeenCalled()

    hide()
    expect(waiting.postMessage).toHaveBeenCalledTimes(2)
    container.dispatchEvent(new Event('controllerchange'))
    expect(location.reload).toHaveBeenCalledOnce()
  })

  it('keeps a task draft that is no longer focused', async () => {
    serveBuild('newer')
    const location = stubLocation()
    const waiting = createWorker()
    createContainer(createRegistration(waiting))
    const navigate = await start()
    await new Promise((r) => setTimeout(r, 0))

    const draft = document.createElement('input')
    draft.dataset.draft = ''
    draft.value = 'Water the plants'
    document.body.append(draft)
    onTestFinished(() => draft.remove())
    hide()
    expect(waiting.postMessage).not.toHaveBeenCalled()
    expect(location.reload).not.toHaveBeenCalled()

    draft.value = ' '
    hide()
    expect(waiting.postMessage).toHaveBeenCalledOnce()
    expect(navigate('/settings')).toBeUndefined()
  })

  it('leaves a form alone in the background and lets running work finish before a page change', async () => {
    serveBuild('newer')
    const location = stubLocation()
    const waiting = createWorker()
    createContainer(createRegistration(waiting))
    const navigate = await start()
    await new Promise((r) => setTimeout(r, 0))

    const form = document.createElement('form')
    form.dataset.draft = ''
    document.body.append(form)
    onTestFinished(() => form.remove())
    hide()
    expect(waiting.postMessage).not.toHaveBeenCalled()

    delete form.dataset.draft
    form.dataset.working = ''
    hide()
    expect(waiting.postMessage).not.toHaveBeenCalled()
    expect(navigate('/settings')).toBeUndefined()

    delete form.dataset.working
    expect(navigate('/settings')).toBe(false)
    expect(waiting.postMessage).toHaveBeenCalledOnce()
    expect(location.reload).not.toHaveBeenCalled()
  })

  it('checks the build again later when it could not be checked on takeover', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const fetch = serveBuild(null)
    const location = stubLocation()
    const registration = createRegistration()
    const container = createContainer(registration)
    const navigate = await start()

    container.dispatchEvent(new Event('controllerchange'))
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce())
    await new Promise((r) => setTimeout(r, 0))
    expect(navigate('/settings')).toBeUndefined()

    serveBuild('newer')
    vi.setSystemTime(Date.now() + 2 * 60 * 1000)
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.waitFor(() => expect(navigate('/settings')).toBe(false))
    expect(registration.update).toHaveBeenCalled()
    expect(location.assign).toHaveBeenCalledExactlyOnceWith('/settings')
  })

  it('asks the server for the latest build when there is no service worker', async () => {
    serveBuild('newer')
    const location = stubLocation()
    stubNavigator({ onLine: true, serviceWorker: undefined })
    Reflect.deleteProperty(navigator, 'serviceWorker')
    const navigate = await start()

    document.dispatchEvent(new Event('visibilitychange'))
    await vi.waitFor(() => expect(navigate('/settings')).toBe(false))
    expect(location.assign).toHaveBeenCalledExactlyOnceWith('/settings')
  })
})

describe('install prompt plugin', () => {
  it('keeps the browser prompt for later and forgets it once the app is installed', async () => {
    const scope = effectScope()
    onTestFinished(() => scope.stop())
    scope.run(() => run(installPromptPlugin))

    const event = new Event('beforeinstallprompt', { cancelable: true })
    window.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
    expect(useInstallPrompt().value).toBe(event)

    window.dispatchEvent(new Event('appinstalled'))
    expect(useInstallPrompt().value).toBeNull()
    expect(useState('skytick-install-done').value).toBe(true)
  })
})
