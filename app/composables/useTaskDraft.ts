import type { TaskTarget } from '~/composables/useAutoAdd'
import type { AddTodoOptions } from '~/composables/useTodos'
import { newRkey } from '~/utils/recurrence'
import { parkDraft, unparkDraft } from '~/utils/parkedDrafts'

const POPOVER_SELECTOR = '[data-reka-popper-content-wrapper]'
const PRESS_SETTLE_MS = 400

interface TaskDraftOptions {
  isPicking?: () => boolean
  optionsFor: (target: TaskTarget) => AddTodoOptions
  reset?: () => void
  root: Readonly<Ref<HTMLElement | null>>
  target: () => TaskTarget
}

export function useTaskDraft({ isPicking = () => false, optionsFor, reset, root, target }: TaskDraftOptions) {
  const { addTodo } = useTodos()
  const { autoAdd, hasTarget } = useAutoAdd()
  const id = newRkey()
  const text = ref('')
  const hasText = computed(() => Boolean(text.value.trim()))
  let parked = false
  let pressed = false
  let pressLeaves = false
  let timer: ReturnType<typeof setTimeout> | undefined

  function take(from: TaskTarget) {
    if (!hasText.value) {
      text.value = ''
      return null
    }
    const draft = { options: optionsFor(from), text: text.value }
    discard()
    return draft
  }

  function discard() {
    text.value = ''
    reset?.()
  }

  async function submit() {
    const draft = take(target())
    if (draft) await addTodo(draft.text, draft.options)
  }

  function leave(from = target()) {
    clearTimeout(timer)
    if (!hasTarget(from)) return
    const draft = take(from)
    if (draft) void autoAdd(draft.text, draft.options)
  }

  function schedule(run: () => void, delay = 0) {
    clearTimeout(timer)
    timer = setTimeout(run, delay)
  }

  function isInside(node: EventTarget | null): boolean {
    return node instanceof Element && Boolean(root.value?.contains(node) || node.closest(POPOVER_SELECTOR))
  }

  function leaveUnlessFocused() {
    if (pressed || isPicking() || !document.hasFocus() || isInside(document.activeElement)) return
    leave()
  }

  function finishPress() {
    pressLeaves = false
    leave()
  }

  function leaveIfFocusedElsewhere() {
    if (document.activeElement !== document.body) leaveUnlessFocused()
  }

  function park() {
    if (hasText.value) parked = parkDraft(id, { options: optionsFor(target()), text: text.value })
  }

  function unpark() {
    if (parked && !unparkDraft(id)) discard()
    parked = false
  }

  useEventListener(root, 'focusout', () => schedule(leaveUnlessFocused))
  useEventListener(
    window,
    'pointerdown',
    ({ target: node }) => {
      pressed = true
      pressLeaves = !isPicking() && !isInside(node)
    },
    { capture: true },
  )
  useEventListener(
    window,
    ['pointerup', 'pointercancel'],
    ({ type }) => {
      pressed = false
      if (type === 'pointercancel') pressLeaves = false
      if (pressLeaves) schedule(finishPress, PRESS_SETTLE_MS)
    },
    { capture: true },
  )
  useEventListener(window, 'click', () => pressLeaves && schedule(finishPress), { capture: true })
  useEventListener(document, 'visibilitychange', () => (document.visibilityState === 'hidden' ? park() : unpark()))
  useEventListener(window, 'pagehide', park)
  useEventListener(window, 'pageshow', unpark)

  watch(isPicking, (picking) => {
    if (!picking) schedule(leaveIfFocusedElsewhere)
  })
  watch(
    () => [target().listId, target().parent] as const,
    (_, [listId, parent]) => leave({ listId, parent }),
  )
  onBeforeUnmount(() => leave())

  return { discard, hasText, leave, submit, text }
}
