import { describe, expect, it } from 'vitest'
import { inSetup } from '../support/nuxt'
import { signIn } from '../support/session'
import { createSharedNetwork } from '../support/shared'
import { _setAirspace, useAuthUser } from '~/composables/useAirspace'
import { dayKey } from '~/utils/day'
import { getDb, setMeta } from '~/utils/db'
import { sharedHome } from '~/utils/home'
import { stamp } from '~/utils/records'

const CREATED = '2026-01-01T00:00:00.000Z'
const LATER = '2999-01-01T00:00:00.000Z'

async function setup(did = 'did:plc:me') {
  const airspace = signIn(did)
  useConnected().value = true
  useHydrated().value = true
  const sync = await inSetup(() => useSync())
  const todos = await inSetup(() => useTodos())
  await todos.load()
  return { airspace, sync, todos }
}

describe('useSync', () => {
  it('queues nothing while signed out', async () => {
    const todos = await inSetup(() => useTodos())
    await todos.load()
    await todos.addTodo('local only')
    expect(await getDb().outbox.count()).toBe(0)
  })

  it('stores new lists privately in the vault', async () => {
    const { airspace, sync, todos } = await setup()
    await todos.addTodo('hello')
    await sync.flush()

    expect(airspace.vault.manage.ensure).toHaveBeenCalled()
    expect(airspace.vault.todo.rows.size).toBe(1)
    expect(airspace.vault.list.rows.size).toBe(1)
    expect(airspace.todo.rows.size).toBe(0)
    expect(await getDb().outbox.count()).toBe(0)
    expect((await getDb().todos.toArray())[0]!.synced).toBe(true)
  })

  it('uploads tasks created before signing in', async () => {
    const todos = await inSetup(() => useTodos())
    await todos.load()
    await todos.addTodo('made as a guest')
    const airspace = signIn()
    useConnected().value = true
    useHydrated().value = true
    const sync = await inSetup(() => useSync())
    await sync.enqueueUnsynced()
    await sync.flush()
    expect([...airspace.vault.todo.rows.values()]).toMatchObject([{ text: 'made as a guest' }])
  })

  it('keeps private lists on the device when the PDS has no spaces', async () => {
    const { airspace, sync, todos } = await setup()
    useSpacesSupport().supported.value = false
    await todos.addTodo('stays here')
    await sync.flush()
    expect(airspace.vault.todo.rows.size).toBe(0)
    expect(await getDb().outbox.count()).toBe(0)

    await todos.setVisibility(todos.activeListId.value, 'public')
    await sync.flush()
    expect([...airspace.todo.rows.values()]).toMatchObject([{ text: 'stays here' }])
  })

  it('moves a list between private and public', async () => {
    const { airspace, sync, todos } = await setup()
    const list = todos.activeListId.value
    await todos.addTodo('mover')
    await todos.addRule('Daily', list, { freq: 'daily', interval: 1, startOn: dayKey(new Date()) })
    await sync.flush()

    await todos.setVisibility(list, 'public')
    await sync.flush()
    expect(airspace.list.rows.has(list)).toBe(true)
    expect(airspace.todo.rows.size).toBe(2)
    expect(airspace.recurrence.rows.size).toBe(1)
    expect(airspace.vault.list.rows.size).toBe(0)
    expect(airspace.vault.todo.rows.size).toBe(0)
    expect(todos.homeOfList(list)).toBe('public')

    await todos.setVisibility(list, 'private')
    await sync.flush()
    expect(airspace.vault.todo.rows.size).toBe(2)
    expect(airspace.todo.rows.size).toBe(0)
  })

  it('takes a task and its subtasks out of a public list again when moving them there is undone', async () => {
    const { airspace, sync, todos } = await setup()
    const { undo, redo } = await inSetup(() => useHistory())
    const home = todos.activeListId.value
    const secret = (await todos.addTodo('Secret plan', { listId: home }))!
    await todos.addTodo('Secret step', { listId: home, parent: secret })
    const shown = (await todos.addList('Shown'))!
    await todos.setVisibility(shown, 'public')
    await sync.flush()

    await todos.moveTodo(secret, shown)
    await sync.flush()
    expect([...airspace.todo.rows.values()].map((row) => (row as { text: string }).text).toSorted()).toEqual([
      'Secret plan',
      'Secret step',
    ])

    await undo()
    await sync.flush()
    expect(airspace.todo.rows.size).toBe(0)
    expect([...airspace.vault.todo.rows.values()].map((row) => (row as { text: string }).text).toSorted()).toEqual([
      'Secret plan',
      'Secret step',
    ])

    await redo()
    await sync.flush()
    expect(airspace.todo.rows.size).toBe(2)
    expect(airspace.vault.todo.rows.size).toBe(0)
  })

  it('syncs deletions', async () => {
    const { airspace, sync, todos } = await setup()
    const rkey = (await todos.addTodo('temp'))!
    await sync.flush()
    await todos.removeTodo(rkey)
    await sync.flush()
    expect(airspace.vault.todo.rows.size).toBe(0)
  })

  it('keeps changes queued and reports failure when the server rejects them', async () => {
    const { airspace, sync, todos } = await setup()
    airspace.vault.todo.put.mockRejectedValue(new Error('boom'))
    await todos.addTodo('retry me')
    await sync.flush()
    expect(sync.syncFailed.value).toBe(true)
    expect(sync.syncError.value).toContain('boom')
    expect(await getDb().outbox.count()).toBeGreaterThan(0)

    airspace.vault.todo.put.mockImplementation(async () => ({ uri: '', cid: '', rkey: '' }))
    await sync.flush()
    expect(sync.syncFailed.value).toBe(false)
    expect(await getDb().outbox.count()).toBe(0)
  })

  it('pulls remote records, keeps newer local edits and drops remotely deleted rows', async () => {
    const { airspace, sync, todos } = await setup()
    const list = todos.activeListId.value
    airspace.vault.todo.rows.set('remote1', { list, text: 'from phone', done: false, createdAt: CREATED })

    const keep = (await todos.addTodo('mine'))!
    await sync.flush()
    airspace.vault.todo.rows.delete(keep)

    expect(await sync.pull()).toBe(true)
    await todos.refresh()
    expect(todos.todos.value.map((t) => t.value.text)).toEqual(['from phone'])
  })

  it('does not delete private rows when pulling public records', async () => {
    const { airspace, sync, todos } = await setup()
    await todos.addTodo('private task')
    await sync.flush()
    airspace.list.rows.set('pub', { name: 'Wishlist', createdAt: CREATED })
    airspace.todo.rows.set('p1', { list: 'pub', text: 'Book', done: false, createdAt: CREATED })

    await sync.pull()
    await todos.refresh()
    expect(todos.todos.value.map((t) => t.value.text).sort()).toEqual(['Book', 'private task'])
    expect(todos.homeOfList('pub')).toBe('public')
  })

  it('does not pull while offline or signed out', async () => {
    const sync = await inSetup(() => useSync())
    expect(await sync.pull()).toBe(false)
  })

  it('reports a failed pull', async () => {
    const { airspace, sync } = await setup()
    airspace.vault.list.list.mockRejectedValue(new Error('down'))
    expect(await sync.pull()).toBe(false)
  })

  it('moves lists of an account that used public storage before', async () => {
    await setMeta('target', 'public')
    await getDb().lists.put({ rkey: 'old', value: { name: 'Old', createdAt: CREATED }, synced: true })
    await getDb().outbox.put({
      key: 'todo:t1',
      op: 'put',
      collection: 'todo',
      rkey: 't1',
      target: 'public',
      value: { list: 'old', text: 'x', done: false, createdAt: CREATED },
      queuedAt: CREATED,
    })
    const { todos } = await setup()
    expect(todos.homeOfList('old')).toBe('public')
    expect((await getDb().outbox.toArray()).map((op) => op.key)).toContain('public|todo:t1')
  })
})

describe.each(['private', 'public'] as const)('reconnecting with queued changes to a %s list', (visibility) => {
  async function setupOffline() {
    const { airspace, sync, todos } = await setup()
    const list = todos.activeListId.value
    await todos.setVisibility(list, visibility)
    const other = (await todos.addList('Other'))!
    await todos.setVisibility(other, visibility === 'private' ? 'public' : 'private')
    todos.setActiveList(list)
    const rkey = (await todos.addTodo('original'))!
    await sync.flush()
    window.dispatchEvent(new Event('offline'))
    const { rows } = (visibility === 'private' ? airspace.vault : airspace).todo

    function editElsewhere(updatedAt: string) {
      rows.set(rkey, { ...(rows.get(rkey) as object), text: 'from phone', updatedAt })
    }

    async function reconnect() {
      window.dispatchEvent(new Event('online'))
      await sync.flush()
      await sync.pull()
      await todos.refresh()
    }

    return { airspace, editElsewhere, list, other, reconnect, rkey, rows, sync, todos }
  }

  it('keeps a newer remote edit over an older queued edit', async () => {
    const { editElsewhere, reconnect, rkey, rows, todos } = await setupOffline()
    await todos.editTodo(rkey, 'from laptop')
    editElsewhere(LATER)
    await reconnect()

    expect(rows.get(rkey)).toMatchObject({ text: 'from phone' })
    expect(todos.todos.value.map((t) => t.value.text)).toEqual(['from phone'])
    expect(await getDb().outbox.count()).toBe(0)
  })

  it('keeps a newer remote edit over an older queued delete', async () => {
    const { editElsewhere, reconnect, rkey, rows, todos } = await setupOffline()
    await todos.removeTodo(rkey)
    editElsewhere(LATER)
    await reconnect()

    expect(rows.get(rkey)).toMatchObject({ text: 'from phone' })
    expect(todos.todos.value.map((t) => t.value.text)).toEqual(['from phone'])
    expect(await getDb().outbox.count()).toBe(0)
  })

  it('sends a queued edit that is newer than the remote one', async () => {
    const { editElsewhere, reconnect, rkey, rows, todos } = await setupOffline()
    editElsewhere(CREATED)
    await todos.editTodo(rkey, 'from laptop')
    await reconnect()

    expect(rows.get(rkey)).toMatchObject({ text: 'from laptop' })
    expect(todos.todos.value.map((t) => t.value.text)).toEqual(['from laptop'])
  })

  it('sends a queued delete that is newer than the remote edit', async () => {
    const { editElsewhere, reconnect, rkey, rows, todos } = await setupOffline()
    editElsewhere(CREATED)
    await todos.removeTodo(rkey)
    await reconnect()

    expect(rows.has(rkey)).toBe(false)
    expect(todos.todos.value).toEqual([])
  })

  it('keeps a delete queued while the remote record cannot be read', async () => {
    const { airspace, reconnect, rkey, rows, sync, todos } = await setupOffline()
    const { get } = (visibility === 'private' ? airspace.vault : airspace).todo
    get.mockRejectedValueOnce(new Error('down'))
    await todos.removeTodo(rkey)
    window.dispatchEvent(new Event('online'))
    await sync.flush()
    expect(await getDb().outbox.count()).toBe(1)
    expect(rows.has(rkey)).toBe(true)

    await reconnect()
    expect(rows.has(rkey)).toBe(false)
  })

  it('leaves no copy behind when the list moved elsewhere', async () => {
    const { editElsewhere, list, reconnect, rkey, rows, todos } = await setupOffline()
    await todos.setVisibility(list, visibility === 'private' ? 'public' : 'private')
    editElsewhere(LATER)
    await reconnect()

    expect(rows.has(rkey)).toBe(false)
    expect(todos.todos.value).toHaveLength(1)
  })

  it.each(['list', 'task'] as const)(
    'leaves no copy behind when a task is deleted after its %s moved',
    async (moved) => {
      const { editElsewhere, list, other, reconnect, rkey, rows, todos } = await setupOffline()
      if (moved === 'list') await todos.setVisibility(list, visibility === 'private' ? 'public' : 'private')
      else await todos.moveTodo(rkey, other)
      await todos.removeTodo(rkey)
      editElsewhere(LATER)
      await reconnect()

      expect(rows.has(rkey)).toBe(false)
      expect(todos.todos.value).toEqual([])
    },
  )
})

describe('recurring tasks', () => {
  it('uploads the rule and its first generated task', async () => {
    const { airspace, sync, todos } = await setup()
    await todos.addTodo('Water plants', { rule: { freq: 'daily', interval: 1, startOn: dayKey(new Date()) } })
    await sync.flush()
    expect(airspace.vault.recurrence.rows.size).toBe(1)
    expect(airspace.vault.todo.rows.size).toBe(1)
    expect([...airspace.vault.recurrence.rows.values()][0]).toMatchObject({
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
    airspace.vault.list.rows.set('remotelist', { name: 'Tasks', createdAt: CREATED })
    airspace.vault.todo.rows.set('remotetodo', {
      list: 'remotelist',
      text: 'From phone',
      done: false,
      createdAt: CREATED,
    })
    const localDefault = todos.activeLists.value[0]!.rkey
    await getDb().outbox.clear()
    await getDb().lists.update(localDefault, { synced: false })

    expect(await sync.pull()).toBe(true)
    await sync.flush()
    await todos.refresh()

    expect(todos.activeLists.value.map((l) => l.rkey)).toEqual(['remotelist'])
    expect(todos.todos.value.map((t) => t.value.text)).toEqual(['From phone'])
    expect(airspace.vault.list.rows.has(localDefault)).toBe(false)
  })

  it('merges two same-named private lists and removes the extra one remotely', async () => {
    const { airspace, sync, todos } = await setup()
    airspace.vault.list.rows.set('a', { name: 'Groceries', createdAt: CREATED })
    airspace.vault.list.rows.set('b', { name: 'groceries', createdAt: '2026-01-02T00:00:00.000Z' })
    airspace.vault.todo.rows.set('t', { list: 'b', text: 'x', done: false, createdAt: CREATED })
    await sync.pull()
    await sync.flush()
    await todos.refresh()
    expect(airspace.vault.list.rows.has('b')).toBe(false)
    expect((airspace.vault.todo.rows.get('t') as { list: string }).list).toBe('a')
  })
})

describe('shared lists', () => {
  async function sharedList() {
    const network = createSharedNetwork()
    network.connect('did:plc:me')
    const owner = await setup('did:plc:me')
    const list = owner.todos.activeListId.value
    await owner.todos.addTodo('Milk')
    await owner.sync.flush()
    await owner.todos.setVisibility(list, 'shared')
    await owner.sync.flush()
    const ref = { authority: 'did:plc:me', skey: list }
    return { network, owner, list, ref }
  }

  async function switchTo(network: ReturnType<typeof createSharedNetwork>, did: string) {
    clearNuxtState()
    await getDb().delete()
    await getDb().open()
    network.connect(did)
    return setup(did)
  }

  it('creates a space, moves the list into it and removes the private copy', async () => {
    const { network, owner, list, ref } = await sharedList()
    expect(owner.todos.homeOfList(list)).toBe(sharedHome(ref))
    expect(network.spaces.has(`did:plc:me/${list}`)).toBe(true)
    expect([...network.recordsOf(ref, 'did:plc:me').values()].map((r) => r.collection).sort()).toEqual(['list', 'todo'])
    expect(owner.airspace.vault.list.rows.size).toBe(0)
    expect(owner.airspace.vault.todo.rows.size).toBe(0)
  })

  it('lets an invited member join, edit and delete, with the newest change winning', async () => {
    const { network, list, ref } = await sharedList()
    const outsider = await switchTo(network, 'did:plc:friend')
    expect(await outsider.todos.joinShared(ref)).toBe('denied')

    const ownerBackend = network.connect('did:plc:me')
    await ownerBackend.addMember(ref, 'did:plc:friend')
    const friend = await switchTo(network, 'did:plc:friend')
    expect(await friend.todos.joinShared(ref)).toBe('joined')
    expect(friend.todos.activeListId.value).toBe(list)
    const milk = friend.todos.todos.value.find((t) => t.value.text === 'Milk')!
    await friend.todos.toggleTodo(milk.rkey)
    const eggs = (await friend.todos.addTodo('Eggs', { listId: list }))!
    await friend.sync.flush()
    await friend.todos.removeTodo(eggs)
    await friend.sync.flush()

    const back = await switchTo(network, 'did:plc:me')
    expect(await back.sync.pull()).toBe(true)
    await back.todos.refresh()
    const texts = back.todos.todos.value.map((t) => [t.value.text, t.value.done])
    expect(texts).toEqual([['Milk', true]])
    expect(back.todos.homeOfList(list)).toBe(sharedHome(ref))
  })

  it.each(['edit', 'delete'] as const)(
    'keeps a newer change from another device of the same account over an older queued %s',
    async (change) => {
      const { network, owner, list, ref } = await sharedList()
      const { rkey } = owner.todos.todos.value.find((t) => t.value.text === 'Milk')!
      window.dispatchEvent(new Event('offline'))
      if (change === 'edit') await owner.todos.editTodo(rkey, 'from laptop')
      else await owner.todos.removeTodo(rkey)
      const phone = { list, text: 'from phone', done: false, createdAt: CREATED, updatedAt: LATER }
      await network.connect('did:plc:me').put(ref, 'todo', rkey, phone)
      window.dispatchEvent(new Event('online'))
      await owner.sync.flush()
      await owner.sync.pull()
      await owner.todos.refresh()

      expect(network.recordsOf(ref, 'did:plc:me').get(`todo:${rkey}`)!.value).toEqual(phone)
      expect(owner.todos.todos.value.map((t) => t.value.text)).toEqual(['from phone'])
      expect(await getDb().outbox.count()).toBe(0)
    },
  )

  it("lets a delete win over another member's older edit", async () => {
    const { network, owner, ref } = await sharedList()
    const { rkey, value } = owner.todos.todos.value.find((t) => t.value.text === 'Milk')!
    await network.connect('did:plc:me').addMember(ref, 'did:plc:friend')
    const updatedAt = stamp()
    await network.connect('did:plc:friend').put(ref, 'todo', rkey, { ...value, text: 'Oat milk', updatedAt })
    network.connect('did:plc:me')
    await owner.todos.removeTodo(rkey)
    await owner.sync.flush()
    await owner.sync.pull()
    await owner.todos.refresh()

    expect(owner.todos.todos.value).toEqual([])
  })

  it('forgets a list after the owner deletes it', async () => {
    const { network, list, ref } = await sharedList()
    await network.connect('did:plc:me').addMember(ref, 'did:plc:friend')
    const friend = await switchTo(network, 'did:plc:friend')
    await friend.todos.joinShared(ref)
    expect(friend.todos.lists.value.some((l) => l.rkey === list)).toBe(true)

    network.spaces.delete(`did:plc:me/${list}`)
    await friend.sync.pull()
    await friend.todos.refresh()
    expect(friend.todos.lists.value.some((l) => l.rkey === list)).toBe(false)
  })

  it('deletes the space when the owner deletes the list', async () => {
    const { network, owner, list } = await sharedList()
    await owner.todos.addList('Second')
    await owner.todos.removeList(list)
    expect(network.spaces.has(`did:plc:me/${list}`)).toBe(false)
    expect(owner.todos.lists.value.some((l) => l.rkey === list)).toBe(false)
  })

  it("clears only the member's own copy when they leave", async () => {
    const { network, list, ref } = await sharedList()
    await network.connect('did:plc:me').addMember(ref, 'did:plc:friend')
    const friend = await switchTo(network, 'did:plc:friend')
    await friend.todos.joinShared(ref)
    await friend.sync.flush()
    expect(network.recordsOf(ref, 'did:plc:friend').size).toBe(1)

    await friend.todos.removeList(list)
    expect(network.recordsOf(ref, 'did:plc:friend').size).toBe(0)
    expect(network.recordsOf(ref, 'did:plc:me').size).toBe(2)
    expect(friend.todos.lists.value.some((l) => l.rkey === list)).toBe(false)
  })

  it('turns a shared list private again and deletes the space', async () => {
    const { network, owner, list, ref } = await sharedList()
    await owner.todos.setVisibility(list, 'private')
    await owner.sync.flush()
    expect(network.spaces.has(`${ref.authority}/${ref.skey}`)).toBe(false)
    expect(owner.airspace.vault.todo.rows.size).toBe(1)
    expect(owner.todos.homeOfList(list)).toBe('private')
  })

  it('does not change visibility without an account', async () => {
    const { owner, list } = await sharedList()
    useAuthUser().value = null
    _setAirspace(null)
    await owner.todos.setVisibility(list, 'public')
    expect(owner.todos.homeOfList(list)).not.toBe('public')
  })
})
