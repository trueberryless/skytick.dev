import { authReady } from '~/composables/useAirspace'

const PULL_EVERY_MS = 5 * 60 * 1000
const PULL_SHARED_EVERY_MS = 30 * 1000

export default defineNuxtPlugin(() => {
  const connected = useConnected()
  const sharing = useSharingAccess()
  const { online, pull, flush, refreshPending, enqueueUnsynced, migrateHomes } = useSync()
  const { ensure } = useSpacesSupport()
  const { refresh, lists } = useTodos()
  const preferences = usePreferences()
  let lastPull = 0

  async function syncNow() {
    if (!connected.value || !online.value) return
    lastPull = Date.now()
    await ensure()
    await migrateHomes()
    await enqueueUnsynced()
    await flush()
    if (await pull()) await refresh()
    await preferences.sync()
  }

  function hasSharedLists(): boolean {
    return lists.value.some((l) => l.home?.startsWith('shared:'))
  }

  void (async () => {
    await authReady
    await refreshPending()
    if (!useAuthUser().value) return
    await syncNow()
    watch([connected, online, sharing], () => void syncNow())
    useEventListener(document, 'visibilitychange', () => {
      if (document.visibilityState !== 'visible') return
      const age = Date.now() - lastPull
      if (age > PULL_EVERY_MS || (hasSharedLists() && age > PULL_SHARED_EVERY_MS)) void syncNow()
    })
    useIntervalFn(() => {
      if (document.visibilityState === 'visible' && hasSharedLists()) void syncNow()
    }, PULL_SHARED_EVERY_MS)
  })()
})
