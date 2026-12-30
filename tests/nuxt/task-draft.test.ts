import { mountSuspended } from '@nuxt/test-utils/runtime'
import { afterEach, describe, expect, it, vi } from 'vitest'
import TaskComposer from '~/components/TaskComposer.vue'
import TaskDetails from '~/components/TaskDetails.vue'
import { STARRED_VIEW } from '~/composables/useTodos'
import { getDb } from '~/utils/db'
import { inSetup } from '../support/nuxt'
import { signIn } from '../support/session'
import '../support/reset'

const PARKED = 'skytick-draft:'

let unmount: (() => void) | undefined

async function setup() {
  signIn()
  const result = await inSetup(() => ({
    auto: useAutoAdd(),
    router: useRouter(),
    toast: useToast(),
    todos: useTodos(),
  }))
  await result.todos.load()
  result.toast.clear()
  return result
}

async function mountComposer(listId: string, options: { compact?: boolean; route?: string } = {}) {
  const wrapper = await mountSuspended(TaskComposer, {
    props: { compact: options.compact, listId },
    ...(options.route ? { route: options.route } : {}),
    attachTo: document.body,
  })
  unmount = () => wrapper.unmount()
  const input = wrapper.find<HTMLInputElement>('input[type="text"]')
  return { input, plus: wrapper.find('.composer-icon'), wrapper }
}

function press(target: Element, { cancel = false, click = true } = {}) {
  target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
  target.dispatchEvent(new PointerEvent(cancel ? 'pointercancel' : 'pointerup', { bubbles: true }))
  if (click && !cancel) target.dispatchEvent(new MouseEvent('click', { bubbles: true }))
}

function pressUndo(toast: ReturnType<typeof useToast>) {
  const [action] = toast.toasts.value[0]!.actions!
  const onClick = action!.onClick as (event: MouseEvent) => void
  onClick(new MouseEvent('click'))
}

function setVisibility(state: DocumentVisibilityState) {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state)
  document.dispatchEvent(new Event('visibilitychange'))
}

function settle() {
  return new Promise((resolve) => setTimeout(resolve))
}

function parkedKeys() {
  return Object.keys(localStorage).filter((key) => key.startsWith(PARKED))
}

afterEach(async () => {
  unmount?.()
  unmount = undefined
  const router = await inSetup(() => useRouter())
  await router.replace('/')
  vi.restoreAllMocks()
})

describe('TaskComposer', () => {
  it('lights up the plus once there is text and adds the task with it', async () => {
    const { todos, toast } = await setup()
    const { input, plus, wrapper } = await mountComposer(todos.activeListId.value)

    expect(plus.element.tagName).toBe('BUTTON')
    expect(plus.attributes('type')).toBe('submit')
    expect(plus.attributes('aria-label')).toBe('Add a task…')
    expect(plus.classes()).not.toContain('composer-icon-ready')
    await input.setValue('   ')
    expect(plus.classes()).not.toContain('composer-icon-ready')
    await input.setValue('Milk')
    expect(plus.classes()).toContain('composer-icon-ready')
    expect(todos.todos.value).toHaveLength(0)

    await wrapper.find('form').trigger('submit')
    await vi.waitFor(() => expect(todos.todos.value.map((x) => x.value.text)).toEqual(['Milk']))
    expect(input.element.value).toBe('')
    expect(document.activeElement).toBe(input.element)
    expect(plus.classes()).not.toContain('composer-icon-ready')
    expect(toast.toasts.value).toHaveLength(0)
  })

  it('focuses the field when the plus is used without text', async () => {
    const { todos } = await setup()
    const { input, wrapper } = await mountComposer(todos.activeListId.value)

    await wrapper.find('form').trigger('submit')

    expect(document.activeElement).toBe(input.element)
    expect(todos.todos.value).toHaveLength(0)
  })

  it('lights up while an input method is still composing', async () => {
    const { todos } = await setup()
    const { input, plus } = await mountComposer(todos.activeListId.value)

    await input.trigger('compositionstart')
    input.element.value = 'Mil'
    await input.trigger('input', { isComposing: true })

    expect(plus.classes()).toContain('composer-icon-ready')
  })

  it('writes nothing while typing', async () => {
    const { todos } = await setup()
    const { input } = await mountComposer(todos.activeListId.value)
    const before = await getDb().outbox.count()

    for (const text of ['M', 'Mi', 'Mil', 'Milk']) await input.setValue(text)

    expect(todos.todos.value).toHaveLength(0)
    expect(await getDb().outbox.count()).toBe(before)
  })

  it('adds the task when the field loses focus and takes it back with Undo', async () => {
    const { todos, toast } = await setup()
    const { input } = await mountComposer(todos.activeListId.value)
    input.element.focus()
    await input.setValue('Milk')
    input.element.blur()

    await vi.waitFor(() => expect(toast.toasts.value).toHaveLength(1))
    expect(todos.todos.value.map((x) => x.value.text)).toEqual(['Milk'])
    expect(toast.toasts.value[0]).toMatchObject({ description: 'Milk', title: 'Task added' })
    await todos.addTodo('Bread')

    pressUndo(toast)
    await vi.waitFor(() => expect(todos.todos.value.map((x) => x.value.text)).toEqual(['Bread']))
  })

  it('adds the task once when Enter is followed by leaving', async () => {
    const { todos, toast } = await setup()
    const { input, wrapper } = await mountComposer(todos.activeListId.value)
    input.element.focus()
    await input.setValue('Milk')
    await wrapper.find('form').trigger('submit')
    input.element.blur()
    press(document.body)
    await settle()
    await todos.addTodo('Last')

    expect(todos.todos.value.filter((x) => x.value.text === 'Milk')).toHaveLength(1)
    expect(toast.toasts.value).toHaveLength(0)
  })

  it('drops the text with Escape, but not while composing', async () => {
    const { todos } = await setup()
    const { input } = await mountComposer(todos.activeListId.value)
    input.element.focus()
    await input.setValue('Milk')

    await input.trigger('keydown', { isComposing: true, key: 'Escape' })
    expect(input.element.value).toBe('Milk')
    await input.trigger('keydown', { key: 'Escape' })
    expect(input.element.value).toBe('')
    expect(document.activeElement).not.toBe(input.element)
    await settle()
    expect(todos.todos.value).toHaveLength(0)
  })

  it('adds nothing when only spaces are left behind', async () => {
    const { todos } = await setup()
    const { input } = await mountComposer(todos.activeListId.value)
    input.element.focus()
    await input.setValue('   ')
    input.element.blur()

    await vi.waitFor(() => expect(input.element.value).toBe(''))
    expect(todos.todos.value).toHaveLength(0)
  })

  it('waits for the press outside to finish before the list changes', async () => {
    const { todos } = await setup()
    const { input } = await mountComposer(todos.activeListId.value)
    input.element.focus()
    await input.setValue('Milk')

    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    input.element.blur()
    await settle()
    await settle()
    expect(input.element.value).toBe('Milk')

    document.body.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))
    await settle()
    expect(input.element.value).toBe('Milk')
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await vi.waitFor(() => expect(todos.todos.value).toHaveLength(1))
  })

  it('stays open while the page is scrolled', async () => {
    const { todos } = await setup()
    const { input } = await mountComposer(todos.activeListId.value)
    input.element.focus()
    await input.setValue('Milk')

    press(document.body, { cancel: true })
    await settle()

    expect(input.element.value).toBe('Milk')
  })

  it('adds the task after a tap that never becomes a click', async () => {
    const { todos } = await setup()
    const { input } = await mountComposer(todos.activeListId.value)
    await input.setValue('Milk')

    press(document.body, { click: false })

    await vi.waitFor(() => expect(todos.todos.value).toHaveLength(1))
  })

  it('keeps the text while a date is picked and after the picker closes', async () => {
    const { todos } = await setup()
    const { input, wrapper } = await mountComposer(todos.activeListId.value)
    const due = wrapper.findComponent({ name: 'DuePicker' })
    input.element.focus()
    await input.setValue('Dentist')

    due.vm.$emit('update:open', true)
    await nextTick()
    input.element.blur()
    press(document.body)
    await settle()
    expect(input.element.value).toBe('Dentist')

    due.vm.$emit('update:modelValue', '2030-01-02')
    due.vm.$emit('update:open', false)
    await nextTick()
    await settle()
    expect(input.element.value).toBe('Dentist')

    press(document.body)
    await vi.waitFor(() => expect(todos.todos.value).toHaveLength(1))
    expect(todos.todos.value[0]!.value).toMatchObject({ dueOn: '2030-01-02', text: 'Dentist' })
  })

  it('adds the task when the picker is left for something else', async () => {
    const { todos } = await setup()
    const { input, wrapper } = await mountComposer(todos.activeListId.value)
    const due = wrapper.findComponent({ name: 'DuePicker' })
    const elsewhere = document.body.appendChild(document.createElement('button'))
    await input.setValue('Dentist')
    due.vm.$emit('update:open', true)
    await nextTick()
    elsewhere.focus()
    due.vm.$emit('update:open', false)

    await vi.waitFor(() => expect(todos.todos.value).toHaveLength(1))
    elsewhere.remove()
  })

  it('keeps the field focused when a control next to it is pressed', async () => {
    const { todos } = await setup()
    const { input, wrapper } = await mountComposer(todos.activeListId.value)
    const star = wrapper.find('button[aria-label="Star"]').element
    const onStar = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    const onInput = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    star.dispatchEvent(onStar)
    input.element.dispatchEvent(onInput)

    expect(onStar.defaultPrevented).toBe(true)
    expect(onInput.defaultPrevented).toBe(false)
  })

  it('adds the text to the list it was written for', async () => {
    const { todos } = await setup()
    const first = todos.activeListId.value
    const second = (await todos.addList('Work'))!
    const { input, wrapper } = await mountComposer(first)
    await input.setValue('Milk')
    await wrapper.setProps({ listId: second })

    await vi.waitFor(() => expect(todos.todos.value).toHaveLength(1))
    expect(todos.todos.value[0]!.value.list).toBe(first)
    expect(input.element.value).toBe('')
  })

  it('keeps the text in the field when its list is gone', async () => {
    const { todos } = await setup()
    const first = todos.activeListId.value
    const second = (await todos.addList('Work'))!
    const { input, wrapper } = await mountComposer(second)
    await input.setValue('Milk')
    await todos.removeList(second)
    await wrapper.setProps({ listId: first })
    await settle()

    expect(input.element.value).toBe('Milk')
    expect(todos.todos.value).toHaveLength(0)
  })

  it('keeps a repeat and adds the text beside the task that is opened next', async () => {
    const { router, todos, toast } = await setup()
    const trip = (await todos.addTodo('Trip'))!
    const { input, wrapper } = await mountComposer(todos.activeListId.value)
    await input.setValue('Water plants')
    wrapper
      .findComponent({ name: 'RecurrencePicker' })
      .vm.$emit('update:modelValue', { freq: 'daily', interval: 1, startOn: '2026-12-09' })
    await nextTick()
    await router.push({ query: { task: trip } })

    await vi.waitFor(() => expect(toast.toasts.value).toHaveLength(1))
    expect(todos.rules.value.map((x) => x.value.text)).toEqual(['Water plants'])
    expect(todos.todos.value.every((x) => !x.value.parent)).toBe(true)

    pressUndo(toast)
    await vi.waitFor(() => expect(todos.rules.value).toHaveLength(0))
    expect(todos.todos.value.map((x) => x.value.text)).toEqual(['Trip'])
  })

  it('adds the text under the opened task when that task is closed', async () => {
    const { router, todos } = await setup()
    const trip = (await todos.addTodo('Trip'))!
    const { input } = await mountComposer(todos.activeListId.value, { route: `/?task=${trip}` })
    await input.setValue('Tickets')
    await router.replace('/')

    await vi.waitFor(() => expect(todos.todos.value.find((x) => x.value.text === 'Tickets')?.value.parent).toBe(trip))
  })

  it('adds the text when the composer goes away', async () => {
    const { todos } = await setup()
    const { input, wrapper } = await mountComposer(todos.activeListId.value, { compact: true })
    await input.setValue('Milk')
    wrapper.unmount()
    unmount = undefined

    await vi.waitFor(() => expect(todos.todos.value).toHaveLength(1))
  })

  it('stars what is left behind in the starred view', async () => {
    const { todos } = await setup()
    const { input } = await mountComposer(STARRED_VIEW)
    input.element.focus()
    await input.setValue('Milk')
    input.element.blur()

    await vi.waitFor(() => expect(todos.todos.value[0]?.value).toMatchObject({ starred: true, text: 'Milk' }))
  })

  it('keeps the text in the field and on the device while the app is in the background', async () => {
    const { todos } = await setup()
    const { input } = await mountComposer(todos.activeListId.value)
    input.element.focus()
    await input.setValue('Milk')
    vi.spyOn(document, 'hasFocus').mockReturnValue(false)
    input.element.blur()
    setVisibility('hidden')
    await settle()

    expect(todos.todos.value).toHaveLength(0)
    expect(parkedKeys()).toHaveLength(1)
    setVisibility('visible')
    expect(parkedKeys()).toHaveLength(0)
    expect(input.element.value).toBe('Milk')
  })

  it('clears the field when another tab has already added the text', async () => {
    const { auto, todos } = await setup()
    const { input } = await mountComposer(todos.activeListId.value)
    await input.setValue('Milk')
    setVisibility('hidden')
    await auto.addParkedDrafts()
    setVisibility('visible')
    await nextTick()

    expect(input.element.value).toBe('')
    expect(todos.todos.value).toHaveLength(1)
  })
})

describe('addParkedDrafts', () => {
  function park(options: object, text = 'Milk') {
    localStorage.setItem(`${PARKED}${text}`, JSON.stringify({ options, text }))
  }

  it('adds text that was left when the app closed, exactly once', async () => {
    const { auto, todos } = await setup()
    const trip = (await todos.addTodo('Trip'))!
    const listId = todos.activeListId.value
    park({ dueOn: '2030-01-02', listId, parent: trip })

    await Promise.all([auto.addParkedDrafts(), auto.addParkedDrafts()])

    const added = todos.todos.value.filter((x) => x.value.text === 'Milk')
    expect(added).toHaveLength(1)
    expect(added[0]!.value).toMatchObject({ dueOn: '2030-01-02', list: listId, parent: trip })
    expect(parkedKeys()).toHaveLength(0)
  })

  it('adds the text to the list when its main task is gone', async () => {
    const { auto, todos } = await setup()
    park({ listId: todos.activeListId.value, parent: 'gone' })

    await auto.addParkedDrafts()

    expect(todos.todos.value).toHaveLength(1)
    expect(todos.todos.value[0]!.value.parent).toBeUndefined()
  })

  it('leaves text for an unknown list alone and drops broken entries', async () => {
    const { auto, todos } = await setup()
    park({ listId: 'elsewhere' })
    localStorage.setItem(`${PARKED}broken`, '{')

    await auto.addParkedDrafts()

    expect(todos.todos.value).toHaveLength(0)
    expect(parkedKeys()).toEqual([`${PARKED}Milk`])
  })
})

describe('TaskDetails subtask field', () => {
  async function mountDetails(rkey: string) {
    useTaskDetails().value = rkey
    const wrapper = await mountSuspended(TaskDetails, { attachTo: document.body })
    unmount = () => wrapper.unmount()
    await vi.waitFor(() => expect(document.querySelector('[data-task-details] .composer-icon')).not.toBeNull())
    const panel = document.querySelector<HTMLElement>('[data-task-details]')!
    const input = panel.querySelector<HTMLInputElement>('input[placeholder="Add a subtask"]')!

    async function type(text: string) {
      input.focus()
      input.value = text
      input.dispatchEvent(new Event('input', { bubbles: true }))
      await nextTick()
    }

    return { plus: panel.querySelector<HTMLButtonElement>('.composer-icon')!, type }
  }

  it('adds a subtask with the plus', async () => {
    const { todos } = await setup()
    const trip = (await todos.addTodo('Trip'))!
    const { plus, type } = await mountDetails(trip)
    await type('Tickets')
    expect(plus.classList).toContain('composer-icon-ready')
    plus.click()

    await vi.waitFor(() => expect(todos.todos.value.find((x) => x.value.text === 'Tickets')?.value.parent).toBe(trip))
  })

  it.each([
    { when: 'the panel closes', opensOther: false },
    { when: 'another task opens', opensOther: true },
  ])('adds the subtask to its own task when $when', async ({ opensOther }) => {
    const { todos } = await setup()
    const trip = (await todos.addTodo('Trip'))!
    const other = (await todos.addTodo('Other'))!
    const { type } = await mountDetails(trip)
    await type('Tickets')
    useTaskDetails().value = opensOther ? other : null

    await vi.waitFor(() => expect(todos.todos.value.find((x) => x.value.text === 'Tickets')?.value.parent).toBe(trip))
    await settle()
    expect(todos.todos.value.filter((x) => x.value.text === 'Tickets')).toHaveLength(1)
  })
})
