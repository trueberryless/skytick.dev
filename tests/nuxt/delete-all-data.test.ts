import { describe, expect, it, vi } from 'vitest'
import { DATA_DELETED_KEY } from '~/composables/useDeleteAllData'
import { rememberedIdentity, rememberIdentity } from '~/composables/useAirspace'
import { getDb } from '~/utils/db'
import { collections } from '~~/shared/atproto/collections'
import { signIn } from '../support/session'
import { createSharedNetwork } from '../support/shared'
import '../support/reset'

type Records = Record<string, string[]>

function listing(records: Records, pages = 1) {
  return vi.fn(async (input: URL) => {
    const params = new URL(String(input)).searchParams
    const rkeys = records[params.get('collection')!] ?? []
    const page = Number(params.get('cursor') ?? 0)
    const size = Math.ceil(rkeys.length / pages) || 1
    const slice = rkeys.slice(page * size, (page + 1) * size)
    return Response.json({
      records: slice.map((k) => ({ uri: `at://did:plc:me/${params.get('collection')}/${k}` })),
      cursor: page + 1 < pages ? String(page + 1) : undefined,
    })
  })
}

describe('useDeleteAllData', () => {
  it('deletes owned shared lists and leaves the ones it joined', async () => {
    signIn()
    vi.stubGlobal('fetch', listing({}))
    const network = createSharedNetwork()
    const other = network.connect('did:plc:other')
    await other.ensure({ authority: 'did:plc:other', skey: 'theirs' })
    await other.addMember({ authority: 'did:plc:other', skey: 'theirs' }, 'did:plc:me')
    const me = network.connect('did:plc:me')
    await me.ensure({ authority: 'did:plc:me', skey: 'mine' })
    await me.put({ authority: 'did:plc:other', skey: 'theirs' }, 'todo', 't', { text: 'x' })
    await getDb().lists.put({
      rkey: 'theirs',
      value: { name: 'Theirs', createdAt: new Date(0).toISOString() },
      synced: true,
      home: 'shared:did:plc:other/theirs',
    })

    await useDeleteAllData().deleteAll()

    expect(network.spaces.has('did:plc:me/mine')).toBe(false)
    expect(network.spaces.has('did:plc:other/theirs')).toBe(true)
    expect(network.recordsOf({ authority: 'did:plc:other', skey: 'theirs' }, 'did:plc:me').size).toBe(0)
  })

  it('deletes every record and the vault, then signs out', async () => {
    const airspace = signIn()
    const { list, todo, recurrence } = collections
    airspace.list.rows.set('l1', {})
    for (const rkey of ['t1', 't2', 't3']) airspace.todo.rows.set(rkey, {})
    airspace.recurrence.rows.set('r1', {})
    vi.stubGlobal(
      'fetch',
      listing({ [list.nsid]: ['l1'], [todo.nsid]: ['t1', 't2', 't3'], [recurrence.nsid]: ['r1'] }, 2),
    )
    await getDb().todos.put({ rkey: 't1', value: {} as never, synced: true })
    rememberIdentity({ did: 'did:plc:me', handle: 'me.test' })
    localStorage.setItem('skytick-accent', '#fff')
    localStorage.setItem('skytick-last-did', 'did:plc:me')

    const del = useDeleteAllData()
    await del.deleteAll()

    expect(airspace.vault.manage.delete).toHaveBeenCalledTimes(1)
    expect(airspace.batch).toHaveBeenCalledTimes(3)
    expect(airspace.todo.delete).toHaveBeenCalledTimes(3)
    expect(del.total.value).toBe(6)
    expect(del.done.value).toBe(6)
    expect(del.running.value).toBe(false)
    expect(await getDb().todos.count()).toBe(0)
    expect(localStorage.getItem('skytick-accent')).toBeNull()
    expect(localStorage.getItem('skytick-last-did')).toBeNull()
    expect(sessionStorage.getItem(DATA_DELETED_KEY)).toBe('1')
    expect(rememberedIdentity()).toBeNull()
  })

  it('deletes the list collection last', async () => {
    const airspace = signIn()
    const { list, todo } = collections
    airspace.list.rows.set('l1', {})
    airspace.todo.rows.set('t1', {})
    vi.stubGlobal('fetch', listing({ [list.nsid]: ['l1'], [todo.nsid]: ['t1'] }))
    const order: string[] = []
    airspace.list.delete.mockImplementation(async () => void order.push('list'))
    airspace.todo.delete.mockImplementation(async () => void order.push('todo'))
    await useDeleteAllData().deleteAll()
    expect(order).toEqual(['todo', 'list'])
  })

  it('skips a vault that does not exist or is unsupported and ignores concurrent runs', async () => {
    const airspace = signIn()
    airspace.vault.manage.exists.mockResolvedValue(false)
    vi.stubGlobal('fetch', listing({}))
    const del = useDeleteAllData()
    await Promise.all([del.deleteAll(), del.deleteAll()])
    expect(airspace.vault.manage.delete).not.toHaveBeenCalled()
    expect(airspace.identity).toHaveBeenCalledTimes(1)

    airspace.vault.manage.exists.mockResolvedValue(true)
    airspace.vault.supported.mockRejectedValue(new Error('no'))
    await del.deleteAll()
    expect(airspace.vault.manage.delete).not.toHaveBeenCalled()

    airspace.vault.supported.mockResolvedValue(true)
    airspace.vault.manage.exists.mockRejectedValue(new Error('no'))
    await del.deleteAll()
    expect(airspace.vault.manage.delete).not.toHaveBeenCalled()
  })

  it('retries a rate limited batch', async () => {
    const airspace = signIn()
    airspace.todo.rows.set('t1', {})
    vi.stubGlobal('fetch', listing({ [collections.todo.nsid]: ['t1'] }))
    airspace.todo.delete.mockRejectedValueOnce({ status: 429, headers: { 'retry-after': '0.001' } })
    await useDeleteAllData().deleteAll()
    expect(airspace.todo.delete).toHaveBeenCalledTimes(2)
  })

  it('stops with an error when the repository cannot be listed', async () => {
    signIn()
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('', { status: 500 })),
    )
    const del = useDeleteAllData()
    await expect(del.deleteAll()).rejects.toThrow('listRecords')
    expect(del.running.value).toBe(false)
  })

  it('requires a session', async () => {
    await expect(useDeleteAllData().deleteAll()).rejects.toThrow('not authenticated')
  })
})
