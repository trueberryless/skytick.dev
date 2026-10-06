import { useI18n } from 'vue-i18n'
import { getDb, getMeta, setMeta, tableFor, toPlain, type OutboxOp, type StorageTarget } from '~/utils/db'
import { planMerge } from '~/utils/merge'
import { changedAt, NORMALIZERS, stamp, type CollectionName } from '~/utils/records'

const COLLECTIONS: readonly CollectionName[] = ['list', 'todo', 'recurrence']
const TARGET_KEY = 'target'
export const DEFAULT_LIST_KEY = 'default-list'
const MIN_RETRY_MS = 5 * 1000
const MAX_RETRY_MS = 5 * 60 * 1000

let retryTimer: ReturnType<typeof setTimeout> | undefined
let retryDelay = MIN_RETRY_MS
let inflight: Promise<void> | null = null
let rerun = false

interface RemoteCollection {
  list: () => Promise<{ rkey: string; value: unknown }[]>
  put: (rkey: string, value: never) => Promise<unknown>
  delete: (rkey: string) => Promise<unknown>
}

function remote(target: StorageTarget, collection: CollectionName): RemoteCollection {
  const airspace = requireAirspace()
  const root = target === 'vault' ? airspace.vault : airspace
  return root[collection] as unknown as RemoteCollection
}

export type SyncStatus = 'guest' | 'offline' | 'saved' | 'syncing' | 'failed'

const SYNC_ICONS: Record<SyncStatus, string> = {
  guest: 'i-lucide-hard-drive',
  offline: 'i-lucide-cloud-off',
  saved: 'i-lucide-cloud-check',
  syncing: 'i-lucide-refresh-cw',
  failed: 'i-lucide-cloud-alert',
}

export function useSyncStatus() {
  const { online, pending, syncFailed, syncError } = useSync()
  const loggedIn = useIsLoggedIn()
  const { t } = useI18n()

  const status = computed<SyncStatus>(() => {
    if (!loggedIn.value) return 'guest'
    if (!online.value) return 'offline'
    if (pending.value === 0) return 'saved'
    return syncFailed.value ? 'failed' : 'syncing'
  })
  const icon = computed(() => SYNC_ICONS[status.value])
  const syncing = computed(() => t('offline.syncing', { count: pending.value }, pending.value))
  const detail = computed(() => {
    if (status.value === 'guest') return t('offline.guest')
    if (status.value === 'offline') return t('offline.message')
    if (status.value === 'failed')
      return syncError.value ? `${t('offline.retrying')} ${syncError.value}` : t('offline.retrying')
    if (status.value === 'syncing') return syncing.value
    return t('offline.synced')
  })

  return { status, icon, syncing, detail }
}

export function useSync() {
  const online = useOnline()
  const pending = useState('skytick-outbox-pending', () => 0)
  const flushing = useState('skytick-flushing', () => false)
  const syncFailed = useState('skytick-sync-failed', () => false)
  const syncError = useState('skytick-sync-error', () => '')
  const target = useState<StorageTarget | null>('skytick-target', () => null)

  async function refreshPending() {
    try {
      pending.value = await getDb().outbox.count()
    } catch {
      pending.value = 0
    }
  }

  async function loadTarget() {
    target.value = (await getMeta<StorageTarget>(TARGET_KEY)) ?? null
    return target.value
  }

  async function setTarget(next: StorageTarget) {
    target.value = next
    await setMeta(TARGET_KEY, next)
  }

  async function enqueue(op: Omit<OutboxOp, 'key' | 'queuedAt' | 'target'>) {
    if (!target.value) return
    const entry: OutboxOp = {
      ...op,
      key: `${op.collection}:${op.rkey}`,
      target: target.value,
      value: op.value === undefined ? undefined : toPlain(op.value),
      queuedAt: stamp(),
    }
    await getDb().outbox.put(entry)
    await refreshPending()
    if (useIsLoggedIn().value) void flush()
  }

  async function enqueueEverything(to: StorageTarget, from?: StorageTarget | null) {
    const db = getDb()
    const ops: OutboxOp[] = []
    for (const collection of COLLECTIONS) {
      for (const row of await tableFor(collection).toArray()) {
        ops.push({
          key: `${collection}:${row.rkey}`,
          op: 'put',
          collection,
          rkey: row.rkey,
          target: to,
          value: toPlain(row.value),
          queuedAt: stamp(),
        })
        if (from && from !== to) {
          ops.push({
            key: `${from}:${collection}:${row.rkey}`,
            op: 'delete',
            collection,
            rkey: row.rkey,
            target: from,
            queuedAt: stamp(),
          })
        }
      }
    }
    await db.outbox.bulkPut(ops)
    await refreshPending()
  }

  async function pass(): Promise<boolean> {
    let failed = false
    try {
      const db = getDb()
      const ops = (await db.outbox.toArray()).sort((a, b) => a.queuedAt.localeCompare(b.queuedAt))
      if (ops.some((o) => o.target === 'vault')) await requireAirspace().vault.manage.ensure()
      for (const op of ops) {
        try {
          const collection = remote(op.target, op.collection)
          if (op.op === 'put') await collection.put(op.rkey, op.value as never)
          else await collection.delete(op.rkey).catch(() => undefined)
          await db.transaction('rw', db.outbox, tableFor(op.collection), async () => {
            const latest = await db.outbox.get(op.key)
            if (latest?.queuedAt === op.queuedAt) await db.outbox.delete(op.key)
            const row = await tableFor(op.collection).get(op.rkey)
            if (row && op.op === 'put' && op.target === target.value) {
              await tableFor(op.collection).update(op.rkey, { synced: true })
            }
          })
          await refreshPending()
        } catch (err) {
          failed = true
          syncError.value = `${op.collection}: ${(err as Error)?.message ?? String(err)}`
          console.error(`[skytick] failed to sync ${op.collection} ${op.rkey}`, err)
        }
      }
    } catch (err) {
      failed = true
      syncError.value = (err as Error)?.message ?? String(err)
      console.error('[skytick] failed to prepare sync', err)
    }
    if (!failed) syncError.value = ''
    return failed
  }

  async function run(): Promise<void> {
    flushing.value = true
    clearTimeout(retryTimer)
    let failed = false
    try {
      do {
        rerun = false
        failed = await pass()
      } while (rerun && !failed)
    } finally {
      flushing.value = false
      syncFailed.value = failed
      await refreshPending()
      if (failed) {
        retryDelay = Math.min(retryDelay * 2, MAX_RETRY_MS)
        retryTimer = setTimeout(() => void flush(), retryDelay)
      } else {
        retryDelay = MIN_RETRY_MS
      }
    }
  }

  function flush(): Promise<void> {
    if (!online.value || !useAirspace() || !target.value) return Promise.resolve()
    if (inflight) {
      rerun = true
      return inflight
    }
    const current = run().finally(() => {
      if (inflight === current) inflight = null
    })
    inflight = current
    return current
  }

  async function reconcile(to: StorageTarget) {
    const db = getDb()
    const defaultListRkey = await getMeta<string>(DEFAULT_LIST_KEY)
    await db.transaction('rw', db.lists, db.todos, db.rules, db.outbox, async () => {
      const [lists, todos, rules] = await Promise.all([db.lists.toArray(), db.todos.toArray(), db.rules.toArray()])
      const plan = planMerge({ lists, todos, rules, defaultListRkey })
      const now = stamp()

      async function remove(collection: CollectionName, rkey: string, synced: boolean) {
        await tableFor(collection).delete(rkey)
        const key = `${collection}:${rkey}`
        if (synced) await db.outbox.put({ key, op: 'delete', collection, rkey, target: to, queuedAt: now })
        else await db.outbox.delete(key)
      }

      async function change(collection: CollectionName, rkey: string, patch: object) {
        const row = await tableFor(collection).get(rkey)
        if (!row) return
        const value = { ...(row.value as object), ...patch, updatedAt: now }
        await tableFor(collection).put({ rkey, value, synced: false })
        await db.outbox.put({
          key: `${collection}:${rkey}`,
          op: 'put',
          collection,
          rkey,
          target: to,
          value: toPlain(value),
          queuedAt: now,
        })
      }

      for (const move of plan.movedTodos) await change('todo', move.rkey, move.patch)
      for (const move of plan.movedRules) await change('recurrence', move.rkey, { list: move.list })
      for (const item of plan.removedTodos) await remove('todo', item.rkey, item.synced)
      for (const item of plan.removedRules) await remove('recurrence', item.rkey, item.synced)
      for (const item of plan.removedLists) await remove('list', item.rkey, item.synced)
    })
    await refreshPending()
    if (useIsLoggedIn().value) void flush()
  }

  async function pull(): Promise<boolean> {
    if (!online.value || !useAirspace() || !target.value) return false
    const db = getDb()
    const to = target.value
    try {
      for (const collection of COLLECTIONS) {
        const records = await remote(to, collection).list()
        const normalize = NORMALIZERS[collection] as (raw: unknown) => { updatedAt?: string; createdAt: string }
        const table = tableFor(collection)
        const remoteKeys = new Set<string>()
        await db.transaction('rw', table, db.outbox, async () => {
          const queued = new Set((await db.outbox.toArray()).map((o) => o.key))
          const local = new Map((await table.toArray()).map((r) => [r.rkey, r]))
          for (const rec of records) {
            remoteKeys.add(rec.rkey)
            if (queued.has(`${collection}:${rec.rkey}`)) continue
            const value = normalize(rec.value)
            const mine = local.get(rec.rkey)
            if (!mine || changedAt(value) > changedAt(mine.value as { updatedAt?: string; createdAt: string })) {
              await table.put({ rkey: rec.rkey, value, synced: true })
            } else if (!mine.synced) {
              await table.update(rec.rkey, { synced: true })
            }
          }
          for (const row of local.values()) {
            if (row.synced && !remoteKeys.has(row.rkey) && !queued.has(`${collection}:${row.rkey}`)) {
              await table.delete(row.rkey)
            }
          }
        })
      }
      await reconcile(to)
      return true
    } catch (err) {
      console.error('[skytick] failed to pull', err)
      return false
    }
  }

  return {
    online,
    pending,
    syncFailed,
    syncError,
    target,
    refreshPending,
    loadTarget,
    setTarget,
    enqueue,
    enqueueEverything,
    flush,
    pull,
  }
}
