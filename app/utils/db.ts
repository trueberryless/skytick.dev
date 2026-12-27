import Dexie, { type Table } from 'dexie'
import type { Home, StorageTarget } from '~/utils/home'
import { clearReminders } from '~/utils/reminders'
import type { CollectionName, ListValue, RecurrenceValue, TodoValue } from '~/utils/records'

export type { StorageTarget } from '~/utils/home'

export interface Row<T> {
  rkey: string
  value: T
  synced: boolean
  home?: Home
}

export interface OutboxOp {
  key: string
  op: 'put' | 'delete'
  collection: CollectionName
  rkey: string
  target: StorageTarget
  moved?: boolean
  value?: unknown
  queuedAt: string
}

export interface MetaEntry {
  key: string
  value: unknown
}

class SkytickDB extends Dexie {
  lists!: Table<Row<ListValue>, string>
  todos!: Table<Row<TodoValue>, string>
  rules!: Table<Row<RecurrenceValue>, string>
  outbox!: Table<OutboxOp, string>
  meta!: Table<MetaEntry, string>

  constructor() {
    super('skytick')
    this.version(1).stores({
      lists: 'rkey',
      todos: 'rkey',
      rules: 'rkey',
      outbox: 'key',
      meta: 'key',
    })
  }
}

let _db: SkytickDB | null = null

export function getDb(): SkytickDB {
  if (!_db) _db = new SkytickDB()
  return _db
}

export function toPlain<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

export async function getMeta<T>(key: string): Promise<T | undefined> {
  try {
    return (await getDb().meta.get(key))?.value as T | undefined
  } catch {
    return undefined
  }
}

export async function setMeta(key: string, value: unknown): Promise<void> {
  try {
    await getDb().meta.put({ key, value: toPlain(value) })
  } catch (err) {
    console.error('[skytick] failed to cache', key, err)
  }
}

export async function clearLocalData(): Promise<void> {
  const db = getDb()
  await clearReminders()
  await Promise.all(db.tables.map((t) => t.clear()))
}

export function tableFor(collection: CollectionName) {
  const db = getDb()
  return (collection === 'list' ? db.lists : collection === 'todo' ? db.todos : db.rules) as Table<Row<unknown>, string>
}

export function outboxKey(target: StorageTarget, collection: CollectionName, rkey: string): string {
  return `${target}|${collection}:${rkey}`
}
