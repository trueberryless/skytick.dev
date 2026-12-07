import type { DeviceKind, ViewChoice, ViewMode } from '~/utils/views'
import { DEFAULT_VIEW, DEFAULT_VIEWS, isViewMode } from '~/utils/views'

export const WIDE_QUERY = '(min-width: 48rem)'

export function useViewChoice() {
  return useLocalStorage<ViewChoice>('skytick-view', { ...DEFAULT_VIEWS }, { mergeDefaults: true })
}

export function useViewMode() {
  const choice = useViewChoice()
  const isWide = useMediaQuery(WIDE_QUERY)

  const device = computed<DeviceKind>(() => (isWide.value ? 'wide' : 'compact'))
  const view = computed<ViewMode>(() => viewFor(choice.value, device.value))

  return { choice, device, view }
}

export function viewFor(choice: ViewChoice, device: DeviceKind): ViewMode {
  const value = choice[device]
  return isViewMode(value) ? value : DEFAULT_VIEW
}

export type LayoutHint = Partial<Record<DeviceKind, ViewMode>>

export function useLayoutHint() {
  return useCookie<LayoutHint>('skytick-layout', {
    default: () => ({}),
    maxAge: 60 * 60 * 24 * 365,
    sameSite: 'lax',
  })
}
