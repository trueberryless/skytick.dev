import { ValidationError } from 'airspace'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { rejection } from '../support/airspace'
import { inSetup } from '../support/nuxt'
import { signIn } from '../support/session'
import { createSharedNetwork } from '../support/shared'
import { _setAirspace } from '~/composables/useAirspace'
import { _resetSyncState } from '~/composables/useSync'
import { getDb } from '~/utils/db'
import type { TodoValue } from '~/utils/records'
import { _setSharedBackend } from '~/utils/shared-backend'

const CREATED = '2026-01-01T00:00:00.000Z'
const LATER = '2999-01-01T00:00:00.000Z'

async function setup(visibility: 'private' | 'public' | 'shared' = 'private') {
  const airspace = signIn()
  useConnected().value = true
  useHydrated().value = true
  const sync = await inSetup(() => useSync())
  const todos = await inSetup(() => useTodos())
  await todos.load()
  const list = todos.activeListId.value
  await todos.setVisibility(list, visibility)
  await sync.flush()
  const repo = visibility === 'private' ? airspace.vault : airspace

  async function addDone(count: number, overrides: Partial<TodoValue> = {}, prefix = 't') {
    const rows = Array.from({ length: count }, (_, order) => ({
      rkey: `${prefix}${String(order).padStart(5, '0')}`,
      synced: true,
      value: { list, text: `${prefix} ${order}`, done: true, order, createdAt: CREATED, ...overrides },
    }))
    for (const { rkey, value } of rows) repo.todo.rows.set(rkey, value)
    await getDb().todos.bulkPut(rows)
    await todos.refresh()
    vi.clearAllMocks()
    return rows
  }

  function countRequests() {
    const { batch, todo } = repo
    return [todo.get, todo.page, batch].reduce((sum, { mock }) => sum + mock.calls.length, 0)
  }

  return { addDone, airspace, countRequests, list, repo, sync, todos }
}

function goOffline() {
  window.dispatchEvent(new Event('offline'))
}

function goOnline() {
  window.dispatchEvent(new Event('online'))
}

afterEach(() => {
  vi.useRealTimers()
  goOnline()
})

describe.each(['private', 'public'] as const)('clearing completed tasks of a %s list', (visibility) => {
  it.each([
    { count: 100, requests: 2 },
    { count: 1000, requests: 15 },
  ])('deletes $count records in $requests requests', async ({ count, requests }) => {
    const { addDone, countRequests, list, repo, sync, todos } = await setup(visibility)
    await addDone(count)
    await todos.clearDone(list)
    await sync.flush()

    expect(repo.todo.rows.size).toBe(0)
    expect(countRequests()).toBe(requests)
    expect(await getDb().outbox.count()).toBe(0)
    expect(sync.syncFailed.value).toBe(false)
  })

  it('keeps open tasks and takes the subtasks of completed ones along', async () => {
    const { addDone, list, repo, sync, todos } = await setup(visibility)
    await addDone(3)
    await addDone(2, { done: false, parent: 't00000' }, 'child')
    await addDone(2, { done: false }, 'open')
    await todos.clearDone(list)
    await sync.flush()

    expect([...repo.todo.rows.keys()]).toEqual(['open00000', 'open00001'])
    expect(todos.todos.value.map((x) => x.rkey).toSorted()).toEqual(['open00000', 'open00001'])
  })

  it('finishes when some records are already gone', async () => {
    const { addDone, list, repo, sync, todos } = await setup(visibility)
    await addDone(150)
    for (const rkey of ['t00000', 't00070', 't00149']) repo.todo.rows.delete(rkey)
    await todos.clearDone(list)
    await sync.flush()

    expect(repo.todo.rows.size).toBe(0)
    expect(await getDb().outbox.count()).toBe(0)
  })

  it('keeps a task that was changed later on another device', async () => {
    const { addDone, list, repo, sync, todos } = await setup(visibility)
    const [first] = await addDone(150)
    goOffline()
    await todos.clearDone(list)
    repo.todo.rows.set(first!.rkey, { ...first!.value, done: false, text: 'from phone', updatedAt: LATER })
    goOnline()
    await sync.flush()
    await sync.pull()
    await todos.refresh()

    expect(todos.todos.value.map((x) => x.value.text)).toEqual(['from phone'])
    expect(await getDb().outbox.count()).toBe(0)
  })

  it('deletes the rest when a record disappears right before its batch', async () => {
    const { addDone, countRequests, list, repo, sync, todos } = await setup(visibility)
    await addDone(150)
    repo.batch.mockImplementationOnce(async () => {
      repo.todo.rows.delete('t00042')
      throw rejection(visibility === 'private' ? 400 : 500, 'Record not found: t00042')
    })
    await todos.clearDone(list)
    await sync.flush()

    expect(repo.todo.rows.size).toBe(0)
    expect(await getDb().outbox.count()).toBe(0)
    expect(countRequests()).toBeLessThan(20)
  })

  it('leaves only the record queued that the server refuses to delete', async () => {
    const { addDone, list, repo, sync, todos } = await setup(visibility)
    await addDone(150)
    repo.todo.delete.mockImplementation(async (rkey) => {
      if (rkey === 't00042') throw rejection(500, 'broken record')
      repo.todo.rows.delete(rkey)
    })
    const batch = repo.batch.getMockImplementation()!
    repo.batch.mockImplementation(async (build) => {
      const rkeys: string[] = []
      build(new Proxy({}, { get: () => ({ delete: (rkey: string) => rkeys.push(rkey) }) }) as never)
      if (rkeys.includes('t00042')) throw rejection(500, 'broken record')
      await batch(build)
    })
    await todos.clearDone(list)
    await sync.flush()

    expect([...repo.todo.rows.keys()]).toEqual(['t00042'])
    expect((await getDb().outbox.toArray()).map((op) => op.rkey)).toEqual(['t00042'])
    expect(sync.syncError.value).toContain('broken record')
  })

  it('stops at a rate limit, waits as told and then continues with the rest', async () => {
    const { addDone, list, repo, sync, todos } = await setup(visibility)
    await addDone(500)
    const batch = repo.batch.getMockImplementation()!
    repo.batch.mockImplementationOnce(batch).mockImplementationOnce(async () => {
      throw rejection(429, 'Rate Limit Exceeded', { 'retry-after': '120' })
    })
    const timers = vi.spyOn(globalThis, 'setTimeout')
    await todos.clearDone(list)
    await sync.flush()
    expect(repo.batch).toHaveBeenCalledTimes(2)
    expect(repo.todo.rows.size).toBe(300)
    expect(await getDb().outbox.count()).toBe(300)

    await sync.flush()
    expect(repo.batch).toHaveBeenCalledTimes(2)

    const [retry] = timers.mock.calls.find(([, delay]) => delay === 120_000)!
    timers.mockRestore()
    ;(retry as () => void)()
    await sync.flush()
    expect(repo.todo.rows.size).toBe(0)
    expect(repo.batch).toHaveBeenCalledTimes(4)
    expect(await getDb().outbox.count()).toBe(0)
    expect(sync.syncFailed.value).toBe(false)
  })

  it('continues with only the remaining tasks after the app was closed halfway', async () => {
    const { addDone, airspace, list, repo, sync, todos } = await setup(visibility)
    await addDone(500)
    const batch = repo.batch.getMockImplementation()!
    repo.batch.mockImplementationOnce(batch).mockImplementationOnce(async (build) => {
      await batch(build)
      goOffline()
      throw new TypeError('Failed to fetch')
    })
    await todos.clearDone(list)
    await sync.flush()
    expect(repo.todo.rows.size).toBe(100)
    expect(await getDb().outbox.count()).toBe(300)

    _resetSyncState()
    clearNuxtState()
    goOnline()
    signIn()
    _setAirspace(airspace as never)
    useConnected().value = true
    useHydrated().value = true
    const next = await inSetup(() => useSync())
    const nextTodos = await inSetup(() => useTodos())
    await nextTodos.load()
    expect(nextTodos.todos.value).toEqual([])
    repo.batch.mockClear()
    await next.flush()

    expect(repo.todo.rows.size).toBe(0)
    expect(repo.batch).toHaveBeenCalledTimes(1)
    expect(await getDb().outbox.count()).toBe(0)
  })

  it('clears offline and catches up when the connection is back', async () => {
    const { addDone, list, repo, sync, todos } = await setup(visibility)
    await addDone(250)
    goOffline()
    await todos.clearDone(list)
    expect(todos.todos.value).toEqual([])
    expect(sync.pending.value).toBe(250)
    expect(repo.todo.rows.size).toBe(250)

    goOnline()
    await sync.flush()
    expect(repo.todo.rows.size).toBe(0)
    expect(repo.batch).toHaveBeenCalledTimes(2)
    expect(sync.pending.value).toBe(0)
  })

  it('brings every task back with undo, before and after the deletion was sent', async () => {
    const { addDone, list, repo, sync, todos } = await setup(visibility)
    const history = await inSetup(() => useHistory())
    await addDone(30)
    goOffline()
    await todos.clearDone(list)
    await history.undo()
    goOnline()
    await sync.flush()
    expect(repo.batch).not.toHaveBeenCalled()
    expect(repo.todo.rows.size).toBe(30)

    await todos.clearDone(list)
    await sync.flush()
    expect(repo.todo.rows.size).toBe(0)
    await history.undo()
    await sync.flush()
    expect(repo.todo.rows.size).toBe(30)
    expect(todos.todos.value.every((x) => x.value.done)).toBe(true)
  })

  it('deletes records it cannot read', async () => {
    const { addDone, list, repo, sync, todos } = await setup(visibility)
    await addDone(20)
    const unreadable = new ValidationError('todo', Object.assign(new Error('invalid'), { issues: [] }) as never)
    if (visibility === 'private') repo.todo.page.mockRejectedValue(unreadable)
    else repo.todo.page.mockResolvedValue({ cursor: undefined, records: [] })
    repo.todo.get.mockRejectedValue(unreadable)
    await todos.clearDone(list)
    await sync.flush()
    expect(repo.todo.rows.size).toBe(0)
  })

  it('deletes the rest when one record cannot be looked up', async () => {
    const { addDone, list, repo, sync, todos } = await setup(visibility)
    await addDone(20)
    repo.todo.page.mockRejectedValue(rejection(500, 'broken listing'))
    const get = repo.todo.get.getMockImplementation()!
    repo.todo.get.mockImplementation(async (rkey) => {
      if (rkey === 't00003') throw rejection(502, 'broken lookup')
      return get(rkey)
    })
    await todos.clearDone(list)
    await sync.flush()

    expect([...repo.todo.rows.keys()]).toEqual(['t00003'])
    expect((await getDb().outbox.toArray()).map((op) => op.rkey)).toEqual(['t00003'])
    expect(sync.syncError.value).toContain('broken lookup')
  })

  it('stops looking up records at a rate limit', async () => {
    const { addDone, list, repo, sync, todos } = await setup(visibility)
    await addDone(30)
    repo.todo.page.mockRejectedValue(rejection(500, 'broken listing'))
    repo.todo.get
      .mockRejectedValueOnce(rejection(502, 'broken lookup'))
      .mockRejectedValueOnce(rejection(429, 'Rate Limit Exceeded'))
    await todos.clearDone(list)
    await sync.flush()

    expect(repo.todo.get).toHaveBeenCalledTimes(10)
    expect(repo.batch).not.toHaveBeenCalled()
    expect(await getDb().outbox.count()).toBe(30)
    expect(sync.syncError.value).toContain('Rate Limit Exceeded')
  })

  it('counts down in batches', async () => {
    const { addDone, list, sync, todos } = await setup(visibility)
    await addDone(500)
    const seen: number[] = []
    const stop = watch(sync.pending, (count) => seen.push(count), { flush: 'sync' })
    await todos.clearDone(list)
    await sync.flush()
    stop()
    expect(seen).toEqual([500, 300, 100, 0])
  })
})

describe('a single deletion', () => {
  it('stays queued when the server is rate limiting', async () => {
    const { addDone, repo, sync, todos } = await setup()
    const [row] = await addDone(1)
    repo.todo.delete.mockRejectedValueOnce(rejection(429, 'Rate Limit Exceeded'))
    await todos.removeTodo(row!.rkey)
    await sync.flush()
    expect(sync.syncFailed.value).toBe(true)
    expect(await getDb().outbox.count()).toBe(1)
  })

  it('counts as done when the record is already gone', async () => {
    const { addDone, repo, sync, todos } = await setup()
    const [row] = await addDone(1)
    repo.todo.delete.mockRejectedValueOnce(rejection(404, 'gone'))
    await todos.removeTodo(row!.rkey)
    await sync.flush()
    expect(sync.syncFailed.value).toBe(false)
    expect(await getDb().outbox.count()).toBe(0)
  })
})

describe('clearing completed repeating tasks', () => {
  it('keeps the rule and does not create the cleared occurrence again', async () => {
    const { airspace, list, sync, todos } = await setup()
    await todos.addRule('Water plants', list, { freq: 'daily', interval: 1, startOn: '2026-01-01' })
    await todos.addTodo('Other')
    for (const rkey of todos.todos.value.map((x) => x.rkey)) await todos.toggleTodo(rkey)
    await todos.clearDone(list)
    await sync.flush()
    await todos.runRecurrence()

    expect(todos.todos.value).toEqual([])
    expect(airspace.vault.todo.rows.size).toBe(0)
    expect(airspace.vault.recurrence.rows.size).toBe(1)
  })
})

describe('clearing completed tasks of a shared list', () => {
  it('marks all copies as deleted in batches, whoever created them', async () => {
    const network = createSharedNetwork()
    const mine = network.connect('did:plc:me')
    const { list, sync, todos } = await setup('shared')
    const ref = { authority: 'did:plc:me', skey: list }
    await mine.addMember(ref, 'did:plc:friend')
    const friend = network.connect('did:plc:friend')
    _setSharedBackend(mine)
    const value = { list, text: 'x', done: true, createdAt: CREATED }
    for (let i = 0; i < 300; i++) await (i % 2 ? mine : friend).put(ref, 'todo', `t${1000 + i}`, value)
    await sync.pull()
    await todos.refresh()
    expect(todos.todos.value).toHaveLength(300)

    vi.clearAllMocks()
    await todos.clearDone(list)
    await sync.flush()
    expect(mine.putMany).toHaveBeenCalledTimes(2)
    expect(mine.page).toHaveBeenCalledTimes(2)
    expect(mine.get).not.toHaveBeenCalled()
    expect(mine.put).not.toHaveBeenCalled()
    expect(await getDb().outbox.count()).toBe(0)

    await sync.pull()
    await todos.refresh()
    expect(todos.todos.value).toEqual([])
  })
})
