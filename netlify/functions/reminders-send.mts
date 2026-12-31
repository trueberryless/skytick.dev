import type { Config } from '@netlify/functions'
import { pruneRateLimits } from '../lib/rate-limit'
import { sendDueReminders } from '../lib/reminders'

export default async (): Promise<void> => {
  await pruneRateLimits()
  const { sent, expired, gone } = await sendDueReminders()
  console.log(`[skytick] reminders sent: ${sent}, expired: ${expired}, removed for dead subscriptions: ${gone}`)
}

export const config: Config = {
  schedule: '*/15 * * * *',
}
