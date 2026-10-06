const SYNC_DELAY_MS = 1000
const CHECK_EVERY_MS = 60_000

export default defineNuxtPlugin(() => {
  const { todos, ready } = useTodos()
  const { permission, sync, showMissed } = useReminders()
  const debounced = useDebounceFn(() => sync().then(() => showMissed()), SYNC_DELAY_MS)

  watch([todos, permission], () => void debounced())
  watch(ready, (isReady) => isReady && void debounced(), { immediate: true })
  useEventListener(window, 'online', () => void debounced())
  useIntervalFn(() => void showMissed(), CHECK_EVERY_MS)
})
