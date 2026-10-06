import {
  base64UrlToBytes,
  clearReminders,
  missedReminders,
  notificationsSupported,
  pushRegistration,
  readShown,
  readUploaded,
  reminderId,
  REMINDERS_ENDPOINT,
  upcomingReminders,
  writeShown,
  writeUploaded,
} from '~/utils/reminders'

export type ReminderPermission = NotificationPermission | 'unsupported'

export function useReminders() {
  const { todos } = useTodos()
  const permission = useState<ReminderPermission>('skytick-reminder-permission', () => 'default')
  const pushActive = useState('skytick-reminder-push-active', () => false)

  if (import.meta.client) permission.value = notificationsSupported() ? Notification.permission : 'unsupported'

  const supported = computed(() => permission.value !== 'unsupported')
  const needsPermission = computed(
    () => permission.value === 'default' && upcomingReminders(todos.value, Date.now(), readUploaded()).length > 0,
  )

  async function requestPermission(): Promise<ReminderPermission> {
    if (!notificationsSupported()) return 'unsupported'
    permission.value = await Notification.requestPermission()
    await sync()
    return permission.value
  }

  async function sync(): Promise<boolean> {
    pushActive.value = false
    if (permission.value !== 'granted') return false
    const reg = await pushRegistration()
    if (!reg) return false
    try {
      const uploaded = readUploaded()
      const reminders = upcomingReminders(todos.value, Date.now(), uploaded)
      let subscription = await reg.pushManager.getSubscription()
      if (!reminders.length) {
        if (subscription) await clearReminders()
        pushActive.value = true
        return true
      }
      if (!subscription) {
        const keyRes = await fetch(REMINDERS_ENDPOINT)
        if (!keyRes.ok) return false
        const { publicKey } = (await keyRes.json()) as { publicKey: string }
        subscription = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: base64UrlToBytes(publicKey),
        })
      }
      const res = await fetch(REMINDERS_ENDPOINT, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          subscription: subscription.toJSON(),
          reminders: reminders.map((r) => ({ id: r.rkey, at: r.at, title: r.text, body: r.body, url: '/' })),
        }),
      })
      pushActive.value = res.ok
      if (res.ok) writeUploaded([...uploaded, ...reminders.map((r) => reminderId(r.rkey, r.remindAt))])
      return res.ok
    } catch (err) {
      console.error('[skytick] reminder sync failed', err)
      return false
    }
  }

  async function showMissed(): Promise<number> {
    if (pushActive.value || permission.value !== 'granted') return 0
    const shown = readShown()
    const due = missedReminders(todos.value, Date.now(), shown)
    const reg = await pushRegistration().catch(() => null)
    for (const r of due) {
      const options = { body: r.body, icon: '/pwa-192x192.png', tag: `skytick-${r.rkey}`, data: { url: '/' } }
      if (reg) await reg.showNotification(r.text, options)
      else {
        const notification = new Notification(r.text, options)
        notification.addEventListener('click', () => window.focus())
      }
    }
    const live = new Set(todos.value.map((row) => reminderId(row.rkey, row.value.remindAt ?? '')))
    writeShown([...shown.filter((id) => live.has(id)), ...due.map((r) => reminderId(r.rkey, r.at))])
    return due.length
  }

  return { supported, permission, needsPermission, requestPermission, sync, showMissed }
}
