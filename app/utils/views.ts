export const VIEW_MODES = ['focus', 'lists', 'board'] as const

export type ViewMode = (typeof VIEW_MODES)[number]
export type DeviceKind = 'compact' | 'wide'

export interface ViewDefinition {
  icon: string
  id: ViewMode
}

export const VIEWS: readonly ViewDefinition[] = [
  { id: 'focus', icon: 'i-lucide-text-cursor' },
  { id: 'lists', icon: 'i-lucide-panel-left' },
  { id: 'board', icon: 'i-lucide-columns-3' },
]

export const DEFAULT_VIEW: ViewMode = 'lists'
export const DEFAULT_BOARD_COLUMNS = 3
export const MAX_BOARD_COLUMNS = 12

export function isViewMode(value: unknown): value is ViewMode {
  return typeof value === 'string' && (VIEW_MODES as readonly string[]).includes(value)
}

export function nextView(view: ViewMode): ViewMode {
  return VIEW_MODES[(VIEW_MODES.indexOf(view) + 1) % VIEW_MODES.length]!
}

export function toBoardColumns(value: unknown): number {
  const count = typeof value === 'string' ? Number(value) : value
  if (typeof count !== 'number' || !Number.isInteger(count) || count < 1) return DEFAULT_BOARD_COLUMNS
  return Math.min(count, MAX_BOARD_COLUMNS)
}
