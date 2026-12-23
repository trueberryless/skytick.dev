import type { DeviceKind, ViewMode } from '~/utils/views'
import { DEFAULT_BOARD_COLUMNS, DEFAULT_VIEW, isViewMode, toBoardColumns } from '~/utils/views'

export const WIDE_QUERY = '(min-width: 48rem)'

export function useView() {
  return useLocalStorage<ViewMode>('skytick-view', DEFAULT_VIEW)
}

export function useViewMode() {
  const stored = useView()
  const isWide = useMediaQuery(WIDE_QUERY)

  const device = computed<DeviceKind>(() => (isWide.value ? 'wide' : 'compact'))
  const view = computed<ViewMode>(() => (isViewMode(stored.value) ? stored.value : DEFAULT_VIEW))

  return { device, view }
}

export function useLayoutHint() {
  const cookie = useCookie<ViewMode>('skytick-layout', {
    default: () => DEFAULT_VIEW,
    maxAge: 60 * 60 * 24 * 365,
    sameSite: 'lax',
  })
  return computed<ViewMode>({
    get: () => (isViewMode(cookie.value) ? cookie.value : DEFAULT_VIEW),
    set: (value) => (cookie.value = value),
  })
}

export function useBoardHint() {
  const cookie = useCookie<string>('skytick-board-columns', {
    default: () => String(DEFAULT_BOARD_COLUMNS),
    maxAge: 60 * 60 * 24 * 365,
    sameSite: 'lax',
  })
  return computed<number>({
    get: () => toBoardColumns(cookie.value),
    set: (value) => (cookie.value = String(toBoardColumns(value))),
  })
}
