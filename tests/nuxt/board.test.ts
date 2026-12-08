import { describe, expect, it } from 'vitest'
import { inSetup } from '../support/nuxt'
import '../support/reset'

async function store() {
  const todos = await inSetup(() => useTodos())
  await todos.load()
  return todos
}

function openTexts(s: Awaited<ReturnType<typeof store>>, list: string) {
  return s.todos.value
    .filter((t) => t.value.list === list && !t.value.done && !t.value.parent)
    .toSorted((a, b) => (a.value.order ?? 0) - (b.value.order ?? 0))
    .map((t) => t.value.text)
}

describe('board actions', () => {
  it('moves a task to another list at the given position in one undo step', async () => {
    const s = await store()
    const home = s.activeListId.value
    const work = (await s.addList('Work'))!
    for (const text of ['c', 'b', 'a']) await s.addTodo(text, { listId: work })
    const task = (await s.addTodo('moved', { listId: home }))!
    await s.addTodo('child', { listId: home, parent: task })

    await s.transferTodo(task, work, 2)

    expect(openTexts(s, work)).toEqual(['a', 'b', 'moved', 'c'])
    expect(s.todos.value.find((t) => t.value.text === 'child')!.value.list).toBe(work)
    const history = await inSetup(() => useHistory())
    await history.undo()
    expect(s.todos.value.find((t) => t.rkey === task)!.value.list).toBe(home)
  })

  it('reorders tasks within the same list', async () => {
    const s = await store()
    const list = s.activeListId.value
    for (const text of ['c', 'b', 'a']) await s.addTodo(text)
    const c = s.todos.value.find((t) => t.value.text === 'c')!.rkey
    await s.transferTodo(c, list, 0)
    expect(openTexts(s, list)).toEqual(['c', 'a', 'b'])
  })

  it('reorders lists', async () => {
    const s = await store()
    await s.addList('Two')
    const three = (await s.addList('Three'))!
    await s.reorderList(three, 0)
    expect(s.activeLists.value.map((l) => l.value.name)).toEqual(['Three', s.activeLists.value[1]!.value.name, 'Two'])
    expect(s.activeLists.value.every((l) => Number.isInteger(l.value.order))).toBe(true)
  })

  it('ignores unknown tasks', async () => {
    const s = await store()
    await s.transferTodo('missing', s.activeListId.value, 0)
    expect(s.todos.value).toEqual([])
  })
})

describe('adding to a list while the starred view is open', () => {
  it('stars only tasks added to the starred view', async () => {
    const s = await store()
    const list = s.activeListId.value
    s.setActiveList('starred')
    await s.addTodo('Plain', { listId: list })
    await s.addTodo('Special', { listId: 'starred' })
    expect(s.todos.value.map((t) => [t.value.text, t.value.starred ?? false])).toEqual(
      expect.arrayContaining([
        ['Plain', false],
        ['Special', true],
      ]),
    )
  })
})

describe('useViewMode', () => {
  it('starts in the lists view', async () => {
    const { view } = await inSetup(() => useViewMode())
    expect(view.value).toBe('lists')
  })

  it('falls back to lists for unknown stored views', async () => {
    localStorage.setItem('skytick-view', JSON.stringify({ compact: 'auto', wide: 'grid' }))
    const { view } = await inSetup(() => useViewMode())
    expect(view.value).toBe('lists')
  })

  it('records a change of both views as one undo step', async () => {
    const { history, views } = await inSetup(() => ({ history: useHistory(), views: useViewChoice() }))
    await history.setPref('views', { compact: 'board', wide: 'board' })
    expect(views.value).toEqual({ compact: 'board', wide: 'board' })
    await history.setPref('views', { compact: 'board', wide: 'board' })
    await history.undo()
    expect(views.value).toEqual({ compact: 'lists', wide: 'lists' })
  })
})
