import { createHash } from 'node:crypto'
import { getStore } from '@netlify/blobs'
import webpush from 'web-push'

interface Reminder {
  id: string
  at: string
  title: string
  body: string
  url: string
}

interface StoredReminder {
  endpoint: string
  keys: { p256dh: string; auth: string }
  at: string
  title: string
  body: string
  url: string
}

export interface ReminderRequest {
  endpoint: string
  keys: { p256dh: string; auth: string }
  reminders: Reminder[]
}

const PUSH_HOSTS = ['fcm.googleapis.com', 'push.services.mozilla.com', 'push.apple.com', 'notify.windows.com']
const MAX_REMINDERS = 100
const MAX_TEXT = 200
const MINUTES = new Set([0, 15, 30, 45])
const MAX_AGE_MS = 24 * 60 * 60 * 1000
const ID_PATTERN = /^[a-z0-9]{1,64}$/

const store = () => getStore('reminders')

export function endpointHash(endpoint: string): string {
  return createHash('sha256').update(endpoint).digest('hex')
}

export function reminderKey(endpoint: string, id: string): string {
  return `${endpointHash(endpoint)}/${id}`
}

export function vapidPublicKey(): string | null {
  return process.env.VAPID_PUBLIC_KEY || null
}

function configureVapid(): boolean {
  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = process.env
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY || !VAPID_SUBJECT) return false
  webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY)
  return true
}

export function isPushEndpoint(endpoint: unknown): endpoint is string {
  if (typeof endpoint !== 'string') return false
  try {
    const url = new URL(endpoint)
    return url.protocol === 'https:' && PUSH_HOSTS.some((h) => url.hostname === h || url.hostname.endsWith(`.${h}`))
  } catch {
    return false
  }
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, MAX_TEXT) : null
}

function parseAt(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  if (!MINUTES.has(date.getUTCMinutes()) || date.getUTCSeconds() !== 0 || date.getUTCMilliseconds() !== 0) {
    return null
  }
  return date.toISOString()
}

function parseReminder(input: unknown): Reminder | null {
  const r = input as Record<string, unknown> | null
  const id = r?.id
  const at = parseAt(r?.at)
  const title = text(r?.title)
  if (typeof id !== 'string' || !ID_PATTERN.test(id) || !at || !title) return null
  const url = typeof r?.url === 'string' && /^\/(?![/\\])/.test(r.url) ? r.url : '/'
  return { id, at, title, body: text(r?.body) ?? '', url }
}

export function parseReminderRequest(input: unknown): ReminderRequest | null {
  const body = input as Record<string, any> | null
  const endpoint = body?.subscription?.endpoint
  const keys = body?.subscription?.keys
  if (!isPushEndpoint(endpoint)) return null
  if (typeof keys?.p256dh !== 'string' || typeof keys?.auth !== 'string') return null
  if (!Array.isArray(body?.reminders) || body.reminders.length > MAX_REMINDERS) return null
  const reminders: Reminder[] = []
  for (const raw of body.reminders) {
    const reminder = parseReminder(raw)
    if (!reminder) return null
    reminders.push(reminder)
  }
  return { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth }, reminders }
}

async function keysOf(endpoint: string): Promise<string[]> {
  const { blobs } = await store().list({ prefix: `${endpointHash(endpoint)}/` })
  return blobs.map((b) => b.key)
}

export async function replaceReminders(
  { endpoint, keys, reminders }: ReminderRequest,
  now: Date = new Date(),
): Promise<void> {
  const blobs = store()
  const next = new Map(reminders.map((r) => [reminderKey(endpoint, r.id), r]))
  for (const key of await keysOf(endpoint)) {
    if (next.has(key)) continue
    const stored = (await blobs.get(key, { type: 'json' })) as StoredReminder | null
    if (stored && Date.parse(stored.at) <= now.getTime()) continue
    await blobs.delete(key)
  }
  for (const [key, r] of next) {
    const value: StoredReminder = { endpoint, keys, at: r.at, title: r.title, body: r.body, url: r.url }
    await blobs.setJSON(key, value)
  }
}

export async function deleteReminders(endpoint: string): Promise<void> {
  const blobs = store()
  for (const key of await keysOf(endpoint)) await blobs.delete(key)
}

export interface SendResult {
  sent: number
  expired: number
  gone: number
}

export async function sendDueReminders(now: Date = new Date()): Promise<SendResult> {
  if (!configureVapid()) throw new Error('VAPID keys are not configured')
  const blobs = store()
  const { blobs: listed } = await blobs.list()
  const result: SendResult = { sent: 0, expired: 0, gone: 0 }
  const dead = new Set<string>()

  for (const { key } of listed) {
    const stored = (await blobs.get(key, { type: 'json' })) as StoredReminder | null
    if (!stored) continue
    if (dead.has(stored.endpoint)) {
      await blobs.delete(key)
      result.gone++
      continue
    }
    const at = Date.parse(stored.at)
    if (!(at <= now.getTime())) continue
    if (now.getTime() - at > MAX_AGE_MS) {
      await blobs.delete(key)
      result.expired++
      continue
    }
    try {
      await webpush.sendNotification(
        { endpoint: stored.endpoint, keys: stored.keys },
        JSON.stringify({
          title: stored.title,
          ...(stored.body ? { body: stored.body } : {}),
          url: stored.url,
          tag: key,
        }),
        { TTL: 60 * 60 },
      )
      await blobs.delete(key)
      result.sent++
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode
      if (status === 404 || status === 410) {
        dead.add(stored.endpoint)
        await blobs.delete(key)
        result.gone++
      } else {
        console.error('[skytick] push failed', status, err)
      }
    }
  }
  return result
}
