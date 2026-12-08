import { mountSuspended } from '@nuxt/test-utils/runtime'
import { describe, expect, it, vi } from 'vitest'
import TaskList from '~/components/TaskList.vue'
import { inSetup } from '../support/nuxt'
import { signIn } from '../support/session'
import '../support/reset'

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
})
