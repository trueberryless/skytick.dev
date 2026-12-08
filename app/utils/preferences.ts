import type { ViewMode } from '~/utils/views'
import { isViewMode } from '~/utils/views'

export type Theme = 'system' | 'light' | 'dark'

export interface Preferences {
  accent?: string
  dateSortedLists?: string[]
  hideDone?: boolean
  locale?: string
  singleKey?: boolean
  theme?: Theme
  updatedAt: string
  viewCompact?: ViewMode
  viewWide?: ViewMode
}

export type PreferenceValues = Omit<Preferences, 'updatedAt'>

export interface PreferencesMeta {
  synced: boolean
  updatedAt?: string
}

const THEMES: ReadonlySet<unknown> = new Set<Theme>(['system', 'light', 'dark'])
const ACCENT_RE = /^#[0-9a-f]{6}$/i
const LOCALE_RE = /^[a-z]{2,3}(?:-[A-Za-z]{2,4})?$/

export function normalizePreferences(raw: unknown): Preferences | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (typeof r.updatedAt !== 'string' || !Number.isFinite(Date.parse(r.updatedAt))) return null
  const prefs: Preferences = { updatedAt: r.updatedAt }
  if (typeof r.accent === 'string' && ACCENT_RE.test(r.accent)) prefs.accent = r.accent
  if (Array.isArray(r.dateSortedLists)) {
    prefs.dateSortedLists = r.dateSortedLists.filter((id): id is string => typeof id === 'string').slice(0, 500)
  }
  if (typeof r.hideDone === 'boolean') prefs.hideDone = r.hideDone
  if (typeof r.locale === 'string' && LOCALE_RE.test(r.locale)) prefs.locale = r.locale
  if (typeof r.singleKey === 'boolean') prefs.singleKey = r.singleKey
  if (THEMES.has(r.theme)) prefs.theme = r.theme as Theme
  if (isViewMode(r.viewCompact)) prefs.viewCompact = r.viewCompact
  if (isViewMode(r.viewWide)) prefs.viewWide = r.viewWide
  return prefs
}

export function serializePreferences(values: PreferenceValues): string {
  return JSON.stringify(
    Object.keys(values)
      .sort()
      .map((key) => [key, values[key as keyof PreferenceValues]]),
  )
}

export function mergePreferences(
  base: PreferenceValues,
  prefs: Preferences,
  isLocale: (code: string) => boolean,
): PreferenceValues {
  return {
    accent: prefs.accent ?? base.accent,
    dateSortedLists: prefs.dateSortedLists ? [...prefs.dateSortedLists].sort() : base.dateSortedLists,
    hideDone: prefs.hideDone ?? base.hideDone,
    locale: prefs.locale && isLocale(prefs.locale) ? prefs.locale : base.locale,
    singleKey: prefs.singleKey ?? base.singleKey,
    theme: prefs.theme ?? base.theme,
    viewCompact: prefs.viewCompact ?? base.viewCompact,
    viewWide: prefs.viewWide ?? base.viewWide,
  }
}

export type SyncDecision = 'apply' | 'push' | 'none'

export function decideSync(remote: Preferences | null, meta: PreferencesMeta): SyncDecision {
  if (remote && (!meta.updatedAt || remote.updatedAt > meta.updatedAt)) return 'apply'
  if (!remote || !meta.synced) return 'push'
  return 'none'
}
