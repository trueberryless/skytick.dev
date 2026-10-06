import type { Row } from '~/utils/db'
import type { TodoValue } from '~/utils/records'

export const REMINDERS_ENDPOINT = '/.netlify/functions/reminders'
export const REMINDED_KEY = 'skytick-reminded'
export const MAX_REMINDERS = 100
export const FALLBACK_WINDOW_MS = 60 * 60 * 1000
export const UPLOADED_KEY = 'skytick-reminder-uploaded'
export const RUN_INTERVAL_MS = 15 * 60 * 1000
export const MAX_BODY = 140

export interface PendingReminder {
  rkey: string
  at: string
  remindAt: string
  text: string
  body?: string
}

export function nextRun(now: number): number {
  return (Math.floor(now / RUN_INTERVAL_MS) + 1) * RUN_INTERVAL_MS
}

export function reminderBody(notes: string | undefined): string | undefined {
  const text = notes?.trim().replace(/\s+/g, ' ')
  if (!text) return undefined
  return text.length > MAX_BODY ? `${text.slice(0, MAX_BODY - 1).trimEnd()}…` : text
}

export function readUploaded(): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(UPLOADED_KEY) ?? '[]')
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

export function writeUploaded(ids: string[]): void {
  try {
    localStorage.setItem(UPLOADED_KEY, JSON.stringify(ids.slice(-500)))
  } catch {}
}

export function notificationsSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window
}

export function pushSupported(): boolean {
  return (
    notificationsSupported() &&
    typeof navigator !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window
  )
}

export async function pushRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (!pushSupported()) return null
  return (await navigator.serviceWorker.getRegistration()) ?? null
}

export function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  const base64 = (value + '='.repeat((4 - (value.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')
  return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
}

function reminderTime(row: Row<TodoValue>): number {
  return row.value.remindAt ? Date.parse(row.value.remindAt) : NaN
}

export function upcomingReminders(
  todos: Row<TodoValue>[],
  now: number,
  uploaded: readonly string[] = [],
): PendingReminder[] {
  return todos
    .filter((row) => {
      const at = reminderTime(row)
      if (row.value.done || Number.isNaN(at)) return false
      return at > now || !uploaded.includes(reminderId(row.rkey, row.value.remindAt!))
    })
    .sort((a, b) => reminderTime(a) - reminderTime(b))
    .slice(0, MAX_REMINDERS)
    .map((row) => ({
      rkey: row.rkey,
      at: new Date(Math.max(reminderTime(row), nextRun(now))).toISOString(),
      remindAt: row.value.remindAt!,
      text: row.value.text,
      body: reminderBody(row.value.notes),
    }))
}

export function reminderId(rkey: string, at: string): string {
  return `${rkey}@${at}`
}

export function missedReminders(todos: Row<TodoValue>[], now: number, shown: readonly string[]): PendingReminder[] {
  return todos
    .filter((row) => {
      const at = reminderTime(row)
      return (
        !row.value.done &&
        at <= now &&
        now - at <= FALLBACK_WINDOW_MS &&
        !shown.includes(reminderId(row.rkey, row.value.remindAt!))
      )
    })
    .map((row) => ({
      rkey: row.rkey,
      at: row.value.remindAt!,
      remindAt: row.value.remindAt!,
      text: row.value.text,
      body: reminderBody(row.value.notes),
    }))
}

export function readShown(): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(REMINDED_KEY) ?? '[]')
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

export function writeShown(ids: string[]): void {
  try {
    localStorage.setItem(REMINDED_KEY, JSON.stringify(ids))
  } catch {}
}

export async function clearReminders(): Promise<void> {
  try {
    const subscription = await (await pushRegistration())?.pushManager.getSubscription()
    if (!subscription) return
    await fetch(REMINDERS_ENDPOINT, {
      method: 'DELETE',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ endpoint: subscription.endpoint }),
    }).catch(() => undefined)
    await subscription.unsubscribe().catch(() => false)
  } catch {}
}
