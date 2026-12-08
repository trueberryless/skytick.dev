import type { CollectionName } from '~/utils/records'

export type HistoryScope = 'home' | 'settings'
export const PREF_KEYS = ['accent', 'hideDone', 'locale', 'singleKey', 'theme', 'view'] as const

export type PrefKey = (typeof PREF_KEYS)[number]
export type Snapshot = Map<string, unknown>
export type HistoryDirection = 'undo' | 'redo'

export interface Change {
  collection: CollectionName
  rkey: string
  before: unknown
  after: unknown
}

export type HistoryEntry =
  | { kind: 'data'; at: number; summary: string; changes: Change[] }
  | { kind: 'pref'; at: number; key: PrefKey; before: unknown; after: unknown }

export interface HistoryStack {
  undo: HistoryEntry[]
  redo: HistoryEntry[]
}

export type HistoryState = Partial<Record<HistoryScope, HistoryStack>>

export const HISTORY_KEY = 'skytick-history'
export const HISTORY_LIMIT = 100
export const COALESCE_MS = 1500

export function scopeForPath(path: string): HistoryScope | null {
  if (path === '/') return 'home'
  if (path === '/settings' || path.startsWith('/settings/')) return 'settings'
  return null
}

export function snapshotKey(collection: CollectionName, rkey: string): string {
  return `${collection}:${rkey}`
}

export function diffSnapshots(before: Snapshot, after: Snapshot): Change[] {
  const changes: Change[] = []
  for (const key of new Set([...before.keys(), ...after.keys()])) {
    const previous = before.get(key) ?? null
    const next = after.get(key) ?? null
    if (previous === next || JSON.stringify(previous) === JSON.stringify(next)) continue
    const [collection, rkey] = splitKey(key)
    changes.push({ collection, rkey, before: previous, after: next })
  }
  return changes
}

export function describeChanges(changes: Change[]): string {
  for (const { before, after } of changes) {
    const value = (after ?? before) as { text?: unknown; name?: unknown } | null
    const label = value?.text ?? value?.name
    if (typeof label === 'string' && label) return label
  }
  return ''
}

export function recordEntry(state: HistoryState, scope: HistoryScope, entry: HistoryEntry): HistoryState {
  const stack = state[scope] ?? { undo: [], redo: [] }
  const last = stack.undo.at(-1)
  const merged =
    entry.kind === 'pref' &&
    last?.kind === 'pref' &&
    last.key === entry.key &&
    entry.at - last.at < COALESCE_MS &&
    stack.redo.length === 0
  const undo = merged ? [...stack.undo.slice(0, -1), { ...entry, before: last.before }] : [...stack.undo, entry]
  const kept = merged && JSON.stringify(entry.after) === JSON.stringify(last.before) ? undo.slice(0, -1) : undo
  return { ...state, [scope]: { undo: kept.slice(-HISTORY_LIMIT), redo: [] } }
}

export function stepHistory(
  state: HistoryState,
  scope: HistoryScope,
  direction: HistoryDirection,
): { entry: HistoryEntry; state: HistoryState } | null {
  const stack = state[scope]
  const from = direction === 'undo' ? (stack?.undo ?? []) : (stack?.redo ?? [])
  const entry = from.at(-1)
  if (!stack || !entry) return null
  const rest = from.slice(0, -1)
  const to = direction === 'undo' ? stack.redo : stack.undo
  const next: HistoryStack =
    direction === 'undo'
      ? { undo: rest, redo: [...to, entry].slice(-HISTORY_LIMIT) }
      : { undo: [...to, entry].slice(-HISTORY_LIMIT), redo: rest }
  return { entry, state: { ...state, [scope]: next } }
}

export function canStep(state: HistoryState, scope: HistoryScope | null, direction: HistoryDirection): boolean {
  const stack = scope ? state[scope] : undefined
  const entries = direction === 'undo' ? stack?.undo : stack?.redo
  return (entries?.length ?? 0) > 0
}

export function isHistoryState(value: unknown): value is HistoryState {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  return Object.values(value).every(
    (stack) =>
      typeof stack === 'object' &&
      stack !== null &&
      Array.isArray(stack.undo) &&
      Array.isArray(stack.redo) &&
      [...stack.undo, ...stack.redo].every(isKnownEntry),
  )
}

function splitKey(key: string): [CollectionName, string] {
  const index = key.indexOf(':')
  return [key.slice(0, index) as CollectionName, key.slice(index + 1)]
}

function isKnownEntry(entry: unknown): boolean {
  if (typeof entry !== 'object' || entry === null) return false
  const { kind, key } = entry as { kind?: unknown; key?: unknown }
  return kind === 'data' || (kind === 'pref' && (PREF_KEYS as readonly unknown[]).includes(key))
}
