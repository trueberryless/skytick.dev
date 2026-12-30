import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createLexSpaceBackend } from '~/utils/lex-space'

const lex = vi.hoisted(() => {
  const space = {
    applyWrites: vi.fn(async (_build: () => unknown[]) => ({})),
    clearRecords: vi.fn(async () => ({})),
    getRecord: vi.fn(),
    listRecords: vi.fn(),
    putRecord: vi.fn(async () => ({})),
    writers: vi.fn(),
  }
  const policy = {
    members: vi.fn(async function* () {
      yield { did: 'did:plc:friend', read: true, write: true }
      yield { did: 'did:plc:reader', read: true, write: false }
    }),
    putMembers: vi.fn(async () => undefined),
    removeMembers: vi.fn(async () => undefined),
  }
  const manager = { deleteSpace: vi.fn(async () => undefined), getSpace: vi.fn(async () => ({})) }
  return {
    space,
    policy,
    manager,
    openSpace: vi.fn(() => space),
    createSpace: vi.fn(async () => space),
    managerOpen: vi.fn(async () => policy),
    listSpaces: vi.fn(),
  }
})

vi.mock('@atproto/lex-client', () => ({
  Client: class {
    agent = { did: 'did:plc:me' }
    did = 'did:plc:me'
  },
}))

vi.mock('@atproto/lex-schema', () => ({ l: { space: (key: string, type: string) => ({ key, type }) } }))

vi.mock('@atproto/lex-space', () => ({
  MemberspacePolicyManager: vi.fn(),
  SpaceClient: { openSpace: lex.openSpace, createSpace: lex.createSpace },
  SpaceManager: Object.assign(
    vi.fn(function () {
      return lex.manager
    }),
    { open: lex.managerOpen },
  ),
  listSpaces: lex.listSpaces,
  memberspace: { policy: { $build: (value: object) => ({ $type: 'com.atproto.memberspace.policy', ...value }) } },
}))

const OWN = { authority: 'did:plc:me', skey: '3own' }
const THEIRS = { authority: 'did:plc:owner', skey: '3theirs' }

beforeEach(() => vi.clearAllMocks())

describe('createLexSpaceBackend', () => {
  it('discovers shared lists across pages and ignores other space types', async () => {
    lex.listSpaces
      .mockResolvedValueOnce({
        spaces: [
          { space: 'at:space/did:plc:me/dev.skytick.shared/3own' },
          { space: 'at:space/did:plc:me/dev.skytick.vault/self' },
        ],
        cursor: 'next',
      })
      .mockResolvedValueOnce({ spaces: [{ space: 'at:space/did:plc:owner/dev.skytick.shared/3theirs' }] })
    const backend = await createLexSpaceBackend({} as never)
    expect(await backend.discover()).toEqual([OWN, THEIRS])
    expect(lex.listSpaces.mock.calls[1]![1]).toMatchObject({ cursor: 'next', spaceType: 'dev.skytick.shared' })
  })

  it('reads every writer, skips removed ones and unknown collections', async () => {
    lex.space.writers.mockImplementation(async function* () {
      yield { $type: 'com.atproto.space.defs#repoWrite', repo: 'did:plc:friend' }
      yield { $type: 'com.atproto.space.defs#repoRemoved', repo: 'did:plc:me' }
    })
    lex.space.listRecords.mockImplementation(async ({ repo }: { repo: string }) => {
      if (repo === 'did:plc:owner') throw new Error('RepoNotFound')
      return {
        body: {
          records: [
            { collection: 'dev.skytick.todo', rkey: 't1', value: { text: repo } },
            { collection: 'app.bsky.feed.post', rkey: 'p', value: {} },
          ],
        },
      }
    })
    const backend = await createLexSpaceBackend({} as never)
    expect(await backend.read(THEIRS)).toEqual([
      { collection: 'todo', repo: 'did:plc:friend', rkey: 't1', value: { text: 'did:plc:friend' } },
    ])
    expect(lex.openSpace).toHaveBeenCalledTimes(1)
    await backend.read(THEIRS)
    expect(lex.openSpace).toHaveBeenCalledTimes(1)
  })

  it("writes records into the user's own repo with their type", async () => {
    const backend = await createLexSpaceBackend({} as never)
    await backend.put(THEIRS, 'todo', 't1', { text: 'x' })
    expect(lex.space.putRecord).toHaveBeenCalledWith({ text: 'x', $type: 'dev.skytick.todo' }, 't1')
  })

  it("writes many records into the user's own repo in one request", async () => {
    const backend = await createLexSpaceBackend({} as never)
    await backend.putMany(THEIRS, [
      { collection: 'todo', exists: true, rkey: 't1', value: { text: 'mine' } },
      { collection: 'todo', exists: false, rkey: 't2', value: { text: 'theirs' } },
    ])
    expect(lex.space.applyWrites).toHaveBeenCalledTimes(1)
    const [build] = lex.space.applyWrites.mock.calls[0]!
    const collection = 'dev.skytick.todo'
    expect(build()).toEqual([
      {
        $type: 'com.atproto.space.applyWrites#update',
        collection,
        rkey: 't1',
        value: { $type: collection, text: 'mine' },
      },
      {
        $type: 'com.atproto.space.applyWrites#create',
        collection,
        rkey: 't2',
        value: { $type: collection, text: 'theirs' },
      },
    ])
  })

  it("pages through one collection of the user's own repo", async () => {
    const backend = await createLexSpaceBackend({} as never)
    const records = [{ cid: 'c', collection: 'dev.skytick.todo', rkey: 't1', value: { text: 'x' } }]
    lex.space.listRecords.mockResolvedValueOnce({ body: { cursor: 'next', records } })
    expect(await backend.page(THEIRS, 'todo', 'start')).toEqual({
      cursor: 'next',
      records: [{ rkey: 't1', value: { text: 'x' } }],
    })
    expect(lex.space.listRecords).toHaveBeenCalledWith({ collection: 'dev.skytick.todo', cursor: 'start', limit: 100 })

    lex.space.listRecords.mockRejectedValueOnce(Object.assign(new Error('missing'), { error: 'RepoNotFound' }))
    expect(await backend.page(THEIRS, 'todo')).toEqual({ records: [] })
    lex.space.listRecords.mockRejectedValueOnce(new Error('down'))
    await expect(backend.page(THEIRS, 'todo')).rejects.toThrow('down')
  })

  it("reads single records from the user's own repo", async () => {
    const backend = await createLexSpaceBackend({} as never)
    lex.space.getRecord.mockResolvedValueOnce({ body: { value: { text: 'x' } } })
    expect(await backend.get(THEIRS, 'todo', 't1')).toEqual({ value: { text: 'x' } })
    expect(lex.space.getRecord).toHaveBeenCalledWith('dev.skytick.todo', 't1')

    for (const error of ['RecordNotFound', 'RepoNotFound']) {
      lex.space.getRecord.mockRejectedValueOnce(Object.assign(new Error('missing'), { error }))
      expect(await backend.get(THEIRS, 'todo', 't1')).toBeNull()
    }
    lex.space.getRecord.mockRejectedValueOnce(new Error('down'))
    await expect(backend.get(THEIRS, 'todo', 't1')).rejects.toThrow('down')
  })

  it('creates a missing space only for lists the user owns', async () => {
    const backend = await createLexSpaceBackend({} as never)
    await backend.ensure(THEIRS)
    expect(lex.manager.getSpace).not.toHaveBeenCalled()
    await backend.ensure(OWN)
    expect(lex.createSpace).not.toHaveBeenCalled()
    lex.manager.getSpace.mockRejectedValueOnce(new Error('SpaceNotFound'))
    await backend.ensure(OWN)
    expect(lex.createSpace).toHaveBeenCalledWith(expect.anything(), expect.anything(), {
      policy: { $type: 'com.atproto.memberspace.policy' },
      skey: '3own',
    })
  })

  it('manages members, leaving and deleting', async () => {
    const backend = await createLexSpaceBackend({} as never)
    expect(await backend.members(OWN)).toEqual([
      { did: 'did:plc:friend', write: true },
      { did: 'did:plc:reader', write: false },
    ])
    await backend.addMember(OWN, 'did:plc:new')
    expect(lex.policy.putMembers).toHaveBeenCalledWith([{ did: 'did:plc:new', read: true, write: true }])
    await backend.removeMember(OWN, 'did:plc:new')
    expect(lex.policy.removeMembers).toHaveBeenCalledWith(['did:plc:new'])
    await backend.leave(THEIRS)
    expect(lex.space.clearRecords).toHaveBeenCalled()
    await backend.destroy(OWN)
    expect(lex.manager.deleteSpace).toHaveBeenCalled()
  })
})
