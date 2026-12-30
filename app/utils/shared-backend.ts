import type { CollectionName } from '~/utils/records'

export interface SharedRef {
  authority: string
  skey: string
}

export interface SharedRecord {
  collection: CollectionName
  repo: string
  rkey: string
  value: unknown
}

export interface SharedWrite {
  collection: CollectionName
  exists: boolean
  rkey: string
  value: unknown
}

export interface SharedPage {
  cursor?: string
  records: { rkey: string; value: unknown }[]
}

export interface SharedMember {
  did: string
  write: boolean
}

export interface SharedBackend {
  addMember: (ref: SharedRef, did: string) => Promise<void>
  destroy: (ref: SharedRef) => Promise<void>
  discover: () => Promise<SharedRef[]>
  ensure: (ref: SharedRef) => Promise<void>
  get: (ref: SharedRef, collection: CollectionName, rkey: string) => Promise<{ value: unknown } | null>
  leave: (ref: SharedRef) => Promise<void>
  members: (ref: SharedRef) => Promise<SharedMember[]>
  page: (ref: SharedRef, collection: CollectionName, cursor?: string) => Promise<SharedPage>
  put: (ref: SharedRef, collection: CollectionName, rkey: string, value: unknown) => Promise<void>
  putMany: (ref: SharedRef, writes: SharedWrite[]) => Promise<void>
  read: (ref: SharedRef) => Promise<SharedRecord[]>
  removeMember: (ref: SharedRef, did: string) => Promise<void>
}

export const SHARED_NSIDS: Record<CollectionName, string> = {
  list: 'dev.skytick.list',
  recurrence: 'dev.skytick.recurrence',
  todo: 'dev.skytick.todo',
}

const SPACE_URI_RE = /^at:space\/([^/]+)\/([^/]+)\/([^/]+)/

export function parseSpaceUri(uri: string): (SharedRef & { type: string }) | null {
  const match = SPACE_URI_RE.exec(uri)
  if (!match) return null
  const [, authority, type, skey] = match
  return { authority: authority!, skey: skey!, type: type! }
}

export function spaceUriFor(type: string, { authority, skey }: SharedRef): string {
  return `at:space/${authority}/${type}/${skey}`
}

export function collectionForNsid(nsid: string): CollectionName | null {
  for (const [name, value] of Object.entries(SHARED_NSIDS)) if (value === nsid) return name as CollectionName
  return null
}

let _backend: SharedBackend | null = null

export function _setSharedBackend(backend: SharedBackend | null): void {
  _backend = backend
}

export function sharedBackend(): SharedBackend | null {
  return _backend
}
