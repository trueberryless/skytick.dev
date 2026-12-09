import { mountSuspended } from '@nuxt/test-utils/runtime'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ListHeader from '~/components/ListHeader.vue'
import TaskComposer from '~/components/TaskComposer.vue'
import TaskDetails from '~/components/TaskDetails.vue'
import TaskList from '~/components/TaskList.vue'
import TaskTrail from '~/components/TaskTrail.vue'
import { inSetup } from '../support/nuxt'
import { signIn } from '../support/session'
import '../support/reset'

async function setup() {
  signIn()
  const result = await inSetup(() => ({ todos: useTodos(), router: useRouter(), focus: useFocusedTask() }))
  await result.todos.load()
  return result
}

async function chain<const T extends string[]>(
  todos: ReturnType<typeof useTodos>,
  names: T,
): Promise<{ [K in keyof T]: string }> {
  const keys: string[] = []
  for (const name of names) keys.push((await todos.addTodo(name, keys.length ? { parent: keys.at(-1) } : {}))!)
  return keys as { [K in keyof T]: string }
}

function stackRows() {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    let root = this as Element
    while (root.parentElement) root = root.parentElement
    const all = Array.from(root.querySelectorAll('[data-todo]'))
    const own = this.matches('[data-todo]') ? [this] : Array.from(this.querySelectorAll('[data-todo]'))
    const indexes = own.map((row) => all.indexOf(row)).filter((index) => index >= 0)
    if (!indexes.length) return new DOMRect(0, 0, 0, 0)
    const top = Math.min(...indexes) * 40
    return new DOMRect(0, top, 300, (Math.max(...indexes) + 1) * 40 - top)
  })
}

function textsOf(wrapper: { findAll: (selector: string) => { text: () => string }[] }, selector: string) {
  return wrapper.findAll(selector).map((node) => node.text())
}

afterEach(async () => {
  const router = await inSetup(() => useRouter())
  await router.replace('/')
  vi.restoreAllMocks()
})

describe('a task opened as a list', () => {
  it('shows its subtasks as the list, their subtasks below them and deeper ones as a counter', async () => {
    const { todos } = await setup()
    const [trip, packing, bags] = await chain(todos, ['Trip', 'Packing', 'Bags', 'Socks'])
    await todos.addTodo('Milk')
    await todos.addTodo('Shirts', { parent: bags })
    const wrapper = await mountSuspended(TaskList, {
      props: { listId: todos.activeListId.value },
      route: `/?task=${trip}`,
    })

    expect(textsOf(wrapper, '[data-open-tasks] > .task-item > .task-item-inner > .task-row .todo-text')).toEqual([
      'Packing',
    ])
    expect(textsOf(wrapper, '.task-sublist .todo-text')).toEqual(['Bags'])
    expect(wrapper.find(`[data-todo="${packing}"] [data-task-depth]`).exists()).toBe(false)
    expect(wrapper.find(`[data-todo="${bags}"] [data-task-depth]`).text()).toBe('0/2')
  })

  it('opens a subtask with a counter as the list', async () => {
    const { todos, router } = await setup()
    const [, , bags] = await chain(todos, ['Trip', 'Packing', 'Bags', 'Socks'])
    const trip = todos.todos.value.find((x) => x.value.text === 'Trip')!.rkey
    const wrapper = await mountSuspended(TaskList, {
      props: { listId: todos.activeListId.value },
      route: `/?task=${trip}`,
    })

    await wrapper.find(`[data-todo="${bags}"] [data-task-depth]`).trigger('click')

    await vi.waitFor(() => expect(router.currentRoute.value.query.task).toBe(bags))
    await vi.waitFor(() => expect(textsOf(wrapper, '.todo-text')).toEqual(['Socks']))
  })

  it('invites to add the first subtask when the opened task has none', async () => {
    const { todos } = await setup()
    const trip = (await todos.addTodo('Trip'))!
    const wrapper = await mountSuspended(TaskList, {
      props: { listId: todos.activeListId.value },
      route: `/?task=${trip}`,
    })

    expect(wrapper.find('.task-empty').text()).toContain('No subtasks yet')
  })

  it('reorders the subtasks of the opened task by dragging', async () => {
    const { todos } = await setup()
    const trip = (await todos.addTodo('Trip'))!
    await todos.addTodo('Passport', { parent: trip })
    await todos.addTodo('Tickets', { parent: trip })
    const wrapper = await mountSuspended(TaskList, {
      props: { listId: todos.activeListId.value },
      route: `/?task=${trip}`,
    })

    await wrapper.findAll('[data-drag-handle]')[1]!.trigger('keydown', { key: 'ArrowUp' })

    await vi.waitFor(() => {
      const children = todos.todos.value
        .filter((t) => t.value.parent === trip)
        .toSorted((a, b) => a.value.order! - b.value.order!)
      expect(children.map((t) => t.value.text)).toEqual(['Tickets', 'Passport'])
    })
  })

  it('drops a repeat that was picked before a task was opened', async () => {
    const { todos, router } = await setup()
    const trip = (await todos.addTodo('Trip'))!
    const wrapper = await mountSuspended(TaskComposer, { props: { listId: todos.activeListId.value } })
    wrapper
      .findComponent({ name: 'RecurrencePicker' })
      .vm.$emit('update:modelValue', { freq: 'daily', interval: 1, startOn: '2026-12-09' })
    await nextTick()
    expect(wrapper.find('.list-hint').exists()).toBe(true)

    await router.push({ query: { task: trip } })
    await vi.waitFor(() => expect(wrapper.findComponent({ name: 'RecurrencePicker' }).exists()).toBe(false))
    expect(wrapper.find('.list-hint').exists()).toBe(false)
    await wrapper.find('input[type="text"]').setValue('Tickets')
    await wrapper.find('form').trigger('submit')

    await vi.waitFor(() => expect(todos.todos.value.find((t) => t.value.text === 'Tickets')?.value.parent).toBe(trip))
    expect(todos.rules.value).toHaveLength(0)
  })

  it('saves a pulled-out subtask under the task that was open when the drag started', async () => {
    const { todos, router } = await setup()
    const [, packing, clothes, socks] = await chain(todos, ['Trip', 'Packing', 'Clothes', 'Socks'])
    const wrapper = await mountSuspended(TaskList, {
      props: { listId: todos.activeListId.value },
      route: `/?task=${packing}`,
    })
    stackRows()

    const handle = wrapper.find(`[data-todo="${socks}"] [data-drag-handle]`)
    await handle.trigger('pointerdown', { button: 0, clientX: 100, clientY: 60, pointerType: 'mouse' })
    window.dispatchEvent(new PointerEvent('pointermove', { clientX: 60, clientY: 60 }))
    window.dispatchEvent(new PointerEvent('pointerup', { clientX: 60, clientY: 60 }))
    await router.replace({ query: {} })

    await vi.waitFor(() => expect(todos.todos.value.find((t) => t.rkey === socks)?.value.parent).toBe(packing))
    expect(clothes).toBeTruthy()
  })

  it('adds new tasks first inside the opened task', async () => {
    const { todos } = await setup()
    const trip = (await todos.addTodo('Trip'))!
    await todos.addTodo('Passport', { parent: trip })
    const wrapper = await mountSuspended(TaskComposer, {
      props: { listId: todos.activeListId.value },
      route: `/?task=${trip}`,
    })

    const input = wrapper.find('input[type="text"]')
    expect(input.attributes('aria-label')).toBe('Add a subtask to Trip')
    await input.setValue('Tickets')
    await wrapper.find('form').trigger('submit')

    await vi.waitFor(() => {
      const children = todos.todos.value
        .filter((t) => t.value.parent === trip)
        .toSorted((a, b) => a.value.order! - b.value.order!)
      expect(children.map((t) => t.value.text)).toEqual(['Tickets', 'Passport'])
    })
  })
})

describe('TaskTrail', () => {
  it('folds a deep path into the parent and goes up one level at a time', async () => {
    const { todos, router } = await setup()
    const keys = await chain(todos, ['Home', 'Garden', 'Shed', 'Tools', 'Saw'])
    const wrapper = await mountSuspended(TaskTrail, {
      props: { listId: todos.activeListId.value },
      route: `/?task=${keys[4]}`,
    })

    expect(wrapper.find('nav').attributes('aria-label')).toBe('Task path')
    expect(textsOf(wrapper, '[data-trail-text]')).toEqual(['Tools', 'Saw'])
    expect(wrapper.find('[aria-label="More tasks in the path"]').exists()).toBe(true)
    expect(wrapper.find('[aria-current="page"]').text()).toBe('Saw')
    expect(wrapper.find('[aria-label^="All tasks in"]').exists()).toBe(false)

    await wrapper.find('[aria-label="Back to Tools"]').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.query.task).toBe(keys[3]))
  })

  it('keeps the first task of the path visible when there is room for it', async () => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(private readonly report: ResizeObserverCallback) {}
        observe(target: Element) {
          this.report([{ target, contentRect: new DOMRect(0, 0, 600, 28) } as ResizeObserverEntry], this as never)
        }
        unobserve() {}
        disconnect() {}
      },
    )
    const { todos } = await setup()
    const keys = await chain(todos, ['Home', 'Garden', 'Shed', 'Tools', 'Saw'])
    const wrapper = await mountSuspended(TaskTrail, {
      props: { listId: todos.activeListId.value },
      route: `/?task=${keys[4]}`,
    })

    await vi.waitFor(() => expect(textsOf(wrapper, '[data-trail-text]')).toEqual(['Home', 'Tools', 'Saw']))
  })

  it('goes back to the whole list from a main task and opens the details of the opened task', async () => {
    const { todos, router } = await setup()
    const [trip] = await chain(todos, ['Trip'])
    const wrapper = await mountSuspended(TaskTrail, {
      props: { listId: todos.activeListId.value },
      route: `/?task=${trip}`,
    })

    expect(textsOf(wrapper, '[data-trail-text]')).toEqual(['Trip'])
    await wrapper.find('[data-trail-current]').trigger('click')
    expect(useTaskDetails().value).toBe(trip)

    await wrapper.find('[aria-label="Back to Tasks"]').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.query.task).toBeUndefined())
  })

  it('shows nothing for a list that does not hold the opened task', async () => {
    const { todos } = await setup()
    const [trip] = await chain(todos, ['Trip'])
    const other = (await todos.addList('Errands'))!
    const wrapper = await mountSuspended(TaskTrail, { props: { listId: other }, route: `/?task=${trip}` })

    expect(wrapper.find('nav').exists()).toBe(false)
  })
})

describe('ListHeader', () => {
  it('links the list name back to the whole list while a task of it is open', async () => {
    const { todos, router } = await setup()
    const [trip] = await chain(todos, ['Trip'])
    const wrapper = await mountSuspended(ListHeader, {
      props: { listId: todos.activeListId.value },
      route: `/?task=${trip}`,
    })

    const home = wrapper.find('h1 a')
    expect(home.attributes('aria-label')).toBe('All tasks in Tasks')
    expect(home.text()).toBe('Tasks')
    await home.trigger('click', { button: 0 })
    await vi.waitFor(() => expect(router.currentRoute.value.query.task).toBeUndefined())
    await vi.waitFor(() => expect(wrapper.find('h1 a').exists()).toBe(false))
    expect(wrapper.find('h1').text()).toBe('Tasks')
  })
})

describe('useFocusedTask', () => {
  it('goes back in history when leaving to the task it came from', async () => {
    const { todos, router, focus } = await setup()
    const [trip, packing] = await chain(todos, ['Trip', 'Packing'])
    await focus.focusTask(trip)
    await focus.focusTask(packing)
    const back = vi.spyOn(router, 'back')

    await focus.focusTask(trip, false)

    expect(back).toHaveBeenCalled()
    expect(focus.focused.value).toBe(trip)
    expect(focus.hrefFor(null)).toBe('/')
  })
})

describe('TaskDetails', () => {
  it('offers every other task in the list by its path and opens the task as a list', async () => {
    const { todos, router } = await setup()
    const [, packing] = await chain(todos, ['Trip', 'Packing', 'Bags'])
    await chain(todos, ['Home', 'Garden', 'Shed', 'Tools'])
    useTaskDetails().value = packing
    const wrapper = await mountSuspended(TaskDetails, { attachTo: document.body })

    const options = Array.from(document.querySelectorAll<HTMLOptionElement>('[data-task-details] select option'))
      .map((option) => option.textContent?.trim())
      .filter((text) => text?.startsWith('Subtask'))
    expect(options).toEqual([
      'Subtask of “Home”',
      'Subtask of “Home › Garden”',
      'Subtask of “Home › Garden › Shed”',
      'Subtask of “Home › … › Shed › Tools”',
      'Subtask of “Trip”',
    ])
    expect(document.querySelector('[data-task-details] ul[role="list"]')?.textContent).toContain('Bags')

    document.querySelector<HTMLButtonElement>('.details-open-list')!.click()
    await vi.waitFor(() => expect(router.currentRoute.value.query.task).toBe(packing))
    expect(useTaskDetails().value).toBeNull()
    wrapper.unmount()
  })
})
