import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  _markAuthReady,
  useAirspace,
  useAuthUser,
  useConnected,
  useHydrated,
  rememberedIdentity,
} from '~/composables/useAirspace'
import airspacePlugin from '~/plugins/airspace.client'
import hydratedPlugin from '~/plugins/hydrated.client'
import offlinePlugin from '~/plugins/offline.client'
import todosPlugin from '~/plugins/todos.client'
import { dayKey } from '~/utils/day'
import { getDb } from '~/utils/db'
import { createBrowserOAuth, oauth } from '../support/oauth'
import { signIn } from '../support/session'
import '../support/reset'

vi.mock('airspace', async (importOriginal) => {
  const support = await import('../support/airspace')
  return { ...(await importOriginal<typeof import('airspace')>()), createAirspace: () => support.createFakeAirspace() }
})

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
    expect(useSync().target.value).toBeNull()
  })

  it('loads the target, uploads queued changes and pulls remote ones', async () => {
    const airspace = signIn()
    useConnected().value = true
    const sync = useSync()
    await sync.setTarget('public')
    airspace.todo.rows.set('remote1', {
      text: 'from elsewhere',
      done: false,
      list: 'l',
      createdAt: '2026-01-01T00:00:00.000Z',
    })
    await run(offlinePlugin)
    await vi.waitFor(async () => expect(await getDb().todos.get('remote1')).toBeTruthy())
    expect(sync.target.value).toBe('public')
  })

  it('syncs again when the connection comes back and when the tab returns after a while', async () => {
    const airspace = signIn()
    const sync = useSync()
    await sync.setTarget('public')
    await run(offlinePlugin)
    await vi.waitFor(() => expect(sync.target.value).toBe('public'))
    airspace.todo.list.mockClear()
    useConnected().value = true
    await vi.waitFor(() => expect(airspace.todo.list).toHaveBeenCalled())

    airspace.todo.list.mockClear()
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 10 * 60 * 1000)
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.waitFor(() => expect(airspace.todo.list).toHaveBeenCalled())
  })

  it('does not sync a tab that was visible a moment ago', async () => {
    const airspace = signIn()
    useConnected().value = true
    const sync = useSync()
    await sync.setTarget('public')
    await run(offlinePlugin)
    await vi.waitFor(() => expect(airspace.todo.list).toHaveBeenCalled())
    airspace.todo.list.mockClear()
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    document.dispatchEvent(new Event('visibilitychange'))
    expect(airspace.todo.list).not.toHaveBeenCalled()
  })
})

describe('airspace plugin', () => {
  const session = { did: 'did:plc:me' }

  it('signs in with a restored session and follows the saved redirect', async () => {
    oauth.init.mockResolvedValue({ did: 'did:plc:me', session, state: 'x' })
    sessionStorage.setItem('skytick-signin-redirect', '/settings')
    sessionStorage.setItem('skytick-signin-handle', 'me.test')
    sessionStorage.setItem('skytick-signin-retried', '1')
    history.replaceState(null, '', '/#state=abc')
    const replace = vi.spyOn(useRouter(), 'replace').mockResolvedValue(undefined)
    await run(airspacePlugin)
    await vi.waitFor(() => expect(useConnected().value).toBe(true))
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
    oauth.init.mockResolvedValue({ did: 'did:plc:me', session })
    const replace = vi.spyOn(useRouter(), 'replace').mockResolvedValue(undefined)
    await run(airspacePlugin)
    await vi.waitFor(() => expect(useConnected().value).toBe(true))
    expect(useAuthUser().value).toEqual({ did: 'did:plc:me', handle: 'me.test' })
    expect(replace).not.toHaveBeenCalled()
  })

  it('clears local data when a different account signs in', async () => {
    localStorage.setItem('skytick-last-did', 'did:plc:other')
    localStorage.setItem('skytick-accent', '#fff')
    localStorage.setItem('skytick-active-list', 'x')
    await getDb().todos.put({ rkey: 't', value: {} as never, synced: true })
    oauth.init.mockResolvedValue({ did: 'did:plc:me', session })
    await run(airspacePlugin)
    await vi.waitFor(() => expect(localStorage.getItem('skytick-last-did')).toBe('did:plc:me'))
    expect(localStorage.getItem('skytick-accent')).toBeNull()
    expect(localStorage.getItem('skytick-active-list')).toBeNull()
    expect(await getDb().todos.count()).toBe(0)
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

  it('forgets the identity when there is no session', async () => {
    localStorage.setItem('skytick-identity', JSON.stringify({ did: 'did:plc:me', handle: null }))
    await run(airspacePlugin)
    await vi.waitFor(() => expect(oauth.init).toHaveBeenCalled())
    await vi.waitFor(() => expect(localStorage.getItem('skytick-identity')).toBeNull())
    expect(useAuthUser().value).toBeNull()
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

  it('does not retry twice and restores the remembered user when init fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    hurry([30_000])
    localStorage.setItem('skytick-identity', JSON.stringify({ did: 'did:plc:me', handle: 'me.test' }))
    sessionStorage.setItem('skytick-signin-handle', 'me.test')
    sessionStorage.setItem('skytick-signin-retried', '1')
    oauth.init.mockRejectedValue(new Error('scope again'))
    await run(airspacePlugin)
    await vi.waitFor(() => expect(useAuthUser().value).toMatchObject({ did: 'did:plc:me' }))
    expect(oauth.signIn).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(oauth.init.mock.calls.length).toBeGreaterThan(1))
  })

  it('keeps going when the oauth client cannot be created and retries later', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    hurry([30_000])
    localStorage.setItem('skytick-identity', JSON.stringify({ did: 'did:plc:me', handle: 'me.test' }))
    createBrowserOAuth.mockRejectedValueOnce(new Error('metadata'))
    await run(airspacePlugin)
    await vi.waitFor(() =>
      expect(console.error).toHaveBeenCalledWith(expect.stringContaining('client init'), expect.anything()),
    )
    await vi.waitFor(() => expect(useAuthUser().value).toMatchObject({ did: 'did:plc:me' }))
    await vi.waitFor(() => expect(oauth.init).toHaveBeenCalled())
  })

  it('restores a remembered user when the connection is slow', async () => {
    hurry([6000])
    localStorage.setItem('skytick-identity', JSON.stringify({ did: 'did:plc:me', handle: 'me.test' }))
    oauth.init.mockReturnValue(new Promise(() => undefined))
    await run(airspacePlugin)
    await vi.waitFor(() => expect(useAuthUser().value).toMatchObject({ did: 'did:plc:me' }))
  })

  it('restores a remembered user without connecting while offline, and connects when back online', async () => {
    localStorage.setItem('skytick-identity', JSON.stringify({ did: 'did:plc:me', handle: 'me.test' }))
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    window.dispatchEvent(new Event('offline'))
    await run(airspacePlugin)
    await vi.waitFor(() => expect(useAuthUser().value).toMatchObject({ did: 'did:plc:me' }))
    expect(oauth.init).not.toHaveBeenCalled()
    onLine.mockReturnValue(true)
    oauth.init.mockResolvedValue({ did: 'did:plc:me', session })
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
