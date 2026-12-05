import Dexie from 'dexie'
import { describe, expect, it, vi } from 'vitest'
import { inSetup } from '../support/nuxt'
import { signIn } from '../support/session'
import '../support/reset'
import { getDb } from '~/utils/db'
import { HISTORY_KEY } from '~/utils/history'

async function setup(path = '/') {
  const result = await inSetup(() => ({ todos: useTodos(), history: useHistory(), router: useRouter() }))
  await result.router.push(path)
  await result.todos.load()
  return result
}

const texts = (todos: ReturnType<typeof useTodos>) => todos.todos.value.map((t) => t.value.text).toSorted()

describe('useHistory', () => {
  it('keeps an undo step for the part of a change that was saved before it failed', async () => {
    signIn()
    const { todos, history } = await setup()
    const parent = (await todos.addTodo('Move'))!
    const child = (await todos.addTodo('Boxes', { parent }))!
    const table = getDb().todos
    const put = table.put.bind(table)
    const spy = vi
      .spyOn(table, 'put')
      .mockImplementation((row) => (row.rkey === child ? Dexie.Promise.reject(new Error('disk full')) : put(row)))
    try {
      await expect(todos.toggleTodo(parent)).rejects.toThrow('disk full')
    } finally {
      spy.mockRestore()
    }
    const doneOf = (rkey: string) => todos.todos.value.find((t) => t.rkey === rkey)!.value.done
    expect([doneOf(parent), doneOf(child)]).toEqual([true, false])
    await history.undo()
    expect([doneOf(parent), doneOf(child)]).toEqual([false, false])
  })

  it('keeps what was stored when a save fails after writing the task', async () => {
    signIn()
    const { todos, history } = await setup()
    const rkey = (await todos.addTodo('Water plants'))!
    const table = getDb().todos
    const put = table.put.bind(table)
    const spy = vi
      .spyOn(table, 'put')
      .mockImplementation((row) => put(row).then(() => Dexie.Promise.reject<string>(new Error('quota'))))
    try {
      await expect(todos.toggleTodo(rkey)).rejects.toThrow('quota')
    } finally {
      spy.mockRestore()
    }
    expect(todos.todos.value[0]!.value.done).toBe(true)
    expect((await getDb().todos.get(rkey))!.value.done).toBe(true)
    await history.undo()
    expect(todos.todos.value[0]!.value.done).toBe(false)
    expect((await getDb().todos.get(rkey))!.value.done).toBe(false)
  })

  it('undoes completing a parent and its subtasks in one step', async () => {
    const { todos, history } = await setup()
    const parent = (await todos.addTodo('Move'))!
    await todos.addTodo('Boxes', { parent })
    await todos.toggleTodo(parent)
    expect(todos.todos.value.every((t) => t.value.done)).toBe(true)
    await history.undo()
    expect(todos.todos.value.some((t) => t.value.done)).toBe(false)
  })

  it('undoes and redoes a list icon change', async () => {
    const { todos, history } = await setup()
    const list = todos.activeListId.value
    const iconOf = () => todos.lists.value.find((l) => l.rkey === list)!.value.icon
    await todos.setListIcon(list, 'garden')
    expect(iconOf()).toBe('garden')
    await history.undo()
    expect(iconOf()).toBeUndefined()
    await history.redo()
    expect(iconOf()).toBe('garden')
  })

  it('undoes and redoes adding, editing, toggling and removing a task', async () => {
    const { todos, history } = await setup()
    const rkey = (await todos.addTodo('Milk'))!
    expect(history.canUndo.value).toBe(true)
    expect(history.canRedo.value).toBe(false)

    await todos.editTodo(rkey, 'Oat milk')
    await todos.toggleTodo(rkey)
    await todos.removeTodo(rkey)
    expect(todos.todos.value).toEqual([])

    await history.undo()
    expect(todos.todos.value[0]!.value).toMatchObject({ text: 'Oat milk', done: true })
    await history.undo()
    expect(todos.todos.value[0]!.value.done).toBe(false)
    await history.undo()
    expect(texts(todos)).toEqual(['Milk'])
    await history.undo()
    expect(todos.todos.value).toEqual([])
    expect(await history.undo()).toBe(false)

    await history.redo()
    expect(texts(todos)).toEqual(['Milk'])
    expect(history.canRedo.value).toBe(true)
    await history.redo()
    await history.redo()
    await history.redo()
    expect(todos.todos.value).toEqual([])
    expect(history.canRedo.value).toBe(false)
  })

  it('undoes and redoes reordering a task', async () => {
    const { todos, history } = await setup()
    await todos.addTodo('a')
    await todos.addTodo('b')
    const c = (await todos.addTodo('c'))!
    const order = () =>
      todos.todos.value.toSorted((x, y) => (x.value.order ?? 0) - (y.value.order ?? 0)).map((x) => x.value.text)
    expect(order()).toEqual(['c', 'b', 'a'])

    await todos.reorderTodo(c, 2)
    expect(order()).toEqual(['b', 'a', 'c'])

    await history.undo()
    expect(order()).toEqual(['c', 'b', 'a'])
    await history.redo()
    expect(order()).toEqual(['b', 'a', 'c'])
  })

  it('drops the redo steps once a new change is made', async () => {
    const { todos, history } = await setup()
    await todos.addTodo('a')
    await history.undo()
    expect(history.canRedo.value).toBe(true)
    await todos.addTodo('b')
    expect(history.canRedo.value).toBe(false)
  })

  it('restores a deleted list with its tasks and recurring tasks', async () => {
    const { todos, history } = await setup()
    const work = (await todos.addList('Work'))!
    await todos.addTodo('Report', { listId: work })
    await todos.addTodo('Standup', {
      listId: work,
      rule: { freq: 'daily', interval: 1, startOn: '2026-01-01' },
    })
    const before = todos.todos.value.length
    expect(before).toBeGreaterThan(1)

    await todos.removeList(work)
    expect(todos.activeLists.value).toHaveLength(1)
    expect(todos.todos.value).toEqual([])
    expect(todos.rules.value).toEqual([])

    await history.undo()
    expect(todos.activeLists.value.map((l) => l.value.name)).toContain('Work')
    expect(todos.todos.value).toHaveLength(before)
    expect(todos.rules.value).toHaveLength(1)
  })

  it('undoes moving a task and clearing completed tasks in one step', async () => {
    const { todos, history } = await setup()
    const first = todos.activeListId.value
    const other = (await todos.addList('Other'))!
    const a = (await todos.addTodo('a', { listId: first }))!
    const b = (await todos.addTodo('b', { listId: first }))!
    await todos.toggleTodo(a)
    await todos.toggleTodo(b)
    await todos.clearDone(first)
    expect(todos.todos.value).toEqual([])
    await history.undo()
    expect(texts(todos)).toEqual(['a', 'b'])
    expect(todos.todos.value.every((t) => t.value.done)).toBe(true)

    await todos.moveTodo(a, other)
    await history.undo()
    expect(todos.todos.value.find((t) => t.rkey === a)!.value.list).toBe(first)
  })

  it('records nothing for changes that do not change anything', async () => {
    const { todos, history } = await setup()
    const rkey = (await todos.addTodo('same'))!
    await history.undo()
    await history.redo()
    await todos.editTodo(rkey, 'same')
    await history.undo()
    expect(todos.todos.value).toEqual([])
  })

  it('keeps a separate history for every route', async () => {
    const { todos, history, router } = await setup('/')
    await todos.addTodo('on home')
    await router.push('/settings')
    expect(history.canUndo.value).toBe(false)

    const list = (await todos.addList('From settings'))!
    await history.setPref('hideDone', true)
    expect(history.canUndo.value).toBe(true)

    await router.push('/')
    expect(texts(todos)).toEqual(['on home'])
    await history.undo()
    expect(todos.todos.value).toEqual([])
    expect(todos.activeLists.value.some((l) => l.rkey === list)).toBe(true)
    expect(useHideDone().value).toBe(true)
    expect(history.canUndo.value).toBe(false)

    await router.push('/settings')
    await history.undo()
    expect(useHideDone().value).toBe(false)
    await history.undo()
    expect(todos.activeLists.value.some((l) => l.rkey === list)).toBe(false)
  })

  it('does nothing on routes without history', async () => {
    const { todos, history, router } = await setup('/')
    await todos.addTodo('x')
    await router.push('/login')
    expect(history.scope.value).toBeNull()
    expect(history.canUndo.value).toBe(false)
    expect(await history.undo()).toBe(false)
    expect(texts(todos)).toEqual(['x'])
  })

  it('undoes and redoes preferences', async () => {
    const { history, router } = await setup('/settings')
    const colorMode = useColorMode()
    const before = colorMode.preference
    await history.setPref('theme', 'dark')
    await history.setPref('theme', 'dark')
    await history.setPref('singleKey', false)
    expect(useShortcutsEnabled().value).toBe(false)

    await history.undo()
    expect(useShortcutsEnabled().value).toBe(true)
    await history.undo()
    expect(colorMode.preference).toBe(before)
    await history.redo()
    expect(colorMode.preference).toBe('dark')
    expect(router.currentRoute.value.path).toBe('/settings')
  })

  it('persists the history and ignores corrupt storage', async () => {
    const { todos } = await setup()
    await todos.addTodo('kept')
    expect(JSON.parse(localStorage.getItem(HISTORY_KEY)!).home.undo).toHaveLength(1)

    localStorage.setItem(HISTORY_KEY, '{nope')
    const fresh = await setup()
    expect(fresh.history.canUndo.value).toBe(false)
  })
})
