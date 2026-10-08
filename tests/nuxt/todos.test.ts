import { describe, expect, it } from 'vitest'
import { inSetup } from '../support/nuxt'
import '../support/reset'
import { dayKey } from '~/utils/day'
import type { RuleInput } from '~/composables/useTodos'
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
