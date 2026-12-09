import { mountSuspended } from '@nuxt/test-utils/runtime'
import Dexie from 'dexie'
import { afterEach, describe, expect, it, vi } from 'vitest'
import TaskList from '~/components/TaskList.vue'
import { inSetup } from '../support/nuxt'
import { signIn } from '../support/session'
import '../support/reset'
import { getDb } from '~/utils/db'

const ROW_PX = 40

function stackRows() {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return rowBox(this)
  })
}

function rowBox(element: Element) {
  let root = element
  while (root.parentElement) root = root.parentElement
  const all = Array.from(root.querySelectorAll('[data-todo]'))
  const own = element.matches('[data-todo]') ? [element] : Array.from(element.querySelectorAll('[data-todo]'))
  const indexes = own.map((row) => all.indexOf(row)).filter((index) => index >= 0)
  if (!indexes.length) return new DOMRect(0, 0, 0, 0)
  const top = Math.min(...indexes) * ROW_PX
  return new DOMRect(0, top, 300, (Math.max(...indexes) + 1) * ROW_PX - top)
}

function rowCenter(index: number) {
  return index * ROW_PX + ROW_PX / 2
}

async function dragHandle(
  handle: { trigger: (event: string, init: object) => Promise<void> },
  from: { x: number; y: number },
  to: { x: number; y: number },
) {
  await handle.trigger('pointerdown', { button: 0, clientX: from.x, clientY: from.y, pointerType: 'mouse' })
  window.dispatchEvent(new PointerEvent('pointermove', { clientX: to.x, clientY: to.y }))
  window.dispatchEvent(new PointerEvent('pointerup', { clientX: to.x, clientY: to.y }))
}

function storedRoot(todos: ReturnType<typeof useTodos>, text: string) {
  const row = todos.todos.value.find((t) => t.value.text === text)
  return Boolean(row) && !row?.value.parent
}

function rejectPutsOf(rkey: string) {
  const table = getDb().todos
  const put = table.put.bind(table)
  return vi
    .spyOn(table, 'put')
    .mockImplementation((row) => (row.rkey === rkey ? Dexie.Promise.reject(new Error('disk full')) : put(row)))
}

function parentOf(todos: ReturnType<typeof useTodos>, text: string) {
  const row = todos.todos.value.find((t) => t.value.text === text)
  return todos.todos.value.find((t) => t.rkey === row?.value.parent)?.value.text ?? null
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('TaskList', () => {
  it('cancels a task drag without moving anything when it unmounts', async () => {
    signIn()
    const todos = await inSetup(() => useTodos())
    await todos.load()
    const list = todos.activeListId.value
    await todos.addTodo('Stay put')
    const transfer = vi.spyOn(todos, 'transferTodo')
    const cancelFrame = vi.spyOn(window, 'cancelAnimationFrame')
    const wrapper = await mountSuspended(TaskList, { props: { board: true, listId: list } })

    const handle = wrapper.find('[data-drag-handle]')
    await handle.trigger('pointerdown', { button: 0, clientX: 10, clientY: 10, pointerType: 'mouse' })
    window.dispatchEvent(new PointerEvent('pointermove', { clientX: 40, clientY: 30 }))
    expect(useBoardDrop().value).not.toBeNull()

    const removeListener = vi.spyOn(window, 'removeEventListener')
    wrapper.unmount()

    expect(useBoardDrop().value).toBeNull()
    expect(cancelFrame).toHaveBeenCalled()
    expect(removeListener).toHaveBeenCalledWith('pointerup', expect.any(Function))
    window.dispatchEvent(new PointerEvent('pointerup', { clientX: 40, clientY: 30 }))
    expect(transfer).not.toHaveBeenCalled()
    expect(todos.todos.value.map((t) => [t.value.text, t.value.list])).toEqual([['Stay put', list]])
  })

  it('still saves a dropped task when the list unmounts while it settles', async () => {
    signIn()
    const todos = await inSetup(() => useTodos())
    await todos.load()
    const list = todos.activeListId.value
    await todos.addTodo('Second')
    await todos.addTodo('First')
    const wrapper = await mountSuspended(TaskList, { props: { listId: list } })

    const handles = wrapper.findAll('[data-drag-handle]')
    await handles[1]!.trigger('pointerdown', { button: 0, clientX: 10, clientY: 10, pointerType: 'mouse' })
    window.dispatchEvent(new PointerEvent('pointermove', { clientX: 10, clientY: 0 }))
    window.dispatchEvent(new PointerEvent('pointerup', { clientX: 10, clientY: 0 }))
    wrapper.unmount()

    await vi.waitFor(() => {
      const open = todos.todos.value
        .filter((t) => !t.value.done)
        .toSorted((a, b) => (a.value.order ?? 0) - (b.value.order ?? 0))
      expect(open.map((t) => t.value.text)).toEqual(['Second', 'First'])
    })
  })

  it('makes a task a subtask when it is dropped onto the middle of another', async () => {
    signIn()
    const todos = await inSetup(() => useTodos())
    await todos.load()
    await todos.addTodo('Tickets')
    await todos.addTodo('Trip')
    const wrapper = await mountSuspended(TaskList, { props: { listId: todos.activeListId.value } })
    stackRows()

    const handles = wrapper.findAll('[data-drag-handle]')
    await dragHandle(handles[1]!, { x: 10, y: rowCenter(1) }, { x: 10, y: rowCenter(0) })

    await vi.waitFor(() => expect(parentOf(todos, 'Tickets')).toBe('Trip'))
    await vi.waitFor(() => expect(wrapper.find('[role="status"]').text()).toBe('Tickets is now a subtask of Trip.'))
  })

  it('puts a task back and announces nothing when its target moves into it during the drop', async () => {
    signIn()
    const todos = await inSetup(() => useTodos())
    await todos.load()
    await todos.addTodo('Home')
    const tickets = (await todos.addTodo('Tickets'))!
    const trip = (await todos.addTodo('Trip'))!
    const wrapper = await mountSuspended(TaskList, { props: { listId: todos.activeListId.value } })
    stackRows()

    const handles = wrapper.findAll('[data-drag-handle]')
    await dragHandle(handles[1]!, { x: 10, y: rowCenter(1) }, { x: 10, y: rowCenter(0) })
    await todos.setParent(trip, tickets)

    await vi.waitFor(() => expect(wrapper.find('.task-item-nested').exists()).toBe(false))
    await vi.waitFor(() => {
      const roots = wrapper.findAll('[data-open-tasks] > .task-item > .task-item-inner > .task-row .todo-text')
      expect(roots.map((node) => node.text())).toEqual(['Tickets', 'Home'])
    })
    expect(parentOf(todos, 'Tickets')).toBeNull()
    expect(wrapper.find('[role="status"]').text()).not.toContain('subtask')
  })

  it('shows tasks that were nested into each other on two devices', async () => {
    signIn()
    const todos = await inSetup(() => useTodos())
    await todos.load()
    const list = todos.activeListId.value
    const task = (rkey: string, parent: string) => ({
      rkey,
      value: { list, text: rkey, done: false, parent, order: 0, createdAt: new Date(0).toISOString() },
      synced: true,
    })
    await getDb().todos.bulkPut([task('trip', 'home'), task('home', 'trip')])
    await todos.refresh()
    const wrapper = await mountSuspended(TaskList, { props: { listId: list } })

    const texts = wrapper.findAll('[data-open-tasks] > .task-item .todo-text').map((node) => node.text())
    expect(texts.toSorted()).toEqual(['home', 'trip'])
  })

  it('only reorders when a task is dropped near the edge of another', async () => {
    signIn()
    const todos = await inSetup(() => useTodos())
    await todos.load()
    await todos.addTodo('Tickets')
    await todos.addTodo('Trip')
    const wrapper = await mountSuspended(TaskList, { props: { listId: todos.activeListId.value } })
    stackRows()

    const handles = wrapper.findAll('[data-drag-handle]')
    await dragHandle(handles[1]!, { x: 10, y: rowCenter(1) }, { x: 10, y: 2 })

    await vi.waitFor(() => {
      const open = todos.todos.value.toSorted((a, b) => a.value.order! - b.value.order!)
      expect(open.map((t) => t.value.text)).toEqual(['Tickets', 'Trip'])
    })
    expect(parentOf(todos, 'Tickets')).toBeNull()
  })

  it('leaves everything in place when a drag onto a task is cancelled', async () => {
    signIn()
    const todos = await inSetup(() => useTodos())
    await todos.load()
    await todos.addTodo('Tickets')
    await todos.addTodo('Trip')
    const wrapper = await mountSuspended(TaskList, { props: { listId: todos.activeListId.value } })
    stackRows()

    const handle = wrapper.findAll('[data-drag-handle]')[1]!
    await handle.trigger('pointerdown', { button: 0, clientX: 10, clientY: rowCenter(1), pointerType: 'mouse' })
    window.dispatchEvent(new PointerEvent('pointermove', { clientX: 10, clientY: rowCenter(0) }))
    await nextTick()
    expect(wrapper.find('.task-nest-badge').text()).toBe('Subtask of “Trip”')
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))

    await vi.waitFor(() => expect(wrapper.find('.task-item-lifted').exists()).toBe(false))
    expect(storedRoot(todos, 'Tickets')).toBe(true)
  })

  it('folds the subtasks of a dragged task into a counter while it hovers over another task', async () => {
    signIn()
    const todos = await inSetup(() => useTodos())
    await todos.load()
    const bags = (await todos.addTodo('Bags'))!
    await todos.addTodo('Socks', { parent: bags })
    await todos.addTodo('Shirts', { parent: bags })
    await todos.addTodo('Trip')
    const wrapper = await mountSuspended(TaskList, { props: { listId: todos.activeListId.value } })
    stackRows()

    const handle = wrapper.findAll('[data-drag-handle]')[1]!
    await handle.trigger('pointerdown', { button: 0, clientX: 10, clientY: rowCenter(1), pointerType: 'mouse' })
    window.dispatchEvent(new PointerEvent('pointermove', { clientX: 10, clientY: rowCenter(0) }))
    await nextTick()
    expect(wrapper.find('.task-item-folded').exists()).toBe(true)
    expect(wrapper.find('.task-item-folded [data-task-depth]').attributes('aria-label')).toBe(
      'Open Bags as a list, 0 of 2 subtasks done',
    )
    window.dispatchEvent(new PointerEvent('pointerup', { clientX: 10, clientY: rowCenter(0) }))

    await vi.waitFor(() => expect(parentOf(todos, 'Bags')).toBe('Trip'))
    expect(parentOf(todos, 'Socks')).toBe('Bags')
    await vi.waitFor(() => expect(wrapper.find('[data-todo] [data-task-depth]').text()).toBe('0/2'))
  })

  it('drops a task into a subtask so it disappears into the counter of that subtask', async () => {
    signIn()
    const todos = await inSetup(() => useTodos())
    await todos.load()
    await todos.addTodo('Socks')
    const trip = (await todos.addTodo('Trip'))!
    await todos.addTodo('Bags', { parent: trip })
    const wrapper = await mountSuspended(TaskList, { props: { listId: todos.activeListId.value } })
    stackRows()

    const handle = wrapper.findAll('[data-drag-handle]').at(-1)!
    await dragHandle(handle, { x: 10, y: rowCenter(2) }, { x: 10, y: rowCenter(1) })

    await vi.waitFor(() => expect(parentOf(todos, 'Socks')).toBe('Bags'))
    await vi.waitFor(() => expect(wrapper.find('[role="status"]').text()).toBe('Socks is now a subtask of Bags.'))
    expect(wrapper.findAll('.todo-text').map((node) => node.text())).toEqual(['Trip', 'Bags'])
    expect(wrapper.find('[data-task-depth]').text()).toBe('0/1')
  })

  it('moves a subtask into another subtask by dropping it onto its middle', async () => {
    signIn()
    const todos = await inSetup(() => useTodos())
    await todos.load()
    const trip = (await todos.addTodo('Trip'))!
    await todos.addTodo('Bags', { parent: trip })
    await todos.addTodo('Socks', { parent: trip })
    const wrapper = await mountSuspended(TaskList, { props: { listId: todos.activeListId.value } })
    stackRows()

    const handle = wrapper.findAll('.task-subtask [data-drag-handle]')[1]!
    await dragHandle(handle, { x: 100, y: rowCenter(2) }, { x: 100, y: rowCenter(1) })

    await vi.waitFor(() => expect(parentOf(todos, 'Socks')).toBe('Bags'))
    expect(wrapper.findAll('.todo-text').map((node) => node.text())).toEqual(['Trip', 'Bags'])
  })

  it('turns a subtask into a main task when it is pulled to the side', async () => {
    signIn()
    const todos = await inSetup(() => useTodos())
    await todos.load()
    const trip = (await todos.addTodo('Trip'))!
    await todos.addTodo('Passport', { parent: trip })
    const wrapper = await mountSuspended(TaskList, { props: { listId: todos.activeListId.value } })
    stackRows()

    const handle = wrapper.find(`[data-todo] .task-subtask [data-drag-handle], .task-subtask [data-drag-handle]`)
    await dragHandle(handle, { x: 100, y: rowCenter(1) }, { x: 60, y: rowCenter(1) })

    await vi.waitFor(() => expect(parentOf(todos, 'Passport')).toBeNull())
    await vi.waitFor(() => expect(wrapper.find('[role="status"]').text()).toBe('Passport is now a main task.'))
  })

  it('moves a subtask into another main task', async () => {
    signIn()
    const todos = await inSetup(() => useTodos())
    await todos.load()
    await todos.addTodo('Home')
    const trip = (await todos.addTodo('Trip'))!
    await todos.addTodo('Passport', { parent: trip })
    const wrapper = await mountSuspended(TaskList, { props: { listId: todos.activeListId.value } })
    stackRows()

    const handle = wrapper.find('.task-subtask [data-drag-handle]')
    await dragHandle(handle, { x: 100, y: rowCenter(1) }, { x: 100, y: rowCenter(2) })

    await vi.waitFor(() => expect(parentOf(todos, 'Passport')).toBe('Home'))
  })

  it('reorders subtasks with the arrow keys and keeps the focus on the handle', async () => {
    signIn()
    const todos = await inSetup(() => useTodos())
    await todos.load()
    const trip = (await todos.addTodo('Trip'))!
    await todos.addTodo('Passport', { parent: trip })
    await todos.addTodo('Tickets', { parent: trip })
    const wrapper = await mountSuspended(TaskList, {
      props: { listId: todos.activeListId.value },
      attachTo: document.body,
    })

    await wrapper.findAll('.task-subtask [data-drag-handle]')[1]!.trigger('keydown', { key: 'ArrowUp' })

    await vi.waitFor(() => {
      const children = todos.todos.value
        .filter((t) => t.value.parent === trip)
        .toSorted((a, b) => a.value.order! - b.value.order!)
      expect(children.map((t) => t.value.text)).toEqual(['Tickets', 'Passport'])
    })
    await vi.waitFor(() => expect(document.activeElement?.getAttribute('aria-label')).toBe('Reorder Tickets'))
    wrapper.unmount()
  })

  it('tells the user and puts the task back when saving a drop fails', async () => {
    signIn()
    const todos = await inSetup(() => useTodos())
    await todos.load()
    const tickets = (await todos.addTodo('Tickets'))!
    await todos.addTodo('Trip')
    const wrapper = await mountSuspended(TaskList, { props: { listId: todos.activeListId.value } })
    stackRows()
    const spy = rejectPutsOf(tickets)

    const handles = wrapper.findAll('[data-drag-handle]')
    await dragHandle(handles[1]!, { x: 10, y: rowCenter(1) }, { x: 10, y: rowCenter(0) })

    await vi.waitFor(() =>
      expect(useToast().toasts.value.map((toast) => toast.title)).toContain("Couldn't move Tickets. Try again."),
    )
    spy.mockRestore()
    expect(storedRoot(todos, 'Tickets')).toBe(true)
    await vi.waitFor(() => expect(wrapper.find('.task-sublist').exists()).toBe(false))
    expect(wrapper.find('[role="status"]').text()).not.toContain('subtask')
  })

  it('tells the user and keeps the order when reordering a main task fails', async () => {
    signIn()
    const todos = await inSetup(() => useTodos())
    await todos.load()
    const second = (await todos.addTodo('Second'))!
    await todos.addTodo('First')
    const wrapper = await mountSuspended(TaskList, { props: { listId: todos.activeListId.value } })
    const spy = rejectPutsOf(second)

    await wrapper.findAll('[data-drag-handle]')[1]!.trigger('keydown', { key: 'ArrowUp' })

    await vi.waitFor(() =>
      expect(useToast().toasts.value.map((toast) => toast.title)).toContain("Couldn't move Second. Try again."),
    )
    spy.mockRestore()
    await vi.waitFor(() =>
      expect(wrapper.findAll('.todo-text').map((node) => node.text())).toEqual(['First', 'Second']),
    )
  })

  it('removes the preview of a keyboard move of a subtask when saving it fails', async () => {
    signIn()
    const todos = await inSetup(() => useTodos())
    await todos.load()
    const trip = (await todos.addTodo('Trip'))!
    await todos.addTodo('Passport', { parent: trip })
    const tickets = (await todos.addTodo('Tickets', { parent: trip }))!
    const wrapper = await mountSuspended(TaskList, { props: { listId: todos.activeListId.value } })
    const spy = rejectPutsOf(tickets)

    await wrapper.findAll('.task-subtask [data-drag-handle]')[1]!.trigger('keydown', { key: 'ArrowUp' })

    await vi.waitFor(() =>
      expect(useToast().toasts.value.map((toast) => toast.title)).toContain("Couldn't move Tickets. Try again."),
    )
    spy.mockRestore()
    await vi.waitFor(() =>
      expect(wrapper.findAll('.task-sublist .todo-text').map((node) => node.text())).toEqual(['Passport', 'Tickets']),
    )
  })

  it('does not lift a completed subtask on a long press', async () => {
    signIn()
    const todos = await inSetup(() => useTodos())
    await todos.load()
    const trip = (await todos.addTodo('Trip'))!
    const passport = (await todos.addTodo('Passport', { parent: trip }))!
    await todos.toggleTodo(passport)
    const wrapper = await mountSuspended(TaskList, { props: { listId: todos.activeListId.value } })
    stackRows()

    vi.useFakeTimers()
    try {
      await wrapper
        .find('.task-sublist > .task-item')
        .trigger('pointerdown', { clientX: 100, clientY: rowCenter(1), pointerId: 1, pointerType: 'touch' })
      vi.advanceTimersByTime(500)
    } finally {
      vi.useRealTimers()
    }
    await nextTick()
    expect(wrapper.find('.task-item-lifted').exists()).toBe(false)
  })
})
