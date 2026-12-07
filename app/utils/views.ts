export const VIEW_MODES = ['focus', 'lists', 'board'] as const
export const DEVICE_KINDS = ['compact', 'wide'] as const

export type ViewMode = (typeof VIEW_MODES)[number]
export type DeviceKind = (typeof DEVICE_KINDS)[number]
export type ViewChoice = Record<DeviceKind, ViewMode>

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
export const DEFAULT_VIEWS: ViewChoice = { compact: DEFAULT_VIEW, wide: DEFAULT_VIEW }

export function isViewMode(value: unknown): value is ViewMode {
  return typeof value === 'string' && (VIEW_MODES as readonly string[]).includes(value)
}

export const VIEW_PRESETS: readonly ViewChoice[] = [
  { wide: 'focus', compact: 'focus' },
  { wide: 'lists', compact: 'focus' },
  { wide: 'lists', compact: 'lists' },
  { wide: 'board', compact: 'focus' },
  { wide: 'board', compact: 'lists' },
  { wide: 'board', compact: 'board' },
]

export function presetIndex(choice: ViewChoice): number {
  return VIEW_PRESETS.findIndex((preset) => preset.wide === choice.wide && preset.compact === choice.compact)
}

export function nextPreset(choice: ViewChoice): ViewChoice {
  const index = presetIndex(choice)
  const start = index >= 0 ? index : VIEW_PRESETS.findIndex((preset) => preset.wide === choice.wide)
  return VIEW_PRESETS[(start + 1) % VIEW_PRESETS.length]!
}
