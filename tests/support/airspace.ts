import { vi } from 'vitest'

const NSIDS = {
  list: 'dev.skytick.list',
  todo: 'dev.skytick.todo',
  recurrence: 'dev.skytick.recurrence',
} as const

type Name = keyof typeof NSIDS

interface FakeRecord {
  uri: string
  cid: string
  rkey: string
  author: string
  value: unknown
}

let counter = 0

function fakeCollection(did: string, nsid: string) {
  const rows = new Map<string, unknown>()
  const record = (rkey: string): FakeRecord => ({
    uri: `at://${did}/${nsid}/${rkey}`,
    cid: `cid-${rkey}`,
    rkey,
    author: did,
    value: rows.get(rkey),
  })
  const write = async (rkey: string, value: unknown) => {
    rows.set(rkey, structuredClone(value))
    return { uri: `at://${did}/${nsid}/${rkey}`, cid: `cid-${rkey}`, rkey }
  }
  return {
    rows,
    list: vi.fn(async () => [...rows.keys()].map(record)),
    get: vi.fn(async (rkey: string) => (rows.has(rkey) ? record(rkey) : null)),
    create: vi.fn(async (value: unknown) => write(`r${++counter}`, value)),
    put: vi.fn(write),
    delete: vi.fn(async (rkey: string) => void rows.delete(rkey)),
  }
}

type Collection = ReturnType<typeof fakeCollection>

function fakeSingleton(did: string, nsid: string) {
  let value: unknown = null
  return {
    get value() {
      return value
    },
    set value(next: unknown) {
      value = next
    },
    get: vi.fn(async () => (value === null ? null : { uri: `at://${did}/${nsid}/self`, rkey: 'self', value })),
    put: vi.fn(async (next: unknown) => {
      value = structuredClone(next)
      return { uri: `at://${did}/${nsid}/self`, cid: 'cid-self', rkey: 'self' }
    }),
  }
}

type Builder = Record<
  Name,
  { create: (v: unknown) => void; put: (k: string, v: unknown) => void; delete: (k: string) => void }
>

function fakeBatch(targets: Record<Name, Collection>) {
  return vi.fn(async (fn: (b: Builder) => void) => {
    const ops: (() => Promise<unknown>)[] = []
    const builder = new Proxy(
      {},
      {
        get: (_, name: string) => ({
          create: (v: unknown) => ops.push(() => targets[name as Name].create(v)),
          put: (k: string, v: unknown) => ops.push(() => targets[name as Name].put(k, v)),
          delete: (k: string) => ops.push(() => targets[name as Name].delete(k)),
        }),
      },
    ) as Builder
    fn(builder)
    for (const op of ops) await op()
  })
}

export function createFakeAirspace(did = 'did:plc:me') {
  const cols = Object.fromEntries(
    Object.entries(NSIDS).map(([name, nsid]) => [name, fakeCollection(did, nsid)]),
  ) as Record<Name, Collection>
  const vaultCols = Object.fromEntries(
    Object.entries(NSIDS).map(([name, nsid]) => [name, fakeCollection(did, nsid)]),
  ) as Record<Name, Collection>

  const airspace = {
    ...cols,
    batch: fakeBatch(cols),
    vault: {
      ...vaultCols,
      preferences: fakeSingleton(did, 'dev.skytick.preferences'),
      supported: vi.fn(async () => true),
      batch: fakeBatch({ ...cols, ...vaultCols }),
      manage: {
        ensure: vi.fn(async () => undefined),
        exists: vi.fn(async () => true),
        delete: vi.fn(async () => undefined),
      },
    },
    identity: vi.fn(async () => ({ did, handle: 'me.test', service: 'https://pds.test' })),
  }
  return airspace
}

export type FakeAirspace = ReturnType<typeof createFakeAirspace>
