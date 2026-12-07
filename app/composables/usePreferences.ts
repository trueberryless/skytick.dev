import type { Preferences, PreferencesMeta, PreferenceValues } from '~/utils/preferences'
import { decideSync, normalizePreferences, serializePreferences } from '~/utils/preferences'
import { stamp } from '~/utils/records'

const META_KEY = 'skytick-preferences'

export function usePreferencesMeta() {
  return useLocalStorage<PreferencesMeta>(META_KEY, { synced: false }, { mergeDefaults: true })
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

  async function apply(prefs: Preferences) {
    applying.value = true
    try {
      await applyValues(prefs)
    } finally {
      lastApplied.value = signature()
      applying.value = false
    }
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

  async function push() {
    const airspace = useAirspace()
    if (!airspace || !canSync()) return
    const updatedAt = meta.value.updatedAt ?? stamp()
    await airspace.vault.manage.ensure()
    await airspace.vault.preferences.put({ ...values(), updatedAt })
    meta.value = { synced: true, updatedAt }
  }

  async function sync() {
    const airspace = useAirspace()
    if (!airspace || !canSync()) return
    try {
      const record = await airspace.vault.preferences.get()
      const remote = normalizePreferences(record?.value)
      const decision = decideSync(remote, meta.value)
      if (decision === 'apply' && remote) {
        await apply(remote)
        meta.value = { synced: true, updatedAt: remote.updatedAt }
      } else if (decision === 'push') {
        await push()
      }
    } catch (err) {
      console.error('[skytick] failed to sync settings', err)
    }
  }

  return { apply, baseline, push, signature, sync, touch, values }
}
