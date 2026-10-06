import {
  deleteReminders,
  isPushEndpoint,
  parseReminderRequest,
  replaceReminders,
  vapidPublicKey,
} from '../lib/reminders'

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } })

export default async (req: Request): Promise<Response> => {
  const publicKey = vapidPublicKey()
  if (!publicKey) return json({ error: 'Push reminders are not configured.' }, 503)

  if (req.method === 'GET') return json({ publicKey })

  const body = await req.json().catch(() => null)

  if (req.method === 'PUT') {
    const request = parseReminderRequest(body)
    if (!request) return json({ error: 'Invalid reminders.' }, 400)
    await replaceReminders(request)
    return new Response(null, { status: 204 })
  }

  if (req.method === 'DELETE') {
    const endpoint = (body as { endpoint?: unknown } | null)?.endpoint
    if (!isPushEndpoint(endpoint)) return json({ error: 'Missing endpoint.' }, 400)
    await deleteReminders(endpoint)
    return new Response(null, { status: 204 })
  }

  return json({ error: 'Method not allowed.' }, 405)
}
