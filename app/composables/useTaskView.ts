import type { SortMode } from '~/utils/due'

export function useTaskDetails() {
  return useState<string | null>('skytick-details', () => null)
}

export function useShareDialog() {
  return useState<string | null>('skytick-share', () => null)
}

export function useSortModes() {
  const modes = useLocalStorage<Record<string, SortMode>>('skytick-sort', {})

  function sortOf(listId: string): SortMode {
    return modes.value[listId] ?? 'manual'
  }

  function setSort(listId: string, mode: SortMode) {
    modes.value = { ...modes.value, [listId]: mode }
  }

  return { sortOf, setSort }
}

export function useCollapsed() {
  return useLocalStorage<Record<string, boolean>>('skytick-collapsed', {})
}
