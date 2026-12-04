import type { CollectionName } from '~/utils/records'
import { changedAt, NORMALIZERS } from '~/utils/records'
import type { SharedRecord } from '~/utils/shared-backend'

export interface MergedRecord {
  author: string
  collection: CollectionName
  rkey: string
  value: { createdAt: string; deletedAt?: string; updatedAt?: string }
}

export function mergeSharedRecords(records: readonly SharedRecord[]): MergedRecord[] {
  const winners = new Map<string, MergedRecord>()
  for (const { collection, repo, rkey, value } of records) {
    const normalized = NORMALIZERS[collection](value) as MergedRecord['value']
    const key = `${collection}:${rkey}`
    const current = winners.get(key)
    if (!current || isNewer(normalized, repo, current)) {
      winners.set(key, { author: repo, collection, rkey, value: normalized })
    }
  }
  return [...winners.values()].filter((record) => !record.value.deletedAt)
}

function isNewer(value: MergedRecord['value'], repo: string, current: MergedRecord): boolean {
  const a = changedAt(value)
  const b = changedAt(current.value)
  if (a !== b) return a > b
  if (Boolean(value.deletedAt) !== Boolean(current.value.deletedAt)) return Boolean(value.deletedAt)
  return repo > current.author
}
