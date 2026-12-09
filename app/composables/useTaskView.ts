import type { LocationQuery } from 'vue-router'
import type { BoardEdge } from '~/utils/board-scroll'
import type { SortMode } from '~/utils/due'
import { withViewTransition } from '~/utils/motion'

const FOCUS_QUERY = 'task'
const BACK_TIMEOUT_MS = 600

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

export function useZooming() {
  return useState('skytick-zooming', () => false)
}

export function useFocusedTask() {
  const router = useRouter()
  const zooming = useZooming()
  const { todos } = useTodos()
  const route = computed(() => router.currentRoute.value)
  const focused = computed(() => {
    const value = route.value.query[FOCUS_QUERY]
    return typeof value === 'string' && value ? value : null
  })

  function queryFor(rkey: string | null): LocationQuery {
    const { [FOCUS_QUERY]: _current, ...rest } = route.value.query
    return rkey ? { ...rest, [FOCUS_QUERY]: rkey } : rest
  }

  function hrefFor(rkey: string | null): string {
    return router.resolve({ path: route.value.path, query: queryFor(rkey) }).href
  }

  async function navigate(rkey: string | null, deeper: boolean) {
    if (rkey === focused.value) return
    const target = router.resolve({ path: route.value.path, query: queryFor(rkey) })
    const back = window.history.state?.back
    if (!deeper && back === target.fullPath) {
      const arrived = new Promise<void>((resolve) => {
        const stop = watch(focused, done)
        const timer = setTimeout(done, BACK_TIMEOUT_MS)
        function done() {
          stop()
          clearTimeout(timer)
          resolve()
        }
      })
      router.back()
      await arrived
    } else if (deeper) {
      await router.push(target)
    } else {
      await router.replace(target)
    }
    await nextTick()
  }

  function focusTask(rkey: string | null, deeper = Boolean(rkey)) {
    return withViewTransition(deeper ? 'zoom-in' : 'zoom-out', async () => {
      zooming.value = true
      try {
        await navigate(rkey, deeper)
      } finally {
        zooming.value = false
      }
    })
  }

  function focusNear(rkey: string | null) {
    const seen = new Set<string>()
    let key = rkey
    while (key && !seen.has(key)) {
      seen.add(key)
      const title = document.querySelector<HTMLElement>(`[data-todo="${key}"] .task-title`)
      if (title) return title.focus()
      key = todos.value.find((x) => x.rkey === key)?.value.parent ?? null
    }
    const fallback =
      document.querySelector<HTMLElement>('[data-trail-current]') ??
      document.querySelector<HTMLElement>('#add-todo, .composer input')
    fallback?.focus()
  }

  return { focusNear, focusTask, focused, hrefFor }
}
