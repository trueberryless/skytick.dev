import { ValidationError } from 'airspace'
import { useI18n } from 'vue-i18n'
import type { OutboxOp, Row } from '~/utils/db'
import { getDb, getMeta, outboxKey, setMeta, tableFor, toPlain } from '~/utils/db'
import type { Home, StorageTarget } from '~/utils/home'
import { isSharedHome, sharedHome, sharedRefOf, targetFor } from '~/utils/home'
import { mergeSharedRecords } from '~/utils/lww'
import { planMerge } from '~/utils/merge'
import type { CollectionName, ListValue } from '~/utils/records'
import { changedAt, NORMALIZERS, stamp } from '~/utils/records'
import type { SharedRef } from '~/utils/shared-backend'
import { sharedBackend } from '~/utils/shared-backend'

const COLLECTIONS: readonly CollectionName[] = ['list', 'todo', 'recurrence']
const LEGACY_TARGET_KEY = 'target'
const HOMES_MIGRATED_KEY = 'homes-migrated'
export const DEFAULT_LIST_KEY = 'default-list'
const MIN_RETRY_MS = 5 * 1000
const MAX_RETRY_MS = 5 * 60 * 1000
const GONE_RE = /SpaceNotFound|SpaceDeleted|AppNotAuthorized/

let retryTimer: ReturnType<typeof setTimeout> | undefined
let retryDelay = MIN_RETRY_MS
let inflight: Promise<void> | null = null
let rerun = false
const ensuredSpaces = new Set<string>()

export function _resetSyncState(): void {
  ensuredSpaces.clear()
  clearTimeout(retryTimer)
  retryDelay = MIN_RETRY_MS
  inflight = null
  rerun = false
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
  const { supported: vaultSupported } = useSpacesSupport()

  async function refreshPending() {
    try {
      pending.value = await getDb().outbox.count()
    } catch {
      pending.value = 0
    }
  }

  function canSyncTo(target: StorageTarget): boolean {
    if (!useIsLoggedIn().value) return false
    if (target === 'vault') return vaultSupported.value !== false
    if (isSharedHome(target)) return Boolean(sharedBackend())
    return true
  }

  async function enqueue(op: Omit<OutboxOp, 'key' | 'queuedAt'>) {
    if (!canSyncTo(op.target)) return
    const entry: OutboxOp = {
      ...op,
      key: outboxKey(op.target, op.collection, op.rkey),
      value: op.value === undefined ? undefined : toPlain(op.value),
      queuedAt: stamp(),
    }
    await getDb().outbox.put(entry)
    await refreshPending()
    void flush()
  }

  async function enqueueUnsynced() {
    const db = getDb()
    const lists = new Map((await db.lists.toArray()).map((row) => [row.rkey, row]))
    const queued = await queuedKeys()
    const ops: OutboxOp[] = []
    for (const collection of COLLECTIONS) {
      for (const row of await tableFor(collection).toArray()) {
        if (row.synced || queued.has(`${collection}:${row.rkey}`)) continue
        const target = targetFor(homeOf(collection, row, lists))
        if (!canSyncTo(target)) continue
        ops.push({
          key: outboxKey(target, collection, row.rkey),
          op: 'put',
          collection,
          rkey: row.rkey,
          target,
          value: toPlain(row.value),
          queuedAt: stamp(),
        })
      }
    }
    if (ops.length) await db.outbox.bulkPut(ops)
    await refreshPending()
  }

  async function migrateHomes() {
    if (await getMeta<boolean>(HOMES_MIGRATED_KEY)) return
    const legacy = await getMeta<string>(LEGACY_TARGET_KEY)
    const db = getDb()
    if (legacy === 'public') {
      await db.lists.toCollection().modify((row) => {
        row.home ??= 'public'
      })
    }
    const old = await db.outbox.toArray()
    const stale = old.filter((op) => op.key !== outboxKey(op.target, op.collection, op.rkey))
    if (stale.length) {
      await db.outbox.bulkDelete(stale.map((op) => op.key))
      for (const op of stale) op.key = outboxKey(op.target, op.collection, op.rkey)
      await db.outbox.bulkPut(stale)
    }
    await setMeta(HOMES_MIGRATED_KEY, true)
  }

  async function sendToRemote(op: OutboxOp) {
    const airspace = requireAirspace()
    const ref = sharedRefOf(op.target)
    if (ref) {
      const backend = sharedBackend()
      if (!backend) throw new Error('Shared lists are not available.')
      const key = sharedHome(ref)
      if (!ensuredSpaces.has(key)) {
        await backend.ensure(ref)
        ensuredSpaces.add(key)
      }
      const value = op.op === 'put' ? op.value : { ...(op.value as object), deletedAt: op.queuedAt }
      await backend.put(ref, op.collection, op.rkey, value)
      return
    }
    const root = op.target === 'vault' ? airspace.vault : airspace
    const collection = root[op.collection] as unknown as {
      get: (rkey: string) => Promise<{ value: unknown } | null>
      put: (rkey: string, value: never) => Promise<unknown>
      delete: (rkey: string) => Promise<unknown>
    }
    if (await isStale(op, collection)) return
    if (op.op === 'put') await collection.put(op.rkey, op.value as never)
    else await collection.delete(op.rkey).catch(() => undefined)
  }

  async function pass(): Promise<boolean> {
    let failed = false
    try {
      const db = getDb()
      const ops = (await db.outbox.toArray()).sort((a, b) => a.queuedAt.localeCompare(b.queuedAt))
      if (ops.some((o) => o.target === 'vault')) await requireAirspace().vault.manage.ensure()
      for (const op of ops) {
        try {
          await sendToRemote(op)
          await db.transaction('rw', db.outbox, tableFor(op.collection), db.lists, async () => {
            const latest = await db.outbox.get(op.key)
            if (latest?.queuedAt === op.queuedAt) await db.outbox.delete(op.key)
            if (op.op !== 'put') return
            const row = await tableFor(op.collection).get(op.rkey)
            if (!row) return
            const lists = new Map((await db.lists.toArray()).map((r) => [r.rkey, r]))
            if (targetFor(homeOf(op.collection, row, lists)) === op.target) {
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
    if (!online.value || !useAirspace()) return Promise.resolve()
    if (inflight) {
      rerun = true
      return inflight.then(() => (rerun ? flush() : (inflight ?? undefined)))
    }
    const current = run().finally(() => {
      if (inflight === current) inflight = null
    })
    inflight = current
    return current
  }

  async function reconcile() {
    const db = getDb()
    const defaultListRkey = await getMeta<string>(DEFAULT_LIST_KEY)
    await db.transaction('rw', db.lists, db.todos, db.rules, db.outbox, async () => {
      const allLists = await db.lists.toArray()
      const privateLists = allLists.filter((l) => !l.home || l.home === 'private')
      const keep = new Set(privateLists.map((l) => l.rkey))
      const [todos, rules] = await Promise.all([db.todos.toArray(), db.rules.toArray()])
      const plan = planMerge({
        lists: privateLists,
        todos: todos.filter((t) => keep.has(t.value.list)),
        rules: rules.filter((r) => keep.has(r.value.list)),
        defaultListRkey,
      })
      const now = stamp()

      async function remove(collection: CollectionName, rkey: string, synced: boolean) {
        await tableFor(collection).delete(rkey)
        const key = outboxKey('vault', collection, rkey)
        if (synced) await db.outbox.put({ key, op: 'delete', collection, rkey, target: 'vault', queuedAt: now })
        else await db.outbox.delete(key)
      }

      async function change(collection: CollectionName, rkey: string, patch: object) {
        const row = await tableFor(collection).get(rkey)
        if (!row) return
        const value = { ...(row.value as object), ...patch, updatedAt: now }
        await tableFor(collection).put({ ...row, value, synced: false })
        if (!canSyncTo('vault')) return
        await db.outbox.put({
          key: outboxKey('vault', collection, rkey),
          op: 'put',
          collection,
          rkey,
          target: 'vault',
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
    void flush()
  }

  async function applySource(home: Home, remote: Map<CollectionName, Map<string, unknown>>) {
    const db = getDb()
    await db.transaction('rw', db.lists, db.todos, db.rules, db.outbox, async () => {
      const queued = await queuedKeys()
      const lists = new Map((await db.lists.toArray()).map((row) => [row.rkey, row]))
      for (const [rkey, value] of remote.get('list') ?? []) {
        if (!lists.has(rkey)) lists.set(rkey, { rkey, value: value as ListValue, synced: true, home })
      }

      for (const collection of COLLECTIONS) {
        const table = tableFor(collection)
        const records = remote.get(collection) ?? new Map<string, unknown>()
        const local = new Map((await table.toArray()).map((row) => [row.rkey, row]))
        for (const [rkey, value] of records) {
          if (queued.has(`${collection}:${rkey}`)) continue
          const mine = local.get(rkey)
          const newer =
            !mine ||
            changedAt(value as { createdAt: string; updatedAt?: string }) >
              changedAt(mine.value as { createdAt: string; updatedAt?: string })
          if (collection === 'list') {
            const nextHome = isSharedHome(home) ? home : (mine?.home ?? home)
            if (newer || mine?.home !== nextHome) {
              await table.put({ rkey, value: newer ? value : mine!.value, synced: true, home: nextHome })
            } else if (!mine.synced) {
              await table.update(rkey, { synced: true })
            }
            continue
          }
          if (newer) await table.put({ rkey, value, synced: true })
          else if (!mine.synced) await table.update(rkey, { synced: true })
        }
        for (const row of local.values()) {
          if (!row.synced || records.has(row.rkey) || queued.has(`${collection}:${row.rkey}`)) continue
          if (homeOf(collection, row, lists) !== home) continue
          await table.delete(row.rkey)
        }
      }
    })
  }

  async function pullAirspace(target: 'vault' | 'public') {
    const airspace = requireAirspace()
    const root = target === 'vault' ? airspace.vault : airspace
    const remote = new Map<CollectionName, Map<string, unknown>>()
    for (const collection of COLLECTIONS) {
      const records = await (
        root[collection] as unknown as { list: () => Promise<{ rkey: string; value: unknown }[]> }
      ).list()
      const normalize = NORMALIZERS[collection]
      remote.set(collection, new Map(records.map((rec) => [rec.rkey, normalize(rec.value)])))
    }
    await applySource(target === 'vault' ? 'private' : 'public', remote)
  }

  async function pullShared(ref: SharedRef): Promise<'ok' | 'gone' | 'failed'> {
    const backend = sharedBackend()
    if (!backend) return 'failed'
    try {
      const merged = mergeSharedRecords(await backend.read(ref))
      const remote = new Map<CollectionName, Map<string, unknown>>(COLLECTIONS.map((c) => [c, new Map()]))
      for (const record of merged) {
        if (record.collection !== 'list' && (record.value as { list?: string }).list !== ref.skey) continue
        if (record.collection === 'list' && record.rkey !== ref.skey) continue
        remote.get(record.collection)!.set(record.rkey, record.value)
      }
      if (!remote.get('list')!.size) return 'gone'
      await applySource(sharedHome(ref), remote)
      return 'ok'
    } catch (err) {
      if (GONE_RE.test(String((err as Error)?.message ?? err))) return 'gone'
      console.error('[skytick] failed to pull shared list', err)
      return 'failed'
    }
  }

  async function forgetShared(home: Home) {
    const db = getDb()
    const ref = sharedRefOf(home)
    if (!ref) return
    await db.transaction('rw', db.lists, db.todos, db.rules, db.outbox, async () => {
      await db.lists.delete(ref.skey)
      await db.todos.bulkDelete((await db.todos.toArray()).filter((t) => t.value.list === ref.skey).map((t) => t.rkey))
      await db.rules.bulkDelete((await db.rules.toArray()).filter((r) => r.value.list === ref.skey).map((r) => r.rkey))
      const stale = (await db.outbox.toArray()).filter((op) => op.target === home).map((op) => op.key)
      await db.outbox.bulkDelete(stale)
    })
    await refreshPending()
  }

  async function pullAllShared() {
    const backend = sharedBackend()
    if (!backend) return
    const known = new Map<string, SharedRef>()
    for (const row of await getDb().lists.toArray()) {
      const ref = sharedRefOf(row.home)
      if (ref) known.set(sharedHome(ref), ref)
    }
    const discovered = new Set<string>()
    for (const ref of await backend.discover().catch(() => [])) {
      discovered.add(sharedHome(ref))
      known.set(sharedHome(ref), ref)
    }
    for (const [home, ref] of known) {
      const result = await pullShared(ref)
      if (result === 'gone' && !discovered.has(home)) await forgetShared(home as Home)
    }
  }

  async function pull(): Promise<boolean> {
    if (!online.value || !useAirspace()) return false
    try {
      if (vaultSupported.value !== false) await pullAirspace('vault')
      await pullAirspace('public')
      await pullAllShared()
      await reconcile()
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
    refreshPending,
    canSyncTo,
    enqueue,
    enqueueUnsynced,
    migrateHomes,
    flush,
    pull,
    pullShared,
    forgetShared,
  }
}

function homeOf(collection: CollectionName, row: Row<unknown>, lists: Map<string, Row<ListValue>>): Home {
  if (collection === 'list') return row.home ?? 'private'
  const list = lists.get((row.value as { list: string }).list)
  return list?.home ?? 'private'
}

async function isStale(
  op: OutboxOp,
  remote: { get: (rkey: string) => Promise<{ value: unknown } | null> },
): Promise<boolean> {
  // A row that still exists locally moved to another home, so its old copy always has to go.
  if (op.op === 'delete' && (await tableFor(op.collection).get(op.rkey))) return false
  const current = await remote.get(op.rkey).catch((err) => {
    if (err instanceof ValidationError) return null
    throw err
  })
  if (!current) return false
  const normalize = NORMALIZERS[op.collection]
  const queuedChange = op.op === 'put' ? changedAt(normalize(op.value)) : op.queuedAt
  return changedAt(normalize(current.value)) > queuedChange
}

async function queuedKeys(): Promise<Set<string>> {
  return new Set((await getDb().outbox.toArray()).map((op) => `${op.collection}:${op.rkey}`))
}
