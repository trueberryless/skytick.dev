import { useI18n } from 'vue-i18n'
import type { HistoryDirection, PrefKey } from '~/utils/history'
import { stepHistory } from '~/utils/history'
import type { ViewChoice } from '~/utils/views'

const PREF_LABELS: Record<PrefKey, string> = {
  accent: 'settings.accentColor',
  hideDone: 'todo.hideDone',
  locale: 'settings.language',
  singleKey: 'shortcuts.singleKey',
  theme: 'settings.theme',
  views: 'settings.view',
}

export function useHistory() {
  const { t } = useI18n()
  const toast = useToast()
  const log = useHistoryLog()
  const { applyChanges } = useTodos()
  const colorMode = useColorMode()
  const { accent, setAccent } = useAccent()
  const { current, applyLocale } = useLocale()
  const hideDone = useHideDone()
  const singleKey = useShortcutsEnabled()
  const views = useViewChoice()

  const prefs: Record<PrefKey, { get: () => unknown; set: (value: never) => unknown }> = {
    accent: { get: () => accent.value, set: (value: string) => setAccent(value) },
    hideDone: { get: () => hideDone.value, set: (value: boolean) => (hideDone.value = value) },
    locale: { get: () => current.value, set: (value: string) => applyLocale(value) },
    singleKey: { get: () => singleKey.value, set: (value: boolean) => (singleKey.value = value) },
    theme: { get: () => colorMode.preference, set: (value: string) => (colorMode.preference = value) },
    views: { get: () => views.value, set: (value: ViewChoice) => (views.value = { ...value }) },
  }

  async function setPref(key: PrefKey, value: unknown) {
    const before = prefs[key].get()
    if (before === value || JSON.stringify(before) === JSON.stringify(value)) return
    await prefs[key].set(value as never)
    log.record({ kind: 'pref', at: Date.now(), key, before, after: value })
  }

  function step(direction: HistoryDirection): Promise<boolean> {
    return log.enqueue(async () => {
      const scope = log.scope.value
      if (!scope) return false
      const moved = stepHistory(log.state.value, scope, direction)
      if (!moved) return false
      log.state.value = moved.state
      const { entry } = moved
      if (entry.kind === 'data') {
        await applyChanges(entry.changes, direction)
      } else {
        await prefs[entry.key].set((direction === 'undo' ? entry.before : entry.after) as never)
      }
      toast.add({
        title: t(direction === 'undo' ? 'history.undone' : 'history.redone'),
        description: entry.kind === 'data' ? entry.summary : t(PREF_LABELS[entry.key]),
        icon: direction === 'undo' ? 'i-lucide-undo-2' : 'i-lucide-redo-2',
        duration: 2500,
      })
      return true
    })
  }

  return {
    canRedo: log.canRedo,
    canUndo: log.canUndo,
    scope: log.scope,
    setPref,
    undo: () => step('undo'),
    redo: () => step('redo'),
  }
}
