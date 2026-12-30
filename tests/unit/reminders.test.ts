import type { Context } from '@netlify/functions'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const blobs = vi.hoisted(() => {
  interface Condition {
    onlyIfMatch?: string
    onlyIfNew?: boolean
  }

  function createStore() {
    const data = new Map<string, unknown>()
    return {
      data,
      list: vi.fn(async ({ directories, prefix = '' }: { directories?: boolean; prefix?: string } = {}) => {
        const keys = [...data.keys()].filter((k) => k.startsWith(prefix))
        if (!directories) return { blobs: keys.map((key) => ({ key })), directories: [] }
        return {
          blobs: keys.filter((k) => !k.includes('/')).map((key) => ({ key })),
          directories: [...new Set(keys.filter((k) => k.includes('/')).map((k) => k.split('/')[0]!))],
        }
      }),
      get: vi.fn(async (key: string) => data.get(key) ?? null),
      set: vi.fn(async (key: string, value: string) => void data.set(key, value)),
      setJSON: vi.fn(async (key: string, value: unknown) => void data.set(key, value)),
      delete: vi.fn(async (key: string) => void data.delete(key)),
      getWithMetadata: vi.fn(async (key: string) =>
        data.has(key) ? { data: data.get(key), etag: String(data.get(key)) } : null,
      ),
    }
  }
  const reminders = createStore()
  const due = createStore()
  const limits = createStore()
  limits.setJSON.mockImplementation(async (key: string, value: unknown, condition?: Condition) => {
    const current = limits.data.get(key)
    const modified = condition?.onlyIfNew ? current === undefined : String(current) === condition?.onlyIfMatch
    if (modified) limits.data.set(key, value)
    return { modified } as never
  })
  const stores = { reminders, 'reminders-due': due, 'reminders-limits': limits }
  return { data: reminders.data, store: reminders, due, limits, stores }
})

const push = vi.hoisted(() => ({ setVapidDetails: vi.fn(), sendNotification: vi.fn() }))

vi.mock('@netlify/blobs', () => ({
  getStore: (input: keyof typeof blobs.stores | { name: keyof typeof blobs.stores }) =>
    blobs.stores[typeof input === 'string' ? input : input.name],
}))
vi.mock('web-push', () => ({ default: push }))

import remindersFn from '../../netlify/functions/reminders.mts'
import { isRateLimited, pruneRateLimits, RATE_LIMIT_MAX, RATE_LIMIT_WINDOW_MS } from '../../netlify/lib/rate-limit'
import sendFn, { config } from '../../netlify/functions/reminders-send.mts'
import {
  endpointHash,
  isPushEndpoint,
  parseReminderRequest,
  dueKey,
  reminderKey,
  sendDueReminders,
  vapidPublicKey,
} from '../../netlify/lib/reminders'

const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/abc'
const subscription = { endpoint: ENDPOINT, keys: { p256dh: 'p', auth: 'a' } }
const reminder = { id: '3kabc', at: '2026-06-15T18:00:00.000Z', title: ' Pay rent ', body: 'Reminder', url: '/' }
const valid = { subscription, reminders: [reminder] }
const now = new Date('2026-06-15T18:10:00Z')

describe('isPushEndpoint', () => {
  it.each([
    [ENDPOINT, true],
    ['https://updates.push.services.mozilla.com/wpush/v2/x', true],
    ['http://fcm.googleapis.com/x', false],
    ['https://evil.example.com/x', false],
    ['https://evilfcm.googleapis.com.evil.com/x', false],
    ['nope', false],
    [5, false],
  ])('%s -> %s', (endpoint, expected) => {
    expect(isPushEndpoint(endpoint)).toBe(expected)
  })
})

describe('keys', () => {
  it('hashes endpoints and prefixes reminder keys', () => {
    expect(endpointHash('a')).toMatch(/^[0-9a-f]{64}$/)
    expect(endpointHash('a')).not.toBe(endpointHash('b'))
    expect(reminderKey('a', 'x1')).toBe(`${endpointHash('a')}/x1`)
  })

  it('reads the public key', () => {
    vi.stubEnv('VAPID_PUBLIC_KEY', '')
    expect(vapidPublicKey()).toBeNull()
    vi.stubEnv('VAPID_PUBLIC_KEY', 'pub')
    expect(vapidPublicKey()).toBe('pub')
  })
})

describe('parseReminderRequest', () => {
  it('accepts a valid request and trims text', () => {
    expect(parseReminderRequest(valid)).toEqual({
      endpoint: ENDPOINT,
      keys: { p256dh: 'p', auth: 'a' },
      reminders: [{ id: '3kabc', at: reminder.at, title: 'Pay rent', body: 'Reminder', url: '/' }],
    })
  })

  it('normalises the date, defaults body and url and rejects unsafe urls', () => {
    const parsed = parseReminderRequest({
      subscription,
      reminders: [
        { id: 'a', at: '2026-06-15T20:30:00+02:00', title: 'x' },
        { id: 'b', at: reminder.at, title: 'x', url: '//evil.test' },
        { id: 'c', at: reminder.at, title: 'x', url: '/inbox' },
      ],
    })
    expect(parsed!.reminders.map((r) => [r.at, r.body, r.url])).toEqual([
      ['2026-06-15T18:30:00.000Z', '', '/'],
      [reminder.at, '', '/'],
      [reminder.at, '', '/inbox'],
    ])
  })

  it('caps the title length', () => {
    expect(
      parseReminderRequest({ subscription, reminders: [{ ...reminder, title: 'x'.repeat(500) }] })!.reminders[0]!.title,
    ).toHaveLength(200)
  })

  it('accepts an empty list and up to 100 reminders', () => {
    expect(parseReminderRequest({ subscription, reminders: [] })!.reminders).toEqual([])
    const many = Array.from({ length: 100 }, (_, i) => ({ ...reminder, id: `t${i}` }))
    expect(parseReminderRequest({ subscription, reminders: many })).not.toBeNull()
    expect(parseReminderRequest({ subscription, reminders: [...many, reminder] })).toBeNull()
  })

  it.each([
    ['null', null],
    ['bad endpoint', { ...valid, subscription: { ...subscription, endpoint: 'https://evil.test/x' } }],
    ['missing keys', { ...valid, subscription: { endpoint: ENDPOINT, keys: {} } }],
    ['reminders not a list', { ...valid, reminders: 'x' }],
    ['bad id', { ...valid, reminders: [{ ...reminder, id: 'A/../b' }] }],
    ['numeric id', { ...valid, reminders: [{ ...reminder, id: 5 }] }],
    ['unparsable date', { ...valid, reminders: [{ ...reminder, at: 'soon' }] }],
    ['non-date type', { ...valid, reminders: [{ ...reminder, at: 5 }] }],
    ['odd minute', { ...valid, reminders: [{ ...reminder, at: '2026-06-15T18:07:00Z' }] }],
    ['seconds', { ...valid, reminders: [{ ...reminder, at: '2026-06-15T18:00:30Z' }] }],
    ['milliseconds', { ...valid, reminders: [{ ...reminder, at: '2026-06-15T18:00:00.500Z' }] }],
    ['blank title', { ...valid, reminders: [{ ...reminder, title: '  ' }] }],
    ['null reminder', { ...valid, reminders: [null] }],
  ])('rejects %s', (_, input) => {
    expect(parseReminderRequest(input)).toBeNull()
  })
})

describe('reminders function', () => {
  beforeEach(() => {
    blobs.data.clear()
    blobs.due.data.clear()
    blobs.limits.data.clear()
    vi.stubEnv('VAPID_PUBLIC_KEY', 'pub')
  })

  const context = { ip: '203.0.113.7' } as Context

  const call = (method: string, body?: unknown) =>
    remindersFn(
      new Request('https://x.test/api', { method, body: body === undefined ? undefined : JSON.stringify(body) }),
      context,
    )

  it('is unavailable without keys', async () => {
    vi.stubEnv('VAPID_PUBLIC_KEY', '')
    expect((await call('GET')).status).toBe(503)
  })

  it('serves the public key', async () => {
    expect(await (await call('GET')).json()).toEqual({ publicKey: 'pub' })
  })

  it('replaces future reminders of an endpoint, keeps due ones and leaves others alone', async () => {
    blobs.data.set(reminderKey('https://other.example', 'zz'), { keep: true })
    expect((await call('PUT', valid)).status).toBe(204)
    expect(blobs.data.get(reminderKey(ENDPOINT, '3kabc'))).toEqual({
      endpoint: ENDPOINT,
      keys: subscription.keys,
      at: reminder.at,
      title: 'Pay rent',
      body: 'Reminder',
      url: '/',
    })
    blobs.data.set(reminderKey(ENDPOINT, 'old'), { at: '2999-01-01T00:00:00.000Z' })
    await call('PUT', { subscription, reminders: [{ ...reminder, id: 'new' }] })
    expect([...blobs.data.keys()].sort()).toEqual(
      [reminderKey(ENDPOINT, 'new'), reminderKey(ENDPOINT, '3kabc'), reminderKey('https://other.example', 'zz')].sort(),
    )
  })

  it('indexes each reminder by the time it is due', async () => {
    await call('PUT', valid)
    expect([...blobs.due.data.keys()]).toEqual([dueKey(reminder.at, reminderKey(ENDPOINT, '3kabc'))])
  })

  it('rejects invalid bodies', async () => {
    expect((await call('PUT', { nope: 1 })).status).toBe(400)
    expect(
      (await remindersFn(new Request('https://x.test', { method: 'PUT', body: 'not json' }), context)).status,
    ).toBe(400)
  })

  it('deletes all reminders of an endpoint', async () => {
    await call('PUT', valid)
    blobs.data.set(reminderKey('https://other.example', 'zz'), {})
    expect((await call('DELETE', { endpoint: ENDPOINT })).status).toBe(204)
    expect([...blobs.data.keys()]).toEqual([reminderKey('https://other.example', 'zz')])
    expect((await call('DELETE', {})).status).toBe(400)
  })

  it('limits how often one address can store reminders', async () => {
    for (let i = 0; i < RATE_LIMIT_MAX; i++) expect((await call('PUT', valid)).status).toBe(204)
    expect((await call('PUT', valid)).status).toBe(429)
    expect((await call('DELETE', { endpoint: ENDPOINT })).status).toBe(204)
    const other = { ip: '203.0.113.8' } as Context
    const request = new Request('https://x.test/api', { method: 'PUT', body: JSON.stringify(valid) })
    expect((await remindersFn(request, other)).status).toBe(204)
  })

  it('rejects other methods', async () => {
    expect((await call('POST', {})).status).toBe(405)
  })
})

describe('sendDueReminders', () => {
  const put = (id: string, at: string, endpoint = ENDPOINT) => {
    blobs.due.data.set(dueKey(at, reminderKey(endpoint, id)), '')
    blobs.data.set(reminderKey(endpoint, id), {
      endpoint,
      keys: subscription.keys,
      at,
      title: `Task ${id}`,
      body: id === 'nobody' ? '' : 'Reminder',
      url: '/',
    })
  }

  beforeEach(() => {
    blobs.data.clear()
    blobs.due.data.clear()
    blobs.due.data.set('indexed', '1')
    blobs.store.get.mockClear()
    push.sendNotification.mockReset()
    push.setVapidDetails.mockReset()
    vi.stubEnv('VAPID_PUBLIC_KEY', 'pub')
    vi.stubEnv('VAPID_PRIVATE_KEY', 'priv')
    vi.stubEnv('VAPID_SUBJECT', 'mailto:a@b.c')
  })

  it('refuses to run without vapid keys', async () => {
    vi.stubEnv('VAPID_PRIVATE_KEY', '')
    await expect(sendDueReminders(now)).rejects.toThrow('VAPID keys are not configured')
  })

  it('sends due reminders, deletes them and keeps future ones', async () => {
    put('due', '2026-06-15T18:00:00.000Z')
    put('nobody', '2026-06-15T18:10:00.000Z')
    put('later', '2026-06-15T19:00:00.000Z')
    expect(await sendDueReminders(now)).toEqual({ sent: 2, expired: 0, gone: 0 })
    expect(push.setVapidDetails).toHaveBeenCalledWith('mailto:a@b.c', 'pub', 'priv')
    expect(push.sendNotification).toHaveBeenCalledWith(
      { endpoint: ENDPOINT, keys: subscription.keys },
      JSON.stringify({ title: 'Task due', body: 'Reminder', url: '/', tag: reminderKey(ENDPOINT, 'due') }),
      { TTL: 3600 },
    )
    expect(JSON.parse(push.sendNotification.mock.calls[1]![1])).not.toHaveProperty('body')
    expect([...blobs.data.keys()]).toEqual([reminderKey(ENDPOINT, 'later')])
  })

  it('deletes reminders older than a day without sending', async () => {
    put('old', '2026-06-14T17:00:00.000Z')
    expect(await sendDueReminders(now)).toEqual({ sent: 0, expired: 1, gone: 0 })
    expect(push.sendNotification).not.toHaveBeenCalled()
    expect(blobs.data.size).toBe(0)
  })

  it('removes every reminder of a subscription that is gone', async () => {
    put('a', '2026-06-15T18:00:00.000Z')
    put('b', '2026-06-15T18:00:00.000Z')
    put('c', '2026-06-15T20:00:00.000Z')
    put('ok', '2026-06-15T20:00:00.000Z', 'https://push.services.mozilla.com/ok')
    push.sendNotification.mockRejectedValueOnce({ statusCode: 410 })
    const result = await sendDueReminders(now)
    expect(result.gone).toBeGreaterThanOrEqual(1)
    expect([...blobs.data.keys()]).toEqual([reminderKey('https://push.services.mozilla.com/ok', 'ok')])
  })

  it('keeps reminders when sending fails for another reason and skips missing blobs', async () => {
    put('a', '2026-06-15T18:00:00.000Z')
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    push.sendNotification.mockRejectedValueOnce({ statusCode: 500 })
    expect(await sendDueReminders(now)).toEqual({ sent: 0, expired: 0, gone: 0 })
    expect(blobs.data.size).toBe(1)
    blobs.store.get.mockResolvedValueOnce(null)
    expect(await sendDueReminders(now)).toEqual({ sent: 0, expired: 0, gone: 0 })
  })

  it('reads only the reminders that are due', async () => {
    put('due', '2026-06-15T18:00:00.000Z')
    put('later', '2026-06-15T19:00:00.000Z')
    await sendDueReminders(now)
    expect(blobs.store.get.mock.calls.map(([key]) => key)).toEqual([reminderKey(ENDPOINT, 'due')])
    expect([...blobs.due.data.keys()]).toEqual([
      'indexed',
      dueKey('2026-06-15T19:00:00.000Z', reminderKey(ENDPOINT, 'later')),
    ])
  })

  it('indexes reminders that are stored without a due time', async () => {
    put('due', '2026-06-15T18:00:00.000Z')
    put('later', '2026-06-15T19:00:00.000Z')
    put('done', '2026-06-15T19:00:00.000Z')
    blobs.due.data.clear()
    blobs.due.data.set(dueKey('2026-06-15T19:00:00.000Z', reminderKey(ENDPOINT, 'done')), '')
    expect(await sendDueReminders(now)).toEqual({ sent: 1, expired: 0, gone: 0 })
    expect([...blobs.data.keys()]).toEqual([reminderKey(ENDPOINT, 'later'), reminderKey(ENDPOINT, 'done')])
    expect([...blobs.due.data.keys()].sort()).toEqual(
      [
        dueKey('2026-06-15T19:00:00.000Z', reminderKey(ENDPOINT, 'done')),
        dueKey('2026-06-15T19:00:00.000Z', reminderKey(ENDPOINT, 'later')),
        'indexed',
      ].sort(),
    )
  })

  it('sends a rescheduled reminder only at its latest time', async () => {
    put('a', '2026-06-15T18:00:00.000Z')
    put('a', '2026-06-15T19:00:00.000Z')
    expect(await sendDueReminders(now)).toEqual({ sent: 0, expired: 0, gone: 0 })
    expect(push.sendNotification).not.toHaveBeenCalled()
    expect(blobs.due.data.size).toBe(2)
  })
})

describe('isRateLimited', () => {
  beforeEach(() => blobs.limits.data.clear())

  it('starts over in the next window and does not store the address', async () => {
    const later = new Date(now.getTime() + RATE_LIMIT_WINDOW_MS)
    for (let i = 0; i < RATE_LIMIT_MAX; i++) await isRateLimited('203.0.113.7', now)
    expect(await isRateLimited('203.0.113.7', now)).toBe(true)
    expect(await isRateLimited('203.0.113.7', later)).toBe(false)
    expect([...blobs.limits.data.keys()].join()).not.toContain('203.0.113.7')
    await pruneRateLimits(later)
    expect([...blobs.limits.data.values()]).toEqual([1])
  })

  it('counts again when another instance wrote first', async () => {
    blobs.limits.setJSON.mockResolvedValueOnce({ modified: false } as never)
    expect(await isRateLimited('203.0.113.7', now)).toBe(false)
    expect([...blobs.limits.data.values()]).toEqual([1])
  })

  it('limits an address that keeps losing the write', async () => {
    for (let i = 0; i < 5; i++) blobs.limits.setJSON.mockResolvedValueOnce({ modified: false } as never)
    expect(await isRateLimited('203.0.113.7', now)).toBe(true)
  })
})

describe('reminders-send', () => {
  it('runs every 15 minutes and logs the outcome', async () => {
    expect(config.schedule).toBe('*/15 * * * *')
    blobs.data.clear()
    blobs.due.data.clear()
    vi.stubEnv('VAPID_PUBLIC_KEY', 'pub')
    vi.stubEnv('VAPID_PRIVATE_KEY', 'priv')
    vi.stubEnv('VAPID_SUBJECT', 'mailto:a@b.c')
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    await sendFn()
    expect(log).toHaveBeenCalledWith('[skytick] reminders sent: 0, expired: 0, removed for dead subscriptions: 0')
  })
})
