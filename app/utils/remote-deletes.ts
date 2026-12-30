import { ValidationError } from 'airspace'
import type { OutboxOp } from '~/utils/db'
import { chunks, retryAfterMs } from '~/utils/ratelimit'
import type { CollectionName } from '~/utils/records'
import { changedAt, NORMALIZERS } from '~/utils/records'

export const DELETE_BATCH_SIZE = 200
const BATCH_SHRINK_FACTOR = 8
const REJECTED_STATUSES = new Set<unknown>([400, 404, 413, 500])

export interface RemotePage {
  cursor?: string
  records: { rkey: string; value: unknown }[]
}

export interface RemoteDelete {
  exists: boolean
  op: OutboxOp
}

export interface RemoteRepo {
  deleteMany: (deletes: RemoteDelete[]) => Promise<unknown>
  get: (collection: CollectionName, rkey: string) => Promise<{ value: unknown } | null>
  hidesInvalidRecords: boolean
  keepsDeletedCopies: boolean
  page: (collection: CollectionName, cursor?: string) => Promise<RemotePage>
}

export interface DeleteHandlers {
  sendOne: (op: OutboxOp) => Promise<void>
  settle: (ops: OutboxOp[]) => Promise<void>
}

export function groupDeletes(ops: readonly OutboxOp[]): OutboxOp[][] {
  const groups: OutboxOp[][] = []
  for (const op of ops) {
    const group = groups.at(-1)
    const last = group?.at(-1)
    if (op.op === 'delete' && last?.op === 'delete' && last.target === op.target) group!.push(op)
    else groups.push([op])
  }
  return groups
}

export function isOutdated(op: OutboxOp, current: unknown): boolean {
  if (op.moved) return false
  const normalize = NORMALIZERS[op.collection]
  const queuedChange = op.op === 'put' ? changedAt(normalize(op.value)) : op.queuedAt
  return changedAt(normalize(current)) > queuedChange
}

export function isMissing(err: unknown): boolean {
  const { error, status } = (err ?? {}) as { error?: unknown; status?: unknown }
  return status === 404 || error === 'RecordNotFound'
}

export async function sendDeletes(
  repo: RemoteRepo,
  ops: OutboxOp[],
  handlers: DeleteHandlers,
  size = DELETE_BATCH_SIZE,
): Promise<void> {
  const ready: RemoteDelete[] = []
  const rejected: OutboxOp[] = []
  const errors: unknown[] = []

  async function send(batch: RemoteDelete[]) {
    const sent = batch.map(({ op }) => op)
    try {
      await repo.deleteMany(batch)
    } catch (err) {
      if (!isRejected(err)) throw err
      rejected.push(...sent)
      return
    }
    await handlers.settle(sent)
  }

  for await (const { deletes, failures, settled } of readDeletes(repo, ops)) {
    errors.push(...failures)
    if (settled.length) await handlers.settle(settled)
    ready.push(...deletes)
    while (ready.length >= size) await send(ready.splice(0, size))
  }
  if (ready.length) await send(ready)
  if (rejected.length) {
    const smaller = Math.ceil(size / BATCH_SHRINK_FACTOR)
    if (smaller > 1) await sendDeletes(repo, rejected, handlers, smaller)
    else await sendEach(rejected, handlers)
  }
  if (errors.length) throw errors[0]
}

async function sendEach(ops: OutboxOp[], { sendOne }: DeleteHandlers) {
  const errors: unknown[] = []
  for (const op of ops) {
    try {
      await sendOne(op)
    } catch (err) {
      if (retryAfterMs(err) !== null) throw err
      errors.push(err)
    }
  }
  if (errors.length) throw errors[0]
}

async function* readDeletes(repo: RemoteRepo, ops: OutboxOp[]): AsyncGenerator<ReadDeletes> {
  for (const collection of new Set(ops.map((op) => op.collection))) {
    const unread = new Map(ops.filter((op) => op.collection === collection).map((op) => [op.rkey, op]))
    let cursor: string | undefined
    let complete = false
    for (let pages = 0; !complete && unread.size > pages + 1; pages++) {
      const page = await readPage(repo, collection, cursor)
      if (!page) break
      const found: ReadRecord[] = []
      for (const record of page.records) {
        const op = unread.get(record.rkey)
        if (!op) continue
        unread.delete(record.rkey)
        found.push({ exists: true, op, outdated: isOutdated(op, record.value) })
      }
      yield sortDeletes(repo, found)
      cursor = page.cursor
      complete = !cursor
    }
    for (const rest of chunks([...unread.values()])) {
      const isListingEnough = complete && !repo.hidesInvalidRecords
      if (isListingEnough) {
        yield sortDeletes(
          repo,
          rest.map((op) => ({ exists: false, op, outdated: false })),
        )
        continue
      }
      const { failures, records } = await readRecords(repo, rest)
      yield { ...sortDeletes(repo, records), failures }
    }
  }
}

async function readPage(repo: RemoteRepo, collection: CollectionName, cursor?: string): Promise<RemotePage | null> {
  try {
    return await repo.page(collection, cursor)
  } catch (err) {
    if (err instanceof ValidationError || isRejected(err)) return null
    throw err
  }
}

async function readRecords(repo: RemoteRepo, ops: OutboxOp[]) {
  const results = await Promise.allSettled(ops.map((op) => readRecord(repo, op)))
  const records = results.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []))
  const failures = results.flatMap((result) => (result.status === 'rejected' ? [result.reason as unknown] : []))
  const rateLimit = failures.find((err) => retryAfterMs(err) !== null)
  if (rateLimit) throw rateLimit
  return { failures, records }
}

async function readRecord(repo: RemoteRepo, op: OutboxOp): Promise<ReadRecord> {
  try {
    const record = await repo.get(op.collection, op.rkey)
    return { exists: Boolean(record), op, outdated: Boolean(record && isOutdated(op, record.value)) }
  } catch (err) {
    if (err instanceof ValidationError) return { exists: true, op, outdated: false }
    throw err
  }
}

function sortDeletes(repo: RemoteRepo, records: ReadRecord[]): ReadDeletes {
  const deletes: RemoteDelete[] = []
  const settled: OutboxOp[] = []
  for (const { exists, op, outdated } of records) {
    if (outdated || (!exists && !repo.keepsDeletedCopies)) settled.push(op)
    else deletes.push({ exists, op })
  }
  return { deletes, failures: [], settled }
}

function isRejected(err: unknown): boolean {
  return retryAfterMs(err) === null && REJECTED_STATUSES.has((err as { status?: unknown } | null)?.status)
}

interface ReadRecord {
  exists: boolean
  op: OutboxOp
  outdated: boolean
}

interface ReadDeletes {
  deletes: RemoteDelete[]
  failures: unknown[]
  settled: OutboxOp[]
}
