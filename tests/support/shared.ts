import { vi } from 'vitest'
import type { CollectionName } from '~/utils/records'
import type { SharedBackend, SharedRecord, SharedRef } from '~/utils/shared-backend'
import { _setSharedBackend } from '~/utils/shared-backend'

interface FakeSpace {
  authority: string
  members: Map<string, { write: boolean }>
  repos: Map<string, Map<string, { collection: CollectionName; value: unknown }>>
}

export function createSharedNetwork() {
  const spaces = new Map<string, FakeSpace>()
  const key = ({ authority, skey }: SharedRef) => `${authority}/${skey}`

  function require(ref: SharedRef, viewer: string): FakeSpace {
    const space = spaces.get(key(ref))
    if (!space || (space.authority !== viewer && !space.members.has(viewer))) throw new Error('SpaceNotFound')
    return space
  }

  function backendFor(viewer: string) {
    const backend: SharedBackend = {
      addMember: vi.fn(async (ref, did) => {
        const space = require(ref, viewer)
        if (space.authority !== viewer) throw new Error('Forbidden')
        space.members.set(did, { write: true })
      }),
      destroy: vi.fn(async (ref) => {
        const space = require(ref, viewer)
        if (space.authority !== viewer) throw new Error('Forbidden')
        spaces.delete(key(ref))
      }),
      discover: vi.fn(async () =>
        [...spaces.entries()]
          .filter(([, space]) => space.authority === viewer || space.repos.has(viewer))
          .map(([id]) => {
            const slash = id.lastIndexOf('/')
            return { authority: id.slice(0, slash), skey: id.slice(slash + 1) }
          }),
      ),
      ensure: vi.fn(async (ref) => {
        if (ref.authority !== viewer || spaces.has(key(ref))) return
        spaces.set(key(ref), { authority: viewer, members: new Map(), repos: new Map() })
      }),
      get: vi.fn(async (ref, collection, rkey) => {
        const record = require(ref, viewer).repos.get(viewer)?.get(`${collection}:${rkey}`)
        return record ? { value: structuredClone(record.value) } : null
      }),
      leave: vi.fn(async (ref) => {
        require(ref, viewer).repos.delete(viewer)
      }),
      members: vi.fn(async (ref) => {
        const space = require(ref, viewer)
        return [...space.members.entries()].map(([did, { write }]) => ({ did, write }))
      }),
      put: vi.fn(async (ref, collection, rkey, value) => {
        const space = require(ref, viewer)
        const repo = space.repos.get(viewer) ?? new Map()
        repo.set(`${collection}:${rkey}`, { collection, value: structuredClone(value) })
        space.repos.set(viewer, repo)
      }),
      read: vi.fn(async (ref) => {
        const space = require(ref, viewer)
        const out: SharedRecord[] = []
        for (const [repo, records] of space.repos) {
          for (const [id, { collection, value }] of records) {
            out.push({ collection, repo, rkey: id.slice(id.indexOf(':') + 1), value: structuredClone(value) })
          }
        }
        return out
      }),
      removeMember: vi.fn(async (ref, did) => {
        require(ref, viewer).members.delete(did)
      }),
    }
    return backend
  }

  function connect(viewer: string) {
    const backend = backendFor(viewer)
    _setSharedBackend(backend)
    return backend
  }

  function recordsOf(ref: SharedRef, repo: string) {
    return spaces.get(key(ref))?.repos.get(repo) ?? new Map()
  }

  return { spaces, connect, recordsOf }
}
