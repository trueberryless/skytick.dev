import { authReady } from '~/composables/useAirspace'

const PUSH_DELAY_MS = 1000

export default defineNuxtPlugin(() => {
  const preferences = usePreferences()
  const connected = useConnected()

  const push = useDebounceFn(async () => {
    try {
      await preferences.push()
    } catch (err) {
      console.error('[skytick] failed to save settings', err)
    }
  }, PUSH_DELAY_MS)

  onNuxtReady(async () => {
    await authReady
    preferences.baseline()
    watch(
      () => preferences.signature(),
      () => {
        if (preferences.touch()) void push()
      },
    )
    watch(connected, (value) => {
      if (value) void preferences.sync()
    })
  })
})
