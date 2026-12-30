import type { AccountAgent, Agent } from '@atproto/lex-client'
import type { SharedBackend, SharedRecord, SharedRef } from '~/utils/shared-backend'
import { collectionForNsid, parseSpaceUri, SHARED_NSIDS, spaceUriFor } from '~/utils/shared-backend'
import { SHARED_SPACE_TYPE as SHARED_TYPE } from '~~/shared/atproto/collections'

const PAGE_LIMIT = 100
const MISSING_ERRORS = new Set<unknown>(['RecordNotFound', 'RepoNotFound'])

type LexSpace = typeof import('@atproto/lex-space')
type SpaceClient = InstanceType<LexSpace['SpaceClient']>

export async function createLexSpaceBackend(session: Agent): Promise<SharedBackend> {
  const [{ Client }, lexSpace, { l }] = await Promise.all([
    import('@atproto/lex-client'),
    import('@atproto/lex-space'),
    import('@atproto/lex-schema'),
  ])
  const { MemberspacePolicyManager, SpaceClient, SpaceManager, listSpaces, memberspace } = lexSpace
  const client = new Client(session)
  const agent = client.agent as AccountAgent
  const schema = { main: l.space('tid', SHARED_TYPE, []) }
  const opened = new Map<string, SpaceClient>()

  function open(ref: SharedRef): SpaceClient {
    const uri = spaceUriFor(SHARED_TYPE, ref)
    let space = opened.get(uri)
    if (!space) {
      space = SpaceClient.openSpace(schema, uri as never, { agent: agent })
      opened.set(uri, space)
    }
    return space
  }

  async function manager(ref: SharedRef) {
    return SpaceManager.open(agent, spaceUriFor(SHARED_TYPE, ref) as never, {
      policies: [MemberspacePolicyManager],
    })
  }

  async function readRepo(space: SpaceClient, repo: string): Promise<SharedRecord[]> {
    const out: SharedRecord[] = []
    let cursor: string | undefined
    do {
      const { body } = await space.listRecords({ repo: repo as never, limit: PAGE_LIMIT, cursor })
      for (const record of body.records) {
        const collection = collectionForNsid(record.collection)
        if (collection && record.value) out.push({ collection, repo, rkey: record.rkey, value: record.value })
      }
      cursor = body.records.length ? body.cursor : undefined
    } while (cursor)
    return out
  }

  return {
    async addMember(ref, did) {
      const policy = await manager(ref)
      await policy.putMembers([{ did: did as never, read: true, write: true }])
    },
    async destroy(ref) {
      await new SpaceManager(agent, spaceUriFor(SHARED_TYPE, ref) as never).deleteSpace()
      opened.delete(spaceUriFor(SHARED_TYPE, ref))
    },
    async discover() {
      const refs: SharedRef[] = []
      let cursor: string | undefined
      do {
        const page = await listSpaces(client, { spaceType: SHARED_TYPE as never, cursor })
        for (const view of page.spaces) {
          const ref = parseSpaceUri(view.space)
          if (ref?.type === SHARED_TYPE) refs.push({ authority: ref.authority, skey: ref.skey })
        }
        cursor = page.spaces.length ? page.cursor : undefined
      } while (cursor)
      return refs
    },
    async ensure(ref) {
      if (ref.authority !== client.did) return
      try {
        await new SpaceManager(agent, spaceUriFor(SHARED_TYPE, ref) as never).getSpace()
      } catch {
        await SpaceClient.createSpace(agent, schema, {
          policy: memberspace.policy.$build({}),
          skey: ref.skey as never,
        })
      }
    },
    async get(ref, collection, rkey) {
      try {
        const { body } = await open(ref).getRecord(SHARED_NSIDS[collection] as never, rkey)
        return { value: body.value }
      } catch (err) {
        if (MISSING_ERRORS.has((err as { error?: unknown }).error)) return null
        throw err
      }
    },
    async leave(ref) {
      await open(ref).clearRecords()
      opened.delete(spaceUriFor(SHARED_TYPE, ref))
    },
    async members(ref) {
      const policy = await manager(ref)
      const out = []
      for await (const member of policy.members()) out.push({ did: member.did, write: member.write !== false })
      return out
    },
    async page(ref, collection, cursor) {
      try {
        const { body } = await open(ref).listRecords({
          collection: SHARED_NSIDS[collection] as never,
          cursor,
          limit: PAGE_LIMIT,
        })
        return { cursor: body.cursor, records: body.records.map(({ rkey, value }) => ({ rkey, value })) }
      } catch (err) {
        if (MISSING_ERRORS.has((err as { error?: unknown }).error)) return { records: [] }
        throw err
      }
    },
    async put(ref, collection, rkey, value) {
      await open(ref).putRecord({ ...(value as object), $type: SHARED_NSIDS[collection] } as never, rkey)
    },
    async putMany(ref, writes) {
      await open(ref).applyWrites(() =>
        writes.map(({ collection, exists, rkey, value }) => ({
          $type: `com.atproto.space.applyWrites#${exists ? 'update' : 'create'}` as const,
          collection: SHARED_NSIDS[collection] as never,
          rkey,
          value: { ...(value as object), $type: SHARED_NSIDS[collection] } as never,
        })),
      )
    },
    async read(ref) {
      const space = open(ref)
      const repos = new Set<string>([ref.authority])
      if (client.did) repos.add(client.did)
      for await (const writer of space.writers()) {
        if (writer.$type === 'com.atproto.space.defs#repoRemoved') repos.delete(writer.repo)
        else repos.add(writer.repo)
      }
      const results = await Promise.all([...repos].map((repo) => readRepo(space, repo).catch(() => [])))
      return results.flat()
    },
    async removeMember(ref, did) {
      const policy = await manager(ref)
      await policy.removeMembers([did as never])
    },
  }
}
