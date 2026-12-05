import type { HistoryEntry, HistoryState, Snapshot } from '~/utils/history'
import {
  canStep,
  describeChanges,
  diffSnapshots,
  HISTORY_KEY,
  isHistoryState,
  recordEntry,
  scopeForPath,
} from '~/utils/history'

let queue: Promise<unknown> = Promise.resolve()

export function useHistoryLog() {
  const router = useRouter()
  const state = useLocalStorage<HistoryState>(
    HISTORY_KEY,
    {},
    {
      onError: () => {},
      serializer: {
        read: (raw) => {
          try {
            const parsed: unknown = JSON.parse(raw)
            return isHistoryState(parsed) ? parsed : {}
          } catch {
            return {}
          }
        },
        write: (value) => JSON.stringify(value),
      },
    },
  )
  const scope = computed(() => scopeForPath(router.currentRoute.value.path))
  const canUndo = computed(() => canStep(state.value, scope.value, 'undo'))
  const canRedo = computed(() => canStep(state.value, scope.value, 'redo'))

  function enqueue<T>(job: () => Promise<T>): Promise<T> {
    const run = queue.then(job, job)
    queue = run.catch(() => {})
    return run
  }

  function record(entry: HistoryEntry) {
    const current = scope.value
    if (current) state.value = recordEntry(state.value, current, entry)
  }

  function track<T>(snapshot: () => Snapshot, job: () => Promise<T>): Promise<T> {
    const origin = scope.value
    return enqueue(async () => {
      const before = snapshot()
      try {
        return await job()
      } finally {
        const changes = diffSnapshots(before, snapshot())
        if (origin && changes.length) {
          state.value = recordEntry(state.value, origin, {
            kind: 'data',
            at: Date.now(),
            summary: describeChanges(changes),
            changes,
          })
        }
      }
    })
  }

  return { state, scope, canUndo, canRedo, enqueue, record, track }
}
