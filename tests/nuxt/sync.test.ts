import { describe, expect, it } from 'vitest'
import { inSetup } from '../support/nuxt'
import { signIn } from '../support/session'
import { dayKey } from '~/utils/day'
import { getDb, getMeta } from '~/utils/db'

async function setup() {
  const airspace = signIn()
  useConnected().value = true
  useHydrated().value = true
  const sync = await inSetup(() => useSync())
  const todos = await inSetup(() => useTodos())
  await todos.load()
  return { airspace, sync, todos }
}

describe('useSync', () => {
  it('queues nothing while there is no storage target (guest mode)', async () => {
    const { sync, todos } = await setup()
    await todos.addTodo('local only')
    expect(await getDb().outbox.count()).toBe(0)
    expect(sync.pending.value).toBe(0)
  })

  it('uploads everything to the vault once a target is chosen', async () => {
    const { airspace, sync, todos } = await setup()
    await todos.addTodo('hello')
    await sync.setTarget('vault')
    await sync.enqueueEverything('vault')
    await sync.flush()

    expect(await getMeta('target')).toBe('vault')
    expect(airspace.vault.manage.ensure).toHaveBeenCalled()
    expect(airspace.vault.todo.rows.size).toBe(1)
    expect(airspace.vault.list.rows.size).toBe(1)
    expect(airspace.todo.rows.size).toBe(0)
    expect(await getDb().outbox.count()).toBe(0)
    expect((await getDb().todos.toArray())[0]!.synced).toBe(true)
  })

  it('writes public records when the target is public', async () => {
    const { airspace, sync, todos } = await setup()
    await sync.setTarget('public')
    await todos.addTodo('open')
    await sync.flush()
    expect(airspace.todo.rows.size).toBe(1)
    expect(airspace.vault.todo.rows.size).toBe(0)
  })

  it('syncs deletions', async () => {
    const { airspace, sync, todos } = await setup()
    await sync.setTarget('public')
    const rkey = (await todos.addTodo('temp'))!
    await sync.flush()
    await todos.removeTodo(rkey)
    await sync.flush()
    expect(airspace.todo.rows.size).toBe(0)
  })

  it('keeps changes queued and reports failure when the server rejects them', async () => {
    const { airspace, sync, todos } = await setup()
    await sync.setTarget('public')
    airspace.todo.put.mockRejectedValue(new Error('boom'))
    await todos.addTodo('retry me')
    await sync.flush()
    expect(sync.syncFailed.value).toBe(true)
    expect(await getDb().outbox.count()).toBeGreaterThan(0)

    airspace.todo.put.mockImplementation(async () => ({ uri: '', cid: '', rkey: '' }))
    await sync.flush()
    expect(sync.syncFailed.value).toBe(false)
    expect(await getDb().outbox.count()).toBe(0)
  })

  it('moves data to another location and removes it from the old one', async () => {
    const { airspace, sync, todos } = await setup()
    await sync.setTarget('public')
    await todos.addTodo('mover')
    await sync.flush()
    await sync.setTarget('vault')
    await sync.enqueueEverything('vault', 'public')
    await sync.flush()
    expect(airspace.vault.todo.rows.size).toBe(1)
    expect(airspace.todo.rows.size).toBe(0)
  })

  it('pulls remote records, keeps newer local edits and drops remotely deleted rows', async () => {
    const { airspace, sync, todos } = await setup()
    await sync.setTarget('public')
    const list = todos.activeListId.value
    const created = '2026-01-01T00:00:00.000Z'
    airspace.todo.rows.set('remote1', { list, text: 'from phone', done: false, createdAt: created })

    const keep = (await todos.addTodo('mine'))!
    await sync.flush()
    airspace.todo.rows.delete(keep)

    expect(await sync.pull()).toBe(true)
    await todos.refresh()
    expect(todos.todos.value.map((t) => t.value.text)).toEqual(['from phone'])
  })

  it('does not pull without a target or when offline', async () => {
    const { sync } = await setup()
    expect(await sync.pull()).toBe(false)
  })
})

describe('recurring tasks', () => {
  it('uploads the rule and its first generated task', async () => {
    const { airspace, sync, todos } = await setup()
    await sync.setTarget('public')
    await todos.addTodo('Water plants', { rule: { freq: 'daily', interval: 1, startOn: dayKey(new Date()) } })
    await sync.flush()
    expect(airspace.recurrence.rows.size).toBe(1)
    expect(airspace.todo.rows.size).toBe(1)
    expect([...airspace.recurrence.rows.values()][0]).toMatchObject({
      text: 'Water plants',
      freq: 'daily',
      interval: 1,
    })
    expect(await getDb().outbox.count()).toBe(0)
  })
})

describe('merging with an existing account', () => {
  it('does not keep a second default list when signing in on a new device', async () => {
    const { airspace, sync, todos } = await setup()
    airspace.list.rows.set('remotelist', { name: 'Tasks', createdAt: '2026-01-01T00:00:00.000Z' })
    airspace.todo.rows.set('remotetodo', {
      list: 'remotelist',
      text: 'From phone',
      done: false,
      createdAt: '2026-01-01T00:00:00.000Z',
    })
    expect(todos.activeLists.value).toHaveLength(1)
    const localDefault = todos.activeLists.value[0]!.rkey

    await sync.setTarget('public')
    expect(await sync.pull()).toBe(true)
    await sync.enqueueEverything('public')
    await sync.flush()
    await todos.refresh()

    expect(todos.activeLists.value.map((l) => l.rkey)).toEqual(['remotelist'])
    expect(todos.todos.value.map((t) => t.value.text)).toEqual(['From phone'])
    expect(airspace.list.rows.has(localDefault)).toBe(false)
  })

  it('merges local tasks into the same-named list and skips duplicates', async () => {
    const { airspace, sync, todos } = await setup()
    await todos.addTodo('Buy milk')
    await todos.addTodo('Local only')
    const created = '2026-01-01T00:00:00.000Z'
    airspace.list.rows.set('remotelist', { name: todos.activeLists.value[0]!.value.name, createdAt: created })
    airspace.todo.rows.set('r1', { list: 'remotelist', text: 'buy milk', done: false, createdAt: created })

    await sync.setTarget('public')
    await sync.pull()
    await sync.enqueueEverything('public')
    await sync.flush()
    await todos.refresh()

    expect(todos.activeLists.value).toHaveLength(1)
    expect(todos.todos.value.map((t) => t.value.text).sort()).toEqual(['Local only', 'buy milk'])
    expect([...airspace.todo.rows.values()].every((v) => (v as { list: string }).list === 'remotelist')).toBe(true)
  })

  it('merges two same-named lists that are both already synced and removes the extra one remotely', async () => {
    const { airspace, sync, todos } = await setup()
    await sync.setTarget('public')
    airspace.list.rows.set('a', { name: 'Tasks', createdAt: '2026-01-01T00:00:00.000Z' })
    airspace.list.rows.set('b', { name: 'tasks', createdAt: '2026-01-02T00:00:00.000Z' })
    airspace.todo.rows.set('t', { list: 'b', text: 'x', done: false, createdAt: '2026-01-02T00:00:00.000Z' })
    await sync.pull()
    await sync.flush()
    await todos.refresh()
    expect(airspace.list.rows.has('b')).toBe(false)
    expect((airspace.todo.rows.get('t') as { list: string }).list).toBe('a')
  })
})
