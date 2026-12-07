import type { BoardEdge } from '~/utils/board-scroll'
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

  function dateSorted(): string[] {
    return Object.keys(modes.value)
      .filter((id) => modes.value[id] === 'date')
      .sort()
  }

  function setDateSorted(ids: string[]) {
    modes.value = Object.fromEntries(ids.map((id) => [id, 'date' as const]))
  }

  return { dateSorted, setDateSorted, sortOf, setSort }
}

export function useCollapsed() {
  return useLocalStorage<Record<string, boolean>>('skytick-collapsed', {})
}

export interface BoardDrop {
  index: number
  listId: string | null
  rkey: string
  span: number
}

export function useBoardDrop() {
  return useState<BoardDrop | null>('skytick-board-drop', () => null)
}

export function useLandedTask() {
  return useState<string | null>('skytick-landed', () => null)
}

export function useBoardEdge() {
  return useState<BoardEdge | null>('skytick-board-edge', () => null)
}
