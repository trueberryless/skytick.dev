import Dexie from 'dexie'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { inSetup } from '../support/nuxt'
import { signIn } from '../support/session'
import '../support/reset'
import { dayKey } from '~/utils/day'
import type { RuleInput } from '~/composables/useTodos'
import { STARRED_VIEW } from '~/composables/useTodos'
import { getDb } from '~/utils/db'

async function store() {
  const todos = await inSetup(() => useTodos())
  await todos.load()
  return todos
}

describe('useTodos', () => {
  it('creates a default list on first load', async () => {
    const { activeLists, activeListId } = await store()
    expect(activeLists.value).toHaveLength(1)
    expect(activeListId.value).toBe(activeLists.value[0]!.rkey)
  })

  it('stores only whole-number orders when reordering', async () => {
    const s = await store()
    for (const text of ['a', 'b', 'c', 'd']) await s.addTodo(text)
    const first = s.todos.value.find((t) => t.value.text === 'd')!.rkey
    await s.reorderTodo(first, 2)
    await s.reorderTodo(first, 1)
    await s.reorderTodo(first, 3)
    const stored = await getDb().todos.toArray()
    expect(stored.every((t) => Number.isInteger(t.value.order))).toBe(true)
  })

  it('repairs fractional orders from earlier versions on load', async () => {
    const s = await store()
    const list = s.activeListId.value
    const row = (text: string, order: number) => ({
      rkey: `t-${text}`,
      value: { list, text, done: false, order, createdAt: new Date(0).toISOString() },
      synced: true,
    })
    await getDb().todos.bulkPut([row('x', -2.5), row('y', 0), row('z', 4)])
    await s.refresh()
    const orders = s.todos.value.toSorted((a, b) => a.value.order! - b.value.order!)
    expect(orders.map((t) => t.value.text)).toEqual(['x', 'y', 'z'])
    expect(orders.every((t) => Number.isInteger(t.value.order))).toBe(true)
  })

  it('adds, edits, toggles and removes a task', async () => {
    const s = await store()
    const rkey = (await s.addTodo('  Buy   milk '))!
    expect(s.todos.value.map((t) => t.value.text)).toEqual(['Buy milk'])
    expect(s.created.value).toBe(1)

    await s.editTodo(rkey, 'Buy oat milk')
    expect(s.todos.value[0]!.value.text).toBe('Buy oat milk')

    await s.toggleTodo(rkey)
    expect(s.todos.value[0]!.value.done).toBe(true)
    expect(s.todos.value[0]!.value.doneAt).toBeTypeOf('string')
    await s.toggleTodo(rkey)
    expect(s.todos.value[0]!.value.doneAt).toBeUndefined()

    await s.removeTodo(rkey)
    expect(s.todos.value).toEqual([])
    expect(await getDb().todos.count()).toBe(0)
  })

  it('ignores empty input and puts new tasks on top', async () => {
    const s = await store()
    expect(await s.addTodo('   ')).toBeNull()
    await s.addTodo('first')
    await s.addTodo('second')
    const [a, b] = [...s.todos.value].sort((x, y) => (x.value.order ?? 0) - (y.value.order ?? 0))
    expect([a!.value.text, b!.value.text]).toEqual(['second', 'first'])
  })

  it('clears completed tasks of a list', async () => {
    const s = await store()
    const a = (await s.addTodo('a'))!
    await s.addTodo('b')
    await s.toggleTodo(a)
    await s.clearDone(s.activeListId.value)
    expect(s.todos.value.map((t) => t.value.text)).toEqual(['b'])
  })

  it('manages several lists and moves tasks between them', async () => {
    const s = await store()
    const first = s.activeListId.value
    const second = (await s.addList('Work'))!
    expect(s.activeListId.value).toBe(second)
    const rkey = (await s.addTodo('report'))!
    await s.moveTodo(rkey, first)
    expect(s.todos.value[0]!.value.list).toBe(first)

    await s.renameList(second, 'Office')
    expect(s.lists.value.find((l) => l.rkey === second)!.value.name).toBe('Office')

    await s.setListIcon(second, 'work')
    expect(s.lists.value.find((l) => l.rkey === second)!.value.icon).toBe('work')
    expect((await getDb().lists.get(second))!.value.icon).toBe('work')
    await s.setListIcon(second, undefined)
    expect(s.lists.value.find((l) => l.rkey === second)!.value).not.toHaveProperty('icon')

    await s.removeList(second)
    expect(s.activeLists.value).toHaveLength(1)
    await s.removeList(first)
    expect(s.activeLists.value).toHaveLength(1)
  })

  it('removes the tasks and rules of a deleted list', async () => {
    const s = await store()
    const second = (await s.addList('Temp'))!
    await s.addTodo('gone', { listId: second })
    await s.addTodo('rule', { listId: second, rule: { freq: 'daily', interval: 1, startOn: dayKey(new Date()) } })
    await s.removeList(second)
    expect(s.todos.value).toEqual([])
    expect(s.rules.value).toEqual([])
  })

  it('generates the first occurrence of a recurring task once', async () => {
    const s = await store()
    await s.addTodo('Water plants', { rule: { freq: 'daily', interval: 1, startOn: dayKey(new Date()) } })
    expect(s.rules.value).toHaveLength(1)
    expect(s.todos.value).toHaveLength(1)
    expect(s.todos.value[0]!.value.recurrence).toBe(s.rules.value[0]!.rkey)

    await s.runRecurrence()
    await s.refresh()
    expect(s.todos.value).toHaveLength(1)
  })

  it('catches up with only the newest missed occurrence', async () => {
    const s = await store()
    const start = new Date()
    start.setDate(start.getDate() - 5)
    await s.addRule('Old', s.activeListId.value, { freq: 'daily', interval: 1, startOn: dayKey(start) })
    expect(s.todos.value).toHaveLength(1)
    expect(s.todos.value[0]!.value.occurrenceOn).toBe(dayKey(new Date()))
  })

  it('generates the next day after the date rolls over and respects pausing', async () => {
    const s = await store()
    await s.addRule('Daily', s.activeListId.value, { freq: 'daily', interval: 1, startOn: dayKey(new Date()) })
    const rule = s.rules.value[0]!
    const tomorrow = new Date()
    tomorrow.setDate(tomorrow.getDate() + 1)
    await s.updateRule(rule.rkey, { paused: true })
    await s.runRecurrence(tomorrow)
    expect(s.todos.value).toHaveLength(1)
    await s.updateRule(rule.rkey, { paused: undefined })
    await s.runRecurrence(tomorrow)
    expect(s.todos.value).toHaveLength(2)
    await s.removeRule(rule.rkey)
    expect(s.rules.value).toEqual([])
  })

  it('persists across reloads', async () => {
    const s = await store()
    await s.addTodo('keep me')
    s.todos.value = []
    await s.refresh()
    expect(s.todos.value.map((t) => t.value.text)).toEqual(['keep me'])
  })
})

describe('updateTodo', () => {
  it('sets and clears optional fields and moves between lists', async () => {
    const s = await store()
    const first = s.activeListId.value
    const second = (await s.addList('Other'))!
    const rkey = (await s.addTodo('details', { listId: first }))!

    await s.updateTodo(rkey, {
      text: '  renamed ',
      notes: 'notes',
      link: 'https://example.com/',
      dueOn: '2026-05-01',
      remindAt: '2026-05-01T07:00:00.000Z',
      list: second,
    })
    const value = s.todos.value[0]!.value
    expect(value).toMatchObject({
      text: 'renamed',
      notes: 'notes',
      link: 'https://example.com/',
      dueOn: '2026-05-01',
      remindAt: '2026-05-01T07:00:00.000Z',
      list: second,
    })

    await s.updateTodo(rkey, { notes: '  ', link: null, dueOn: null, remindAt: null })
    const cleared = s.todos.value[0]!.value
    expect(cleared.notes).toBeUndefined()
    expect(cleared.link).toBeUndefined()
    expect(cleared.dueOn).toBeUndefined()
    expect(cleared.remindAt).toBeUndefined()

    await s.updateTodo('missing', { text: 'x' })
  })
})

describe('recurring tasks with array fields', () => {
  it('stores a weekly rule whose weekdays come from a reactive array', async () => {
    const s = await store()
    const rule = ref<RuleInput | null>({
      freq: 'weekly',
      interval: 1,
      weekdays: [new Date().getDay()],
      startOn: dayKey(new Date()),
    })
    await s.addTodo('Weekly thing', { rule: rule.value! })
    expect(s.rules.value).toHaveLength(1)
    expect(await getDb().rules.count()).toBe(1)
    expect(s.todos.value).toHaveLength(1)
    expect(await getDb().todos.count()).toBe(1)
  })
})

describe('stars, subtasks and the starred view', () => {
  it('stars and unstars a task', async () => {
    const s = await store()
    const rkey = (await s.addTodo('Important', { starred: true }))!
    expect(s.todos.value[0]!.value.starred).toBe(true)
    await s.toggleStar(rkey)
    expect(s.todos.value[0]!.value.starred).toBeUndefined()
    await s.updateTodo(rkey, { starred: true })
    expect(s.todos.value[0]!.value.starred).toBe(true)
    await s.updateTodo(rkey, { starred: false })
    expect(s.todos.value[0]!.value.starred).toBeUndefined()
  })

  it('adds tasks from the starred view to the first list, starred', async () => {
    const s = await store()
    s.setActiveList(STARRED_VIEW)
    expect(s.activeListId.value).toBe(STARRED_VIEW)
    await s.addTodo('From starred')
    expect(s.todos.value[0]!.value).toMatchObject({ list: s.activeLists.value[0]!.rkey, starred: true })
  })

  it('adds subtasks at the bottom and removes them with their parent', async () => {
    const s = await store()
    const parent = (await s.addTodo('Trip'))!
    await s.addTodo('Passport', { parent })
    await s.addTodo('Tickets', { parent })
    const children = s.todos.value.filter((t) => t.value.parent === parent)
    expect(children.toSorted((a, b) => a.value.order! - b.value.order!).map((t) => t.value.text)).toEqual([
      'Passport',
      'Tickets',
    ])
    await s.removeTodo(parent)
    expect(s.todos.value).toHaveLength(0)
  })

  it('completes the open subtasks with their parent and reopens only those', async () => {
    signIn()
    const s = await store()
    const parent = (await s.addTodo('Trip'))!
    const early = (await s.addTodo('Book train', { parent }))!
    const open = (await s.addTodo('Pack', { parent }))!
    await s.toggleTodo(early)
    const doneOf = (rkey: string) => s.todos.value.find((t) => t.rkey === rkey)!.value.done

    await s.toggleTodo(parent)
    expect([doneOf(parent), doneOf(early), doneOf(open)]).toEqual([true, true, true])

    await s.toggleTodo(parent)
    expect([doneOf(parent), doneOf(early), doneOf(open)]).toEqual([false, true, false])
  })

  it('keeps a subtask done that was finished on its own in the same millisecond', async () => {
    signIn()
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-05-01T10:00:00.000Z') })
    try {
      const s = await store()
      const parent = (await s.addTodo('Essay'))!
      const child = (await s.addTodo('Outline', { parent }))!
      const doneOf = (rkey: string) => s.todos.value.find((t) => t.rkey === rkey)!.value.done
      await s.toggleTodo(child)
      await s.toggleTodo(parent)
      await s.toggleTodo(parent)
      expect([doneOf(parent), doneOf(child)]).toEqual([false, true])
    } finally {
      vi.useRealTimers()
    }
  })

  it('reopens only subtasks that were completed together with their parent', async () => {
    signIn()
    const s = await store()
    const list = s.activeListId.value
    const task = (rkey: string, parent?: string) => ({
      rkey,
      value: { list, text: rkey, done: true, ...(parent ? { parent } : {}), createdAt: new Date(0).toISOString() },
      synced: true,
    })
    await getDb().todos.bulkPut([task('old-parent'), task('old-child', 'old-parent')])
    await s.refresh()
    await s.toggleTodo('old-parent')
    const doneOf = (rkey: string) => s.todos.value.find((t) => t.rkey === rkey)!.value.done
    expect([doneOf('old-parent'), doneOf('old-child')]).toEqual([false, true])
  })

  it('keeps every finished main task finished when saving a new subtask fails', async () => {
    signIn()
    const s = await store()
    const trip = (await s.addTodo('Trip'))!
    const packing = (await s.addTodo('Packing', { parent: trip }))!
    await s.toggleTodo(trip)
    const table = getDb().todos
    const put = table.put.bind(table)
    const spy = vi
      .spyOn(table, 'put')
      .mockImplementation((row) =>
        row.value.text === 'Socks' ? Dexie.Promise.reject(new Error('disk full')) : put(row),
      )
    try {
      await expect(s.addTodo('Socks', { parent: packing })).rejects.toThrow('disk full')
    } finally {
      spy.mockRestore()
    }
    const doneOf = (rows: { rkey: string; value: { done: boolean } }[], rkey: string) =>
      rows.find((t) => t.rkey === rkey)?.value.done
    expect([doneOf(s.todos.value, trip), doneOf(s.todos.value, packing)]).toEqual([true, true])
    const stored = await table.toArray()
    expect([doneOf(stored, trip), doneOf(stored, packing)]).toEqual([true, true])
    expect(s.todos.value.map((t) => t.value.text).toSorted()).toEqual(['Packing', 'Trip'])
    expect(stored.map((t) => t.value.text).toSorted()).toEqual(['Packing', 'Trip'])
  })

  it('adds nothing and keeps the parent finished when it cannot be reopened', async () => {
    signIn()
    const s = await store()
    const parent = (await s.addTodo('Finished'))!
    await s.toggleTodo(parent)
    const table = getDb().todos
    const put = table.put.bind(table)
    const spy = vi
      .spyOn(table, 'put')
      .mockImplementation((row) => (row.rkey === parent ? Dexie.Promise.reject(new Error('disk full')) : put(row)))
    try {
      await expect(s.addTodo('Late step', { parent })).rejects.toThrow('disk full')
    } finally {
      spy.mockRestore()
    }
    expect(s.todos.value.map((t) => [t.value.text, t.value.done])).toEqual([['Finished', true]])
    expect((await table.toArray()).map((t) => [t.value.text, t.value.done])).toEqual([['Finished', true]])
    const outbox = await getDb().outbox.toArray()
    expect(outbox.some((op) => op.rkey !== parent && op.collection === 'todo')).toBe(false)
  })

  it('waits with a refresh until running changes are saved', async () => {
    signIn()
    const s = await store()
    const log = await inSetup(() => useHistoryLog())
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    const running = log.enqueue(() => gate)
    const read = vi.spyOn(getDb().todos, 'toArray')
    try {
      const refreshing = s.refresh()
      expect(read).not.toHaveBeenCalled()
      release()
      await running
      await refreshing
      expect(read).toHaveBeenCalled()
    } finally {
      read.mockRestore()
    }
  })

  it('leaves tasks in other lists alone when completing or reopening', async () => {
    signIn()
    const s = await store()
    const parent = (await s.addTodo('Here'))!
    const other = (await s.addList('Other'))!
    const stray = (await s.addTodo('Elsewhere', { listId: other, parent }))!
    const doneOf = (rkey: string) => s.todos.value.find((t) => t.rkey === rkey)!.value.done
    await s.toggleTodo(parent)
    expect([doneOf(parent), doneOf(stray)]).toEqual([true, false])
    await s.toggleTodo(stray)
    await s.toggleTodo(stray)
    expect([doneOf(parent), doneOf(stray)]).toEqual([true, false])
  })

  it('reopens a finished parent when one of its subtasks needs work again', async () => {
    signIn()
    const s = await store()
    const parent = (await s.addTodo('Report'))!
    const child = (await s.addTodo('Charts', { parent }))!
    const doneOf = (rkey: string) => s.todos.value.find((t) => t.rkey === rkey)!.value.done

    await s.toggleTodo(parent)
    await s.toggleTodo(child)
    expect([doneOf(parent), doneOf(child)]).toEqual([false, false])

    await s.toggleTodo(parent)
    const added = (await s.addTodo('Appendix', { parent }))!
    expect([doneOf(parent), doneOf(child), doneOf(added)]).toEqual([false, true, false])
  })

  it('moves a task with its subtasks to another list', async () => {
    const s = await store()
    const from = s.activeListId.value
    const parent = (await s.addTodo('Trip', { dueOn: '2026-05-01' }))!
    await s.addTodo('Passport', { parent })
    const to = (await s.addList('Holiday'))!
    await s.updateTodo(parent, { list: to, notes: 'pack light' })
    expect(s.todos.value.every((t) => t.value.list === to)).toBe(true)
    expect(s.todos.value.find((t) => t.rkey === parent)!.value).toMatchObject({
      notes: 'pack light',
      dueOn: '2026-05-01',
    })
    await s.moveTodo(parent, from)
    expect(s.todos.value.every((t) => t.value.list === from)).toBe(true)
  })

  it('links a task to a repeat rule', async () => {
    const s = await store()
    const rkey = (await s.addTodo('Gym'))!
    const rule = await s.addRule('Gym', s.activeListId.value, {
      freq: 'weekly',
      interval: 1,
      startOn: '2026-01-05',
      lastGeneratedOn: '2026-01-05',
    })
    await s.updateTodo(rkey, { recurrence: rule, occurrenceOn: '2026-01-05' })
    expect(s.todos.value.find((t) => t.rkey === rkey)!.value).toMatchObject({
      recurrence: rule,
      occurrenceOn: '2026-01-05',
    })
  })

  it('needs a shared backend to leave a shared list', async () => {
    const s = await store()
    await getDb().lists.put({
      rkey: 'sk',
      value: { name: 'Shared', createdAt: new Date(0).toISOString() },
      synced: true,
      home: 'shared:did:plc:other/sk',
    })
    await s.refresh()
    expect(s.isOwner('sk')).toBe(false)
    await expect(s.removeList('sk')).rejects.toThrow('Shared lists are not available.')
  })
})

describe('moving tasks in and out of main tasks', () => {
  beforeEach(() => {
    signIn()
  })

  function textsUnder(s: Awaited<ReturnType<typeof store>>, parent: string | undefined) {
    return s.todos.value
      .filter((t) => t.value.parent === parent && !t.value.done)
      .toSorted((a, b) => a.value.order! - b.value.order!)
      .map((t) => t.value.text)
  }

  it('makes a task the last subtask of another one', async () => {
    const s = await store()
    const trip = (await s.addTodo('Trip'))!
    await s.addTodo('Passport', { parent: trip })
    const tickets = (await s.addTodo('Tickets'))!
    await s.setParent(tickets, trip)
    expect(textsUnder(s, trip)).toEqual(['Passport', 'Tickets'])
    expect(textsUnder(s, undefined)).toEqual(['Trip'])
  })

  it('reopens a finished main task when an open task joins it', async () => {
    const s = await store()
    const trip = (await s.addTodo('Trip'))!
    const tickets = (await s.addTodo('Tickets'))!
    await s.toggleTodo(trip)
    await s.setParent(tickets, trip)
    expect(s.todos.value.find((t) => t.rkey === trip)?.value.done).toBe(false)
  })

  it('nests at any depth but refuses loops, other lists and the task itself', async () => {
    const s = await store()
    const trip = (await s.addTodo('Trip'))!
    const passport = (await s.addTodo('Passport', { parent: trip }))!
    const milk = (await s.addTodo('Milk'))!
    const other = (await s.addList('Errands'))!
    const bread = (await s.addTodo('Bread', { listId: other }))!
    expect(await s.setParent(milk, passport)).toBe(true)
    expect(await s.setParent(trip, milk)).toBe(false)
    expect(await s.setParent(bread, trip)).toBe(false)
    expect(await s.setParent(milk, milk)).toBe(false)
    expect(await s.placeTodo(trip, passport, 0)).toBe(false)
    expect(s.todos.value.filter((t) => t.value.parent).map((t) => [t.value.text, t.value.parent])).toEqual([
      ['Passport', trip],
      ['Milk', passport],
    ])
  })

  it('moves a task together with its subtasks into another task', async () => {
    const s = await store()
    const trip = (await s.addTodo('Trip'))!
    const packing = (await s.addTodo('Packing'))!
    const socks = (await s.addTodo('Socks', { parent: packing }))!
    expect(await s.setParent(packing, trip)).toBe(true)
    expect(textsUnder(s, trip)).toEqual(['Packing'])
    expect(s.todos.value.find((t) => t.rkey === socks)?.value.parent).toBe(packing)
  })

  it('finishes and reopens every level below a task, and reopens every level above', async () => {
    const s = await store()
    const trip = (await s.addTodo('Trip'))!
    const packing = (await s.addTodo('Packing', { parent: trip }))!
    const socks = (await s.addTodo('Socks', { parent: packing }))!
    const doneOf = (rkey: string) => s.todos.value.find((t) => t.rkey === rkey)!.value.done
    await s.toggleTodo(trip)
    expect([doneOf(trip), doneOf(packing), doneOf(socks)]).toEqual([true, true, true])
    await s.toggleTodo(trip)
    expect([doneOf(trip), doneOf(packing), doneOf(socks)]).toEqual([false, false, false])
    await s.toggleTodo(trip)
    await s.toggleTodo(socks)
    expect([doneOf(trip), doneOf(packing), doneOf(socks)]).toEqual([false, false, false])
  })

  it('removes tasks that point at each other after a sync without looping', async () => {
    const s = await store()
    const list = s.activeListId.value
    const task = (rkey: string, parent: string) => ({
      rkey,
      value: { list, text: rkey, done: false, parent, order: 0, createdAt: new Date(0).toISOString() },
      synced: true,
    })
    await getDb().todos.bulkPut([task('a', 'b'), task('b', 'a')])
    await s.refresh()
    await s.removeTodo('a')
    expect(s.todos.value).toEqual([])
  })

  it('adds a subtask first when asked to', async () => {
    const s = await store()
    const trip = (await s.addTodo('Trip'))!
    await s.addTodo('Passport', { parent: trip })
    await s.addTodo('Tickets', { first: true, parent: trip })
    expect(textsUnder(s, trip)).toEqual(['Tickets', 'Passport'])
  })

  it('moves a task into a task of another list', async () => {
    const s = await store()
    const home = s.activeListId.value
    const other = (await s.addList('Errands'))!
    const shop = (await s.addTodo('Shop', { listId: other }))!
    await s.addTodo('Bread', { listId: other, parent: shop })
    const milk = (await s.addTodo('Milk', { listId: home }))!
    await s.transferTodo(milk, other, 0, shop)
    expect(textsUnder(s, shop)).toEqual(['Milk', 'Bread'])
    expect(s.todos.value.find((t) => t.rkey === milk)?.value.list).toBe(other)
  })

  it('moves a task to the chosen place in another list when the task it should join is gone', async () => {
    const s = await store()
    const home = s.activeListId.value
    const other = (await s.addList('Errands'))!
    await s.addTodo('Cheese', { listId: other })
    await s.addTodo('Bread', { listId: other })
    const milk = (await s.addTodo('Milk', { listId: home }))!
    await s.transferTodo(milk, other, 1, 'gone')
    const moved = s.todos.value.find((t) => t.rkey === milk)?.value
    expect(moved?.list).toBe(other)
    expect(moved).not.toHaveProperty('parent')
    expect(textsUnder(s, undefined)).toEqual(['Bread', 'Milk', 'Cheese'])
  })

  it('keeps the stored main task when saving a new one fails, so a retry saves it', async () => {
    const s = await store()
    const trip = (await s.addTodo('Trip'))!
    const tickets = (await s.addTodo('Tickets'))!
    const table = getDb().todos
    const put = table.put.bind(table)
    const spy = vi
      .spyOn(table, 'put')
      .mockImplementation((row) => (row.rkey === tickets ? Dexie.Promise.reject(new Error('disk full')) : put(row)))
    try {
      await expect(s.setParent(tickets, trip)).rejects.toThrow('disk full')
    } finally {
      spy.mockRestore()
    }
    expect(s.todos.value.find((t) => t.rkey === tickets)?.value).not.toHaveProperty('parent')

    expect(await s.setParent(tickets, trip)).toBe(true)
    expect((await table.get(tickets))?.value.parent).toBe(trip)
  })

  it('puts a task that leaves its main task right after it', async () => {
    const s = await store()
    await s.addTodo('Later')
    const trip = (await s.addTodo('Trip'))!
    await s.addTodo('First')
    const passport = (await s.addTodo('Passport', { parent: trip }))!
    await s.setParent(passport, null)
    expect(textsUnder(s, undefined)).toEqual(['First', 'Trip', 'Passport', 'Later'])
    expect(s.todos.value.find((t) => t.rkey === passport)?.value).not.toHaveProperty('parent')
  })

  it('places a subtask among the subtasks of another main task', async () => {
    const s = await store()
    const home = (await s.addTodo('Home'))!
    const trip = (await s.addTodo('Trip'))!
    await s.addTodo('Passport', { parent: trip })
    await s.addTodo('Tickets', { parent: trip })
    const plants = (await s.addTodo('Plants', { parent: home }))!
    await s.placeTodo(plants, trip, 1)
    expect(textsUnder(s, trip)).toEqual(['Passport', 'Plants', 'Tickets'])
    expect(textsUnder(s, home)).toEqual([])
  })

  it('reorders subtasks and turns one into a main task at a position', async () => {
    const s = await store()
    await s.addTodo('Milk')
    const trip = (await s.addTodo('Trip'))!
    await s.addTodo('Passport', { parent: trip })
    const tickets = (await s.addTodo('Tickets', { parent: trip }))!
    await s.placeTodo(tickets, trip, 0)
    expect(textsUnder(s, trip)).toEqual(['Tickets', 'Passport'])
    await s.placeTodo(tickets, null, 2)
    expect(textsUnder(s, undefined)).toEqual(['Trip', 'Milk', 'Tickets'])
    expect(textsUnder(s, trip)).toEqual(['Passport'])
  })

  it('puts orders back and keeps a finished main task finished when a placement fails', async () => {
    const s = await store()
    const trip = (await s.addTodo('Trip'))!
    await s.addTodo('Passport', { parent: trip })
    await s.toggleTodo(trip)
    const tickets = (await s.addTodo('Tickets'))!
    const before = new Map(s.todos.value.map((t) => [t.rkey, [t.value.order, t.value.done, t.value.parent]]))
    const table = getDb().todos
    const put = table.put.bind(table)
    const spy = vi
      .spyOn(table, 'put')
      .mockImplementation((row) => (row.rkey === tickets ? Dexie.Promise.reject(new Error('disk full')) : put(row)))
    try {
      await expect(s.placeTodo(tickets, trip, 0)).rejects.toThrow('disk full')
    } finally {
      spy.mockRestore()
    }
    expect(new Map(s.todos.value.map((t) => [t.rkey, [t.value.order, t.value.done, t.value.parent]]))).toEqual(before)
    const stored = await table.toArray()
    expect(stored.find((t) => t.rkey === trip)?.value.done).toBe(true)
  })

  it('only rolls back the tasks a failed placement wrote', async () => {
    const s = await store()
    const trip = (await s.addTodo('Trip'))!
    const bread = (await s.addTodo('Bread'))!
    const tickets = (await s.addTodo('Tickets'))!
    const table = getDb().todos
    const put = table.put.bind(table)
    let refreshed = false
    const spy = vi.spyOn(table, 'put').mockImplementation((row) => {
      if (row.rkey !== tickets) return put(row)
      if (!refreshed) {
        refreshed = true
        s.todos.value = s.todos.value.map((t) =>
          t.rkey === bread ? { ...t, value: { ...t.value, text: 'Rye bread' } } : t,
        )
      }
      return Dexie.Promise.reject(new Error('disk full'))
    })
    try {
      await expect(s.placeTodo(tickets, trip, 0)).rejects.toThrow('disk full')
    } finally {
      spy.mockRestore()
    }
    expect(s.todos.value.find((t) => t.rkey === bread)?.value.text).toBe('Rye bread')
    expect(s.todos.value.find((t) => t.rkey === tickets)?.value).not.toHaveProperty('parent')
  })

  it('shows what is stored when undoing a failed placement fails too', async () => {
    const s = await store()
    const trip = (await s.addTodo('Trip'))!
    await s.addTodo('Passport', { parent: trip })
    const tickets = (await s.addTodo('Tickets'))!
    const table = getDb().todos
    const put = table.put.bind(table)
    let writes = 0
    const spy = vi.spyOn(table, 'put').mockImplementation((row) => {
      if (row.rkey === tickets && ++writes > 1) return Dexie.Promise.reject(new Error('disk full'))
      return put(row)
    })
    try {
      await expect(s.placeTodo(tickets, trip, 0)).rejects.toThrow('disk full')
    } finally {
      spy.mockRestore()
    }
    const stored = await table.get(tickets)
    expect(s.todos.value.find((t) => t.rkey === tickets)?.value).toEqual(stored?.value)
  })

  it('leaves tasks of other lists alone when a task with a stale link to them moves or is deleted', async () => {
    const s = await store()
    const home = s.activeListId.value
    const trip = (await s.addTodo('Trip', { listId: home }))!
    const other = (await s.addList('Errands'))!
    const shop = (await s.addList('Shop'))!
    await getDb().todos.put({
      rkey: 'stray',
      value: { list: other, text: 'Stray', done: false, parent: trip, order: 0, createdAt: new Date(0).toISOString() },
      synced: true,
    })
    await s.refresh()
    await s.moveTodo(trip, shop)
    expect(s.todos.value.find((t) => t.rkey === 'stray')?.value.list).toBe(other)
    await s.removeTodo(trip)
    expect(s.todos.value.map((t) => t.value.text)).toEqual(['Stray'])
  })

  it('removes tasks that point at each other after a sync without looping', async () => {
    const s = await store()
    const list = s.activeListId.value
    const task = (rkey: string, parent: string) => ({
      rkey,
      value: { list, text: rkey, done: false, parent, order: 0, createdAt: new Date(0).toISOString() },
      synced: true,
    })
    await getDb().todos.bulkPut([task('a', 'b'), task('b', 'a')])
    await s.refresh()
    await s.removeTodo('a')
    expect(s.todos.value).toEqual([])
  })

  it('undoes a move into a main task in one step', async () => {
    const s = await store()
    const { undo } = await inSetup(() => useHistory())
    const trip = (await s.addTodo('Trip'))!
    const tickets = (await s.addTodo('Tickets'))!
    await s.setParent(tickets, trip)
    await undo()
    expect(s.todos.value.find((t) => t.rkey === tickets)?.value).not.toHaveProperty('parent')
  })
})
