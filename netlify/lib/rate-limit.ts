import { createHmac } from 'node:crypto'
import { getStore } from '@netlify/blobs'

export const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000
export const RATE_LIMIT_MAX = 100
const ATTEMPTS = 5

const store = () => getStore({ name: 'reminders-limits', consistency: 'strong' })

export async function isRateLimited(ip: string, now: Date = new Date()): Promise<boolean> {
  const limits = store()
  const key = `${currentWindow(now)}/${hashIp(ip)}`

  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const entry = await limits.getWithMetadata(key, { type: 'json' })
    const count = (entry?.data as number | undefined) ?? 0
    if (count >= RATE_LIMIT_MAX) return true
    const condition = entry?.etag ? { onlyIfMatch: entry.etag } : { onlyIfNew: true }
    const { modified } = await limits.setJSON(key, count + 1, condition)
    if (modified) return false
  }
  return true
}

export async function pruneRateLimits(now: Date = new Date()): Promise<void> {
  const limits = store()
  const { blobs } = await limits.list()
  for (const { key } of blobs) {
    if (Number.parseInt(key, 10) < currentWindow(now)) await limits.delete(key)
  }
}

function currentWindow(now: Date): number {
  return Math.floor(now.getTime() / RATE_LIMIT_WINDOW_MS)
}

function hashIp(ip: string): string {
  return createHmac('sha256', process.env.VAPID_PRIVATE_KEY ?? '')
    .update(ip)
    .digest('hex')
}
