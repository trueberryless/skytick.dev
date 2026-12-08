import type { Preferences, PreferencesMeta, PreferenceValues } from '~/utils/preferences'
import { decideSync, mergePreferences, normalizePreferences, serializePreferences } from '~/utils/preferences'
import { stamp } from '~/utils/records'

const PREFERENCES_META_KEY = 'skytick-preferences'

let queue: Promise<void> = Promise.resolve()

export function usePreferencesMeta() {
  return useLocalStorage<PreferencesMeta>(PREFERENCES_META_KEY, { synced: false }, { mergeDefaults: true })
}

export function usePreferences() {
  const meta = usePreferencesMeta()
  const colorMode = useColorMode()
  const { accent, setAccent } = useAccent()
  const { $i18n } = useNuxtApp()
  const current = computed(() => $i18n.locale.value)
  const hideDone = useHideDone()
  const singleKey = useShortcutsEnabled()
  const sortModes = useSortModes()
  const views = useViewChoice()
  const loggedIn = useIsLoggedIn()
  const online = useOnline()
  const { supported } = useSpacesSupport()
  const lastApplied = useState('skytick-preferences-applied', () => '')
  const applying = useState('skytick-preferences-applying', () => false)

  function values(): PreferenceValues {
    return {
      accent: accent.value,
      dateSortedLists: sortModes.dateSorted(),
      hideDone: hideDone.value,
      locale: current.value,
      singleKey: singleKey.value,
      theme: colorMode.preference as Preferences['theme'],
      viewCompact: views.value.compact,
      viewWide: views.value.wide,
    }
  }

  function signature(): string {
    return serializePreferences(values())
  }

  async function apply(prefs: Preferences): Promise<boolean> {
    const expected = serializePreferences(mergePreferences(values(), prefs, isSupportedLocale))
    applying.value = true
    try {
      await applyValues(prefs)
    } finally {
      applying.value = false
    }
    const edited = signature() !== expected
    lastApplied.value = edited ? expected : signature()
    return edited
  }

  async function applyValues(prefs: Preferences) {
    if (prefs.accent) setAccent(prefs.accent)
    if (prefs.theme) colorMode.preference = prefs.theme
    if (prefs.hideDone !== undefined) hideDone.value = prefs.hideDone
    if (prefs.singleKey !== undefined) singleKey.value = prefs.singleKey
    if (prefs.dateSortedLists) sortModes.setDateSorted(prefs.dateSortedLists)
    views.value = {
      compact: prefs.viewCompact ?? views.value.compact,
      wide: prefs.viewWide ?? views.value.wide,
    }
    if (prefs.locale && prefs.locale !== current.value) await applyLocaleGlobally(prefs.locale)
  }

  function baseline() {
    lastApplied.value = signature()
  }

  function touch(): boolean {
    if (applying.value) return false
    const now = signature()
    if (now === lastApplied.value) return false
    lastApplied.value = now
    meta.value = { synced: false, updatedAt: stamp() }
    return true
  }

  function canSync(): boolean {
    return loggedIn.value && online.value && supported.value !== false && Boolean(useAirspace())
  }

  function enqueue(job: () => Promise<void>): Promise<void> {
    const run = queue.then(job)
    queue = run.catch(() => undefined)
    return run
  }

  function push(): Promise<void> {
    return enqueue(pushNow)
  }

  function sync(): Promise<void> {
    return enqueue(syncNow)
  }

  async function pushNow() {
    const airspace = useAirspace()
    if (!airspace || !canSync()) return
    const revision = meta.value.updatedAt
    const updatedAt = revision ?? stamp()
    const snapshot = values()
    await airspace.vault.manage.ensure()
    await airspace.vault.preferences.put({ ...snapshot, updatedAt })
    if (meta.value.updatedAt === revision) meta.value = { synced: true, updatedAt }
  }

  async function syncNow() {
    const airspace = useAirspace()
    if (!airspace || !canSync()) return
    try {
      const record = await airspace.vault.preferences.get()
      const remote = normalizePreferences(record?.value)
      const decision = decideSync(remote, meta.value)
      if (decision === 'apply' && remote) {
        const edited = await apply(remote)
        meta.value = { synced: true, updatedAt: remote.updatedAt }
        if (edited && touch()) await pushNow()
      } else if (decision === 'push') {
        await pushNow()
      }
    } catch (err) {
      console.error('[skytick] failed to sync settings', err)
    }
  }

  return { apply, baseline, push, signature, sync, touch, values }
}
