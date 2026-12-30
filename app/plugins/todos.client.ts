import { dayKey } from '~/utils/day'

export default defineNuxtPlugin(() => {
  const { load, runRecurrence } = useTodos()
  const { addParkedDrafts } = useAutoAdd()
  let today = dayKey(new Date())

  function rollover() {
    const now = dayKey(new Date())
    if (now === today) return
    today = now
    void runRecurrence()
  }

  void load().then(addParkedDrafts)
  useEventListener(document, 'visibilitychange', () => {
    if (document.visibilityState === 'visible') rollover()
  })
  useIntervalFn(rollover, 60_000)
})
