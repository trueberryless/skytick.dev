import { afterEach, describe, expect, it, vi } from 'vitest'
import { signOut } from '~/composables/useAirspace'
import remindersPlugin from '~/plugins/reminders.client'
import { clearLocalData } from '~/utils/db'
import type { TodoRow } from '~/composables/useTodos'
import { missedReminders, nextRun, readShown, REMINDED_KEY, reminderBody, upcomingReminders } from '~/utils/reminders'
import { stubNavigator } from '../support/navigator'
import { inSetup } from '../support/nuxt'
import '../support/reset'

const NOW = Date.parse('2026-06-15T12:30:00Z')
const iso = (hours: number) => new Date(NOW + hours * 3600_000).toISOString()

function todo(rkey: string, remindAt: string | undefined, extra: Partial<TodoRow['value']> = {}): TodoRow {
  return {
    rkey,
    value: { list: 'l', text: `Task ${rkey}`, done: false, createdAt: iso(-100), remindAt, ...extra },
    synced: false,
  }
}

function pushSupport(existing: object | null = null, permission: NotificationPermission = 'granted') {
  const subscription = {
    endpoint: 'https://fcm.googleapis.com/x',
    toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/x', keys: { p256dh: 'p', auth: 'a' } }),
    unsubscribe: vi.fn(async () => true),
  }
  const pushManager = {
    getSubscription: vi.fn(async () => existing),
    subscribe: vi.fn(async () => subscription),
  }
  const registration = { pushManager, showNotification: vi.fn(async () => undefined) }
  stubNavigator({ serviceWorker: { getRegistration: async () => registration } })
  vi.stubGlobal('PushManager', function PushManager() {})
  vi.stubGlobal('Notification', Object.assign(vi.fn(), { permission, requestPermission: vi.fn(async () => 'granted') }))
  return { pushManager, subscription, registration }
}

function api(onPut: (init: RequestInit) => Response = () => new Response(null, { status: 204 })) {
  return vi.fn(async (_url: string, init?: RequestInit) =>
    init?.method === 'PUT' ? onPut(init) : Response.json({ publicKey: 'AQAB' }),
  )
}

afterEach(() => vi.useRealTimers())

describe('reminder helpers', () => {
  it('lists open future reminders and not yet uploaded past ones, soonest first, capped', () => {
    const rows = [
      todo('b', iso(3)),
      todo('a', iso(1)),
      todo('past', iso(-1)),
      todo('done', iso(2), { done: true }),
      todo('none', undefined),
    ]
    expect(upcomingReminders(rows, NOW, [`past@${iso(-1)}`]).map((r) => r.rkey)).toEqual(['a', 'b'])
    const many = Array.from({ length: 120 }, (_, i) => todo(`t${i}`, iso(1 + i)))
    expect(upcomingReminders(many, NOW)).toHaveLength(100)
  })

  it('moves a not yet uploaded past reminder to the next 15-minute run', () => {
    const [reminder] = upcomingReminders([todo('late', iso(-1))], NOW)
    expect(Date.parse(reminder!.at)).toBe(nextRun(NOW))
    expect(Date.parse(reminder!.at) % (15 * 60 * 1000)).toBe(0)
  })

  it('truncates notes for the notification body', () => {
    expect(reminderBody(undefined)).toBeUndefined()
    expect(reminderBody('  a   b ')).toBe('a b')
    expect(reminderBody('x'.repeat(300))).toHaveLength(140)
  })

  it('finds reminders missed in the last hour that were not shown', () => {
    const rows = [todo('a', iso(-0.5)), todo('old', iso(-2)), todo('shown', iso(-0.25)), todo('future', iso(1))]
    expect(missedReminders(rows, NOW, [`shown@${iso(-0.25)}`]).map((r) => r.rkey)).toEqual(['a'])
  })

  it('reads the shown list defensively', () => {
    expect(readShown()).toEqual([])
    localStorage.setItem(REMINDED_KEY, 'nope')
    expect(readShown()).toEqual([])
    localStorage.setItem(REMINDED_KEY, '{}')
    expect(readShown()).toEqual([])
    localStorage.setItem(REMINDED_KEY, JSON.stringify(['a', 1]))
    expect(readShown()).toEqual(['a'])
  })
})

describe('useReminders', () => {
  it('reports no support without the Notification API', async () => {
    vi.stubGlobal('Notification', undefined)
    Reflect.deleteProperty(window, 'Notification')
    const r = await inSetup(() => useReminders())
    expect(r.supported.value).toBe(false)
    expect(r.permission.value).toBe('unsupported')
    expect(await r.requestPermission()).toBe('unsupported')
    expect(await r.sync()).toBe(false)
  })

  it('asks for permission only when a reminder is upcoming', async () => {
    pushSupport(null, 'default')
    const fetch = api()
    vi.stubGlobal('fetch', fetch)
    const r = await inSetup(() => useReminders())
    const { todos } = await inSetup(() => useTodos())
    expect(r.supported.value).toBe(true)
    expect(r.needsPermission.value).toBe(false)
    todos.value = [todo('a', new Date(Date.now() + 3600_000).toISOString())]
    expect(r.needsPermission.value).toBe(true)
    expect(await r.sync()).toBe(false)
    expect(await r.requestPermission()).toBe('granted')
    expect(r.permission.value).toBe('granted')
    expect(r.needsPermission.value).toBe(false)
    expect(fetch).toHaveBeenCalledWith('/.netlify/functions/reminders', expect.objectContaining({ method: 'PUT' }))
  })

  it('subscribes and uploads the open future reminders', async () => {
    const { pushManager } = pushSupport()
    const fetch = api()
    vi.stubGlobal('fetch', fetch)
    const r = await inSetup(() => useReminders())
    const { todos } = await inSetup(() => useTodos())
    const at = new Date(Date.now() + 3600_000).toISOString()
    todos.value = [todo('a', at), todo('done', at, { done: true })]
    expect(await r.sync()).toBe(true)
    expect(pushManager.subscribe).toHaveBeenCalledWith({
      userVisibleOnly: true,
      applicationServerKey: expect.any(Uint8Array),
    })
    const body = JSON.parse(String(fetch.mock.calls[1]![1]!.body))
    expect(body.subscription.endpoint).toBe('https://fcm.googleapis.com/x')
    expect(body.reminders).toEqual([{ id: 'a', at, title: 'Task a', url: '/' }])
  })

  it('reuses an existing subscription without fetching the key', async () => {
    const existing = { endpoint: 'e', toJSON: () => ({ endpoint: 'e' }) }
    const { pushManager } = pushSupport(existing)
    const fetch = api()
    vi.stubGlobal('fetch', fetch)
    const r = await inSetup(() => useReminders())
    const { todos } = await inSetup(() => useTodos())
    todos.value = [todo('a', new Date(Date.now() + 3600_000).toISOString())]
    expect(await r.sync()).toBe(true)
    expect(pushManager.subscribe).not.toHaveBeenCalled()
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('removes the subscription when no reminders are left', async () => {
    const existing = { endpoint: 'https://fcm.googleapis.com/x', unsubscribe: vi.fn(async () => true) }
    pushSupport(existing)
    const fetch = vi.fn(async () => new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetch)
    const r = await inSetup(() => useReminders())
    expect(await r.sync()).toBe(true)
    expect(fetch).toHaveBeenCalledWith('/.netlify/functions/reminders', expect.objectContaining({ method: 'DELETE' }))
    expect(existing.unsubscribe).toHaveBeenCalled()
  })

  it('does nothing without a subscription or reminders', async () => {
    pushSupport()
    const fetch = api()
    vi.stubGlobal('fetch', fetch)
    const r = await inSetup(() => useReminders())
    expect(await r.sync()).toBe(true)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('fails without a service worker, when the server is unconfigured or on errors', async () => {
    vi.stubGlobal('Notification', Object.assign(vi.fn(), { permission: 'granted' }))
    stubNavigator({ serviceWorker: undefined })
    const r = await inSetup(() => useReminders())
    expect(await r.sync()).toBe(false)

    pushSupport()
    const { todos } = await inSetup(() => useTodos())
    todos.value = [todo('a', new Date(Date.now() + 3600_000).toISOString())]
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('', { status: 503 })),
    )
    const r2 = await inSetup(() => useReminders())
    expect(await r2.sync()).toBe(false)

    vi.stubGlobal(
      'fetch',
      api(() => new Response(null, { status: 500 })),
    )
    expect(await r2.sync()).toBe(false)

    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.reject(new Error('offline'))),
    )
    expect(await r2.sync()).toBe(false)
    expect(console.error).toHaveBeenCalled()
  })

  it('shows missed reminders once as a fallback when push is unavailable', async () => {
    const { registration } = pushSupport()
    const r = await inSetup(() => useReminders())
    const { todos } = await inSetup(() => useTodos())
    todos.value = [
      todo('a', new Date(Date.now() - 600_000).toISOString()),
      todo('old', new Date(Date.now() - 7200_000).toISOString()),
    ]
    expect(await r.showMissed()).toBe(1)
    expect(registration.showNotification).toHaveBeenCalledWith('Task a', expect.objectContaining({ tag: 'skytick-a' }))
    expect(await r.showMissed()).toBe(0)
    expect(readShown()).toHaveLength(1)
    todos.value = []
    await r.showMissed()
    expect(readShown()).toEqual([])
  })

  it('falls back to the Notification constructor without a service worker', async () => {
    vi.stubGlobal(
      'Notification',
      Object.assign(
        vi.fn(function () {
          return { addEventListener: vi.fn() }
        }),
        { permission: 'granted' },
      ),
    )
    stubNavigator({ serviceWorker: undefined })
    const r = await inSetup(() => useReminders())
    const { todos } = await inSetup(() => useTodos())
    todos.value = [todo('a', new Date(Date.now() - 600_000).toISOString())]
    expect(await r.showMissed()).toBe(1)
    expect(Notification).toHaveBeenCalledWith('Task a', expect.anything())
  })

  it('stays quiet while push is active or permission is missing', async () => {
    pushSupport()
    vi.stubGlobal('fetch', api())
    const r = await inSetup(() => useReminders())
    const { todos } = await inSetup(() => useTodos())
    todos.value = [todo('a', new Date(Date.now() + 3600_000).toISOString())]
    expect(await r.sync()).toBe(true)
    todos.value = [todo('b', new Date(Date.now() - 600_000).toISOString())]
    expect(await r.showMissed()).toBe(0)
    pushSupport(null, 'denied')
    const denied = await inSetup(() => useReminders())
    expect(await denied.showMissed()).toBe(0)
  })
})

describe('reminders plugin', () => {
  it('syncs shortly after todos change and checks for missed reminders every minute', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
    const { registration } = pushSupport()
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('', { status: 503 })),
    )
    const { todos, ready } = await inSetup(() => useTodos())
    ready.value = true
    const app = useNuxtApp()
    const definition = remindersPlugin as unknown as ((a: unknown) => unknown) | { setup: (a: unknown) => unknown }
    await app.runWithContext(() => (typeof definition === 'function' ? definition(app) : definition.setup(app)))
    const later = todo('later', new Date(Date.now() + 3600_000).toISOString())
    todos.value = [later, todo('a', new Date(Date.now() - 60_000).toISOString())]
    await vi.advanceTimersByTimeAsync(1100)
    expect(registration.showNotification).toHaveBeenCalledTimes(1)
    todos.value = [later, todo('b', new Date(Date.now() - 30_000).toISOString())]
    await vi.advanceTimersByTimeAsync(61_000)
    expect(registration.showNotification).toHaveBeenCalledTimes(2)
    window.dispatchEvent(new Event('online'))
    await vi.advanceTimersByTimeAsync(1100)
  })
})

describe('clearing reminders', () => {
  it('unsubscribes and tells the server when signing out and clearing data', async () => {
    const existing = { endpoint: 'https://fcm.googleapis.com/x', unsubscribe: vi.fn(async () => true) }
    pushSupport(existing)
    const fetch = vi.fn(async () => new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetch)
    vi.stubGlobal('location', { href: '' })
    await clearLocalData()
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(existing.unsubscribe).toHaveBeenCalledTimes(1)
  })

  it('survives failures', async () => {
    const existing = { endpoint: 'e', unsubscribe: vi.fn(async () => Promise.reject(new Error('x'))) }
    pushSupport(existing)
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.reject(new Error('offline'))),
    )
    await expect(clearLocalData()).resolves.toBeUndefined()
    stubNavigator({ serviceWorker: { getRegistration: async () => Promise.reject(new Error('x')) } })
    await expect(clearLocalData()).resolves.toBeUndefined()
  })

  it('is part of signOut', async () => {
    const existing = { endpoint: 'https://fcm.googleapis.com/x', unsubscribe: vi.fn(async () => true) }
    pushSupport(existing)
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 204 })),
    )
    await inSetup(async () => {
      try {
        await signOut()
      } catch {}
    })
    expect(existing.unsubscribe).toHaveBeenCalled()
  })
})
