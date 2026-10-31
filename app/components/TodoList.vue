<script setup lang="ts">
import { useI18n } from 'vue-i18n'

const props = defineProps<{ listId: string }>()

const { t } = useI18n()
const { todos, toggleTodo, reorderTodo } = useTodos()

const SETTLE_MS = 650
const SETTLE_DRAG_MS = 170
const PENDING_MS = 2500
const LONG_PRESS_MS = 350
const PRESS_SLOP_PX = 8
const SCROLL_EDGE_PX = 56
const SCROLL_MAX_STEP_PX = 14
const SWALLOW_CLICK_MS = 400
const lingering = ref(new Map<string, boolean>())
const timers = new Map<string, ReturnType<typeof setTimeout>>()
const announcement = ref('')
const dragging = ref(false)
const pending = ref<string[] | null>(null)
let pendingTimer: ReturnType<typeof setTimeout> | undefined
let press: { release: () => void } | null = null
let swallowClicksUntil = 0
const hideDone = useHideDone()
const listRef = ref<{ $el: HTMLElement } | null>(null)
const drag = ref<{ rkey: string; from: number; to: number; offset: number; span: number; settling: boolean } | null>(
  null,
)

function pendingIndex(rkey: string): number {
  return pending.value?.indexOf(rkey) ?? 0
}

const storeOrder = computed(() =>
  todos.value
    .filter((x) => x.value.list === props.listId && !x.value.done)
    .sort((a, b) => (a.value.order ?? 0) - (b.value.order ?? 0) || a.value.createdAt.localeCompare(b.value.createdAt))
    .map((x) => x.rkey),
)

watch(storeOrder, (order) => {
  if (pending.value && order.join() === pending.value.join()) clearPending()
})

function clearPending() {
  clearTimeout(pendingTimer)
  pending.value = null
}

const rows = computed(() => {
  const own = todos.value.filter((x) => x.value.list === props.listId)
  const effective = (rkey: string, done: boolean) => lingering.value.get(rkey) ?? done
  return own
    .map((row) => ({ row, done: effective(row.rkey, row.value.done) }))
    .filter(({ done }) => !(hideDone.value && done))
    .sort(
      (a, b) =>
        Number(a.done) - Number(b.done) ||
        pendingIndex(a.row.rkey) - pendingIndex(b.row.rkey) ||
        (a.row.value.order ?? 0) - (b.row.value.order ?? 0) ||
        a.row.value.createdAt.localeCompare(b.row.value.createdAt),
    )
})

const doneCount = computed(() => todos.value.filter((x) => x.value.list === props.listId && x.value.done).length)
const openCount = computed(() => todos.value.filter((x) => x.value.list === props.listId && !x.value.done).length)

function toggle(rkey: string) {
  const row = todos.value.find((x) => x.rkey === rkey)
  if (!row) return
  const wasDone = row.value.done
  lingering.value = new Map(lingering.value).set(rkey, wasDone)
  clearTimeout(timers.get(rkey))
  timers.set(
    rkey,
    setTimeout(() => {
      const next = new Map(lingering.value)
      next.delete(rkey)
      lingering.value = next
      timers.delete(rkey)
    }, SETTLE_MS),
  )
  announcement.value = t(wasDone ? 'todo.announceReopened' : 'todo.announceDone', { text: row.value.text })
  void toggleTodo(rkey)
}

const openRows = computed(() => rows.value.filter(({ done }) => !done))

function itemStyle(rkey: string, index: number) {
  const current = drag.value
  if (!current) return undefined
  if (rkey === current.rkey) {
    return {
      translate: `0 ${current.offset}px`,
      transition: current.settling ? 'translate 160ms ease' : 'none',
    }
  }
  const shift =
    current.from < index && index <= current.to
      ? -current.span
      : current.to <= index && index < current.from
        ? current.span
        : 0
  return { translate: `0 ${shift}px`, transition: 'translate 160ms ease' }
}

function startDrag(event: PointerEvent, rkey: string) {
  if (event.pointerType === 'mouse' && event.button !== 0) return
  if (beginDrag(rkey, event.clientY)) event.preventDefault()
}

function pressRow(event: PointerEvent, rkey: string, done: boolean) {
  if (done || event.pointerType === 'mouse' || drag.value || press) return
  if ((event.target as Element).closest('input, textarea, a, [data-drag-handle]')) return
  const { clientX: startX, clientY: startY, pointerId } = event
  let lastY = startY
  const timer = setTimeout(() => {
    release()
    if (beginDrag(rkey, lastY)) navigator.vibrate?.(10)
  }, LONG_PRESS_MS)

  function track(e: PointerEvent) {
    if (e.pointerId !== pointerId) return
    lastY = e.clientY
    if (Math.hypot(e.clientX - startX, e.clientY - startY) > PRESS_SLOP_PX) release()
  }
  function end(e: PointerEvent) {
    if (e.pointerId === pointerId) release()
  }
  function release() {
    clearTimeout(timer)
    window.removeEventListener('pointermove', track)
    window.removeEventListener('pointerup', end)
    window.removeEventListener('pointercancel', end)
    press = null
  }
  window.addEventListener('pointermove', track)
  window.addEventListener('pointerup', end)
  window.addEventListener('pointercancel', end)
  press = { release }
}

function blockTouchScroll(event: TouchEvent) {
  if (drag.value && event.cancelable) event.preventDefault()
}

function blockContextMenu(event: Event) {
  if (drag.value || press) event.preventDefault()
}

function swallowClick(event: MouseEvent) {
  if (Date.now() >= swallowClicksUntil) return
  event.preventDefault()
  event.stopPropagation()
}

function scrollEdges() {
  const header = document.querySelector('header')?.getBoundingClientRect().bottom ?? 0
  const covers = [document.querySelector('[data-dock] > *'), document.querySelector('[data-bottom-nav]')]
    .map((el) => el?.getBoundingClientRect())
    .filter((rect): rect is DOMRect => Boolean(rect?.height))
    .map((rect) => rect.top)
  return { top: header, bottom: Math.min(window.innerHeight, ...covers) }
}

function beginDrag(rkey: string, startY: number): boolean {
  if (drag.value) return false
  const from = openRows.value.findIndex(({ row }) => row.rkey === rkey)
  const items = Array.from(listRef.value?.$el.children ?? []).slice(0, openRows.value.length)
  if (from < 0 || items.length !== openRows.value.length || lingering.value.size) return false

  const rects = items.map((item) => item.getBoundingClientRect())
  const centers = rects.map((rect) => rect.top + rect.height / 2)
  const origin = rects[from]!
  const gap = rects.length > 1 ? Math.abs(rects[1]!.top - rects[0]!.bottom) : 0
  const span = origin.height + gap
  const min = rects[0]!.top - origin.top
  const max = rects.at(-1)!.bottom - origin.bottom
  const startScroll = window.scrollY
  let pointerY = startY
  let frame = requestAnimationFrame(autoScroll)
  dragging.value = true
  drag.value = { rkey, from, to: from, offset: 0, span, settling: false }

  function slotOffset(to: number) {
    if (to === from) return 0
    return to > from ? rects[to]!.bottom - origin.bottom : rects[to]!.top - origin.top
  }
  function update() {
    const delta = pointerY - startY + window.scrollY - startScroll
    const offset = Math.min(Math.max(delta, min), max)
    const center = centers[from]! + delta
    const before = centers.filter((c, i) => i < from && c >= center).length
    const after = centers.filter((c, i) => i > from && c <= center).length
    drag.value = { rkey, from, to: from - before + after, offset, span, settling: false }
  }
  function autoScroll() {
    const { top, bottom } = scrollEdges()
    const overshoot =
      pointerY < top + SCROLL_EDGE_PX
        ? pointerY - top - SCROLL_EDGE_PX
        : pointerY > bottom - SCROLL_EDGE_PX
          ? pointerY - bottom + SCROLL_EDGE_PX
          : 0
    if (overshoot) {
      const step = Math.max(-SCROLL_MAX_STEP_PX, Math.min(SCROLL_MAX_STEP_PX, overshoot / 4))
      window.scrollBy({ top: step, behavior: 'instant' })
      update()
    }
    frame = requestAnimationFrame(autoScroll)
  }
  function move(e: PointerEvent) {
    pointerY = e.clientY
    update()
  }
  function stop() {
    cancelAnimationFrame(frame)
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    window.removeEventListener('pointercancel', cancel)
    window.removeEventListener('keydown', escape)
  }
  function finish(commit: boolean) {
    stop()
    swallowClicksUntil = Date.now() + SWALLOW_CLICK_MS
    const to = commit ? (drag.value?.to ?? from) : from
    drag.value = { rkey, from, to, offset: slotOffset(to), span, settling: true }
    setTimeout(async () => {
      const job = to !== from ? moveTo(rkey, to) : undefined
      drag.value = null
      await job
      await nextTick()
      dragging.value = false
    }, SETTLE_DRAG_MS)
  }
  function up() {
    finish(true)
  }
  function cancel() {
    finish(false)
  }
  function escape(e: KeyboardEvent) {
    if (e.key === 'Escape') finish(false)
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
  window.addEventListener('pointercancel', cancel)
  window.addEventListener('keydown', escape)
  return true
}

function nudge(rkey: string, delta: number) {
  const from = openRows.value.findIndex(({ row }) => row.rkey === rkey)
  const to = from + delta
  if (from < 0 || to < 0 || to >= openRows.value.length || lingering.value.size) return
  void moveTo(rkey, to)
}

function moveTo(rkey: string, index: number) {
  const row = todos.value.find((x) => x.rkey === rkey)
  if (row) {
    announcement.value = t('todo.announceMoved', {
      text: row.value.text,
      position: index + 1,
      total: openRows.value.length,
    })
  }
  const order = openRows.value.map(({ row }) => row.rkey)
  const from = order.indexOf(rkey)
  if (from >= 0) {
    order.splice(index, 0, ...order.splice(from, 1))
    pending.value = order
    clearTimeout(pendingTimer)
    pendingTimer = setTimeout(clearPending, PENDING_MS)
  }
  return reorderTodo(rkey, index)
}

onBeforeUnmount(() => {
  press?.release()
  timers.forEach((timer) => clearTimeout(timer))
  clearTimeout(pendingTimer)
})

defineExpose({ toggle })
</script>

<template>
  <section :aria-label="$t('todo.listLabel')">
    <TransitionGroup
      v-if="rows.length"
      ref="listRef"
      tag="ul"
      name="todo-list"
      :move-class="dragging ? 'todo-list-still' : 'todo-list-move'"
      class="relative space-y-0.5"
      :class="{ 'cursor-grabbing select-none': drag }"
      role="list"
      @touchmove="blockTouchScroll"
      @contextmenu="blockContextMenu"
      @click.capture="swallowClick"
    >
      <li
        v-for="({ row, done }, index) in rows"
        :key="row.rkey"
        :style="itemStyle(row.rkey, index)"
        :class="{ 'todo-lifted': drag?.rkey === row.rkey }"
        @pointerdown="pressRow($event, row.rkey, done)"
      >
        <TodoItem
          :row="row"
          :checked="done"
          :sortable="!done"
          :lifted="drag?.rkey === row.rkey"
          @drag="startDrag($event, row.rkey)"
          @nudge="nudge(row.rkey, $event)"
          @toggle="toggle(row.rkey)"
        />
      </li>
    </TransitionGroup>

    <Transition name="fade" mode="out-in">
      <p v-if="!rows.length && doneCount === 0" key="empty" class="text-muted py-10 text-center text-sm">
        {{ $t('todo.empty') }}
      </p>
      <p v-else-if="openCount === 0" key="all-done" class="text-muted pt-6 text-center text-sm">
        {{ $t('todo.allDone') }}
      </p>
    </Transition>

    <p class="sr-only" role="status" aria-live="polite">{{ announcement }}</p>
  </section>
</template>
