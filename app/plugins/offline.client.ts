import { authReady } from '~/composables/useAirspace'

const PULL_EVERY_MS = 5 * 60 * 1000

export default defineNuxtPlugin(() => {
  const connected = useConnected()
  const { online, target, loadTarget, pull, flush, refreshPending } = useSync()
  const { refresh } = useTodos()
  let lastPull = 0

  async function syncNow() {
    if (!connected.value || !online.value || !target.value) return
    lastPull = Date.now()
    await flush()
    if (await pull()) await refresh()
  }

  void (async () => {
    await authReady
    await refreshPending()
    if (!useAuthUser().value) return
    await loadTarget()
    await syncNow()
    watch([connected, online, target], () => void syncNow())
    useEventListener(document, 'visibilitychange', () => {
      if (document.visibilityState === 'visible' && Date.now() - lastPull > PULL_EVERY_MS) void syncNow()
    })
  })()
})
