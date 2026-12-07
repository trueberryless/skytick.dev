import { describe, expect, it, vi } from 'vitest'
import { inSetup } from '../support/nuxt'
import { signIn } from '../support/session'
import '../support/reset'
import { dayKey } from '~/utils/day'
import { getDb } from '~/utils/db'

async function setup() {
  return inSetup(() => {
    const todos = useTodos()
    const history = useHistory()
    return { todos, history, importer: useImport() }
  })
}

describe('useImport', () => {
  it('reads pasted text, imports it as a new list and makes it the active list', async () => {
    const { todos, importer } = await setup()
    await todos.load()
    const result = await importer.read([], '# Trip\n- [ ] Passport\n  - [x] Photo\n- [ ] Tickets', 'Imported')
    expect(result.lists.map((l) => l.name)).toEqual(['Trip'])

    const plan = await importer.run(result.lists, { includeDone: true, merge: true })

    expect(plan.todos).toHaveLength(3)
    const trip = todos.activeLists.value.find((l) => l.value.name === 'Trip')!
    expect(todos.activeListId.value).toBe(trip.rkey)
    expect(todos.todos.value.filter((t) => t.value.list === trip.rkey).map((t) => t.value.text)).toEqual([
      'Passport',
      'Photo',
      'Tickets',
    ])
    const stored = await getDb().todos.toArray()
    expect(stored.filter((t) => t.value.list === trip.rkey).every((t) => !t.synced)).toBe(true)
    expect((await getDb().lists.get(trip.rkey))?.home).toBe('private')
  })

  it('reads files and skips tasks that already exist when importing again', async () => {
    const { todos, importer } = await setup()
    await todos.load()
    const file = new File(['Title,Due\nCall Sam,2026-12-24\n'], 'Calls.csv', { type: 'text/csv' })
    const first = await importer.read([file], '', 'Imported')
    await importer.run(first.lists, { includeDone: false, merge: true })
    const again = await importer.run(first.lists, { includeDone: false, merge: true })

    expect(again.todos).toEqual([])
    expect(again.skipped).toBe(1)
    expect(todos.todos.value.filter((t) => t.value.text === 'Call Sam')).toMatchObject([
      { value: { dueOn: '2026-12-24' } },
    ])
  })

  it('creates the repeating rule and today’s task for a repeating import', async () => {
    const { todos, importer } = await setup()
    await todos.load()
    const result = await importer.read([], 'Stretch', 'Imported')
    result.lists[0]!.tasks[0]!.repeat = { freq: 'daily', interval: 1 }
    await importer.run(result.lists, { includeDone: true, merge: false })

    expect(todos.rules.value.map((r) => r.value.text)).toEqual(['Stretch'])
    const occurrences = todos.todos.value.filter((t) => t.value.text === 'Stretch')
    expect(occurrences).toHaveLength(1)
    expect(occurrences[0]!.value).toMatchObject({ dueOn: dayKey(new Date()), recurrence: todos.rules.value[0]!.rkey })
  })

  it('undoes a whole import in one step', async () => {
    const { todos, importer, history } = await setup()
    await todos.load()
    const before = todos.activeLists.value.length
    const result = await importer.read([], 'One\nTwo', 'Imported')
    await importer.run(result.lists, { includeDone: true, merge: false })
    expect(todos.activeLists.value).toHaveLength(before + 1)

    await history.undo()

    expect(todos.activeLists.value).toHaveLength(before)
    expect(todos.todos.value.some((t) => t.value.text === 'One')).toBe(false)
  })

  it('syncs the imported records when signed in', async () => {
    const airspace = signIn()
    useConnected().value = true
    useHydrated().value = true
    const { todos, importer } = await setup()
    await todos.load()
    const result = await importer.read([], 'Synced task', 'Imported')
    await importer.run(result.lists, { includeDone: true, merge: false })
    await useSync().flush()

    expect([...airspace.vault.list.rows.values()]).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: 'Imported' })]),
    )
    expect([...airspace.vault.todo.rows.values()]).toMatchObject([{ text: 'Synced task' }])
    expect(await getDb().outbox.count()).toBe(0)
  })

  it('keeps a saved import when it cannot be queued for sync', async () => {
    signIn()
    useHydrated().value = true
    const { todos, importer } = await setup()
    await todos.load()
    const bulkPut = vi.spyOn(getDb().outbox, 'bulkPut').mockRejectedValueOnce(new Error('quota'))
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const result = await importer.read([], 'Kept', 'Imported')

    await expect(importer.run(result.lists, { includeDone: true, merge: false })).resolves.toMatchObject({
      todos: [{ value: { text: 'Kept' } }],
    })
    expect((await getDb().todos.toArray()).some((t) => t.value.text === 'Kept')).toBe(true)
    expect(bulkPut).toHaveBeenCalled()
  })

  it('does nothing when the plan is empty', async () => {
    const { todos, importer } = await setup()
    await todos.load()
    const lists = todos.activeLists.value.length
    const plan = await importer.run([], { includeDone: true, merge: true })
    expect(plan).toEqual({ lists: [], reopen: [], rules: [], skipped: 0, todos: [] })
    expect(todos.activeLists.value).toHaveLength(lists)
  })

  it('reopens a completed task in the store when an imported subtask lands under it', async () => {
    const { todos, importer } = await setup()
    await todos.load()
    const rkey = (await todos.addTodo('Move'))!
    await todos.toggleTodo(rkey)
    const list = todos.activeLists.value[0]!.value.name
    const result = await importer.read([], `# ${list}\n- Move\n  - Book van`, 'Imported')
    await importer.run(result.lists, { includeDone: true, merge: true })
    expect(todos.todos.value.find((t) => t.rkey === rkey)!.value).toMatchObject({ done: false })
    expect(todos.todos.value.find((t) => t.value.text === 'Book van')!.value.parent).toBe(rkey)
  })
})

describe('moving tasks between lists', () => {
  it('moves subtasks at every depth', async () => {
    const { todos } = await setup()
    await todos.load()
    const work = (await todos.addList('Work'))!
    const home = todos.activeLists.value[0]!.rkey
    const a = (await todos.addTodo('A', { listId: home }))!
    const b = (await todos.addTodo('B', { listId: home, parent: a }))!
    await todos.addTodo('C', { listId: home, parent: b })
    await todos.moveTodo(a, work)
    expect(todos.todos.value.map((t) => [t.value.text, t.value.list === work])).toEqual(
      expect.arrayContaining([
        ['A', true],
        ['B', true],
        ['C', true],
      ]),
    )
    expect(todos.todos.value.find((t) => t.value.text === 'C')!.value.parent).toBe(b)
  })
})
