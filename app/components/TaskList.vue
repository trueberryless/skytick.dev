<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { TodoRow } from '~/composables/useTodos'
import { STARRED_VIEW } from '~/composables/useTodos'
import { compareTasks } from '~/utils/due'

const props = defineProps<{ listId: string }>()

const { t } = useI18n()
const { todos, activeLists, toggleTodo, reorderTodo } = useTodos()
const { sortOf } = useSortModes()
const details = useTaskDetails()
const collapsed = useCollapsed()
const hideDone = useHideDone()

const SETTLE_MS = 700
const SETTLE_DRAG_MS = 180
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
const listRef = ref<{ $el: HTMLElement } | null>(null)
const drag = ref<{ rkey: string; from: number; to: number; offset: number; span: number; settling: boolean } | null>(
  null,
)
let pendingTimer: ReturnType<typeof setTimeout> | undefined
let press: { release: () => void } | null = null
let swallowClicksUntil = 0

const isStarred = computed(() => props.listId === STARRED_VIEW)
const mode = computed(() => (isStarred.value ? 'date' : sortOf(props.listId)))
const canDrag = computed(() => mode.value === 'manual' && !isStarred.value)
const listNames = computed(() => new Map(activeLists.value.map((l) => [l.rkey, l.value.name])))
const listIcons = computed(() => new Map(activeLists.value.map((l) => [l.rkey, iconOfList(l)])))
const known = computed(() => new Set(todos.value.map((x) => x.rkey)))
const starredKeys = computed(
  () => new Set(todos.value.filter((x) => x.value.starred && listNames.value.has(x.value.list)).map((x) => x.rkey)),
)
const starredRootKeys = computed(() => starredRoots(todos.value, (list) => listNames.value.has(list)))

function shownDone(row: TodoRow): boolean {
  return lingering.value.has(row.rkey) || row.value.done
}

function isTopLevel(row: TodoRow): boolean {
  const parent = row.value.parent
  if (!parent || !known.value.has(parent)) return true
  return isStarred.value && !isNestedInStarred(row.value, starredRootKeys.value)
}

const scope = computed(() =>
  isStarred.value
    ? todos.value.filter((x) => starredKeys.value.has(x.rkey) || isNestedInStarred(x.value, starredRootKeys.value))
    : todos.value.filter((x) => x.value.list === props.listId),
)

const openRows = computed(() =>
  scope.value
    .filter((row) => isTopLevel(row) && (!row.value.done || lingering.value.has(row.rkey)))
    .sort((a, b) => pendingIndex(a.rkey) - pendingIndex(b.rkey) || compareTasks(mode.value, a.value, b.value)),
)

const completedRows = computed(() =>
  scope.value
    .filter((row) => isTopLevel(row) && row.value.done && !lingering.value.has(row.rkey))
    .sort((a, b) => (b.value.doneAt ?? '').localeCompare(a.value.doneAt ?? '')),
)

const childrenOf = computed(() => {
  const map = new Map<string, TodoRow[]>()
  for (const row of scope.value) {
    const parent = row.value.parent
    if (!parent || isTopLevel(row)) continue
    map.set(parent, [...(map.get(parent) ?? []), row])
  }
  for (const rows of map.values()) rows.sort((a, b) => compareTasks('manual', a.value, b.value))
  return map
})

const completedOpen = computed({
  get: () => collapsed.value[`done:${props.listId}`] === false,
  set: (open: boolean) => (collapsed.value = { ...collapsed.value, [`done:${props.listId}`]: !open }),
})

const storeOrder = computed(() =>
  todos.value
    .filter((x) => x.value.list === props.listId && !x.value.done && !x.value.parent)
    .sort((a, b) => compareTasks('manual', a.value, b.value))
    .map((x) => x.rkey),
)

watch(storeOrder, (order) => {
  if (pending.value && order.join() === pending.value.join()) clearPending()
})

function pendingIndex(rkey: string): number {
  return pending.value?.indexOf(rkey) ?? 0
}

function clearPending() {
  clearTimeout(pendingTimer)
  pending.value = null
}

function toggle(rkey: string) {
  const row = todos.value.find((x) => x.rkey === rkey)
  if (!row) return
  const wasDone = row.value.done
  if (wasDone && lingering.value.has(rkey)) {
    clearTimeout(timers.get(rkey))
    timers.delete(rkey)
    const next = new Map(lingering.value)
    next.delete(rkey)
    lingering.value = next
  }
  if (!wasDone && isTopLevel(row)) {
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
  }
  announcement.value = t(wasDone ? 'todo.announceReopened' : 'todo.announceDone', { text: row.value.text })
  void toggleTodo(rkey)
}

function openDetails(rkey: string) {
  if (Date.now() < swallowClicksUntil) return
  details.value = rkey
}

function itemStyle(rkey: string, index: number) {
  const current = drag.value
  if (!current) return undefined
  if (rkey === current.rkey) {
    return {
      translate: `0 ${current.offset}px`,
      transition: current.settling ? `translate ${SETTLE_DRAG_MS}ms cubic-bezier(0.2, 0.8, 0.2, 1)` : 'none',
    }
  }
  const shift =
    current.from < index && index <= current.to
      ? -current.span
      : current.to <= index && index < current.from
        ? current.span
        : 0
  return { translate: `0 ${shift}px`, transition: 'translate 200ms cubic-bezier(0.2, 0.8, 0.2, 1)' }
}

function startDrag(event: PointerEvent, rkey: string) {
  if (event.pointerType === 'mouse' && event.button !== 0) return
  if (beginDrag(rkey, event.clientY)) event.preventDefault()
}

function pressRow(event: PointerEvent, rkey: string) {
  if (!canDrag.value || event.pointerType === 'mouse' || drag.value || press) return
  if ((event.target as Element).closest('input, textarea, a, [data-drag-handle], [role="checkbox"]')) return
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

function preventScroll(event: TouchEvent) {
  if (event.cancelable) event.preventDefault()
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
  const nav = document.querySelector('[data-bottom-nav]')?.getBoundingClientRect()
  return { top: header, bottom: nav?.height ? Math.min(window.innerHeight, nav.top) : window.innerHeight }
}

function beginDrag(rkey: string, startY: number): boolean {
  if (drag.value || !canDrag.value) return false
  const from = openRows.value.findIndex((row) => row.rkey === rkey)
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
    window.removeEventListener('touchmove', preventScroll)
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
      if (to !== from) setPendingOrder(rkey, to)
      drag.value = null
      await nextTick()
      dragging.value = false
      if (to !== from) await reorderTodo(rkey, to)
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
  window.addEventListener('touchmove', preventScroll, { passive: false })
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
  window.addEventListener('pointercancel', cancel)
  window.addEventListener('keydown', escape)
  return true
}

function setPendingOrder(rkey: string, index: number) {
  const order = openRows.value.map((row) => row.rkey)
  const from = order.indexOf(rkey)
  if (from < 0) return
  order.splice(index, 0, ...order.splice(from, 1))
  pending.value = order
  clearTimeout(pendingTimer)
  pendingTimer = setTimeout(clearPending, PENDING_MS)
  const row = todos.value.find((x) => x.rkey === rkey)
  if (row) {
    announcement.value = t('todo.announceMoved', {
      text: row.value.text,
      position: index + 1,
      total: openRows.value.length,
    })
  }
}

async function nudge(rkey: string, delta: number) {
  const from = openRows.value.findIndex((row) => row.rkey === rkey)
  const to = from + delta
  if (from < 0 || to < 0 || to >= openRows.value.length || lingering.value.size) return
  setPendingOrder(rkey, to)
  await reorderTodo(rkey, to)
  await nextTick()
  document.querySelector<HTMLElement>(`[data-todo="${rkey}"] [data-drag-handle]`)?.focus()
}

onBeforeUnmount(() => {
  press?.release()
  for (const timer of timers.values()) clearTimeout(timer)
  clearTimeout(pendingTimer)
})

defineExpose({ toggle })
</script>

<template>
  <section :aria-label="$t('todo.listLabel')" class="space-y-4">
    <div>
      <TransitionGroup
        ref="listRef"
        tag="ul"
        name="task"
        :move-class="dragging ? 'task-still' : 'task-move'"
        class="task-list"
        :class="{ 'is-dragging': drag }"
        role="list"
        @contextmenu="blockContextMenu"
        @click.capture="swallowClick"
      >
        <li
          v-for="(row, index) in openRows"
          :key="row.rkey"
          class="task-item"
          :style="itemStyle(row.rkey, index)"
          :class="{ 'task-item-lifted': drag?.rkey === row.rkey }"
          @pointerdown="pressRow($event, row.rkey)"
        >
          <div class="task-item-inner">
            <TaskRow
              :row="row"
              :checked="shownDone(row)"
              :draggable="canDrag && !shownDone(row)"
              :lifted="drag?.rkey === row.rkey"
              :list-name="isStarred ? listNames.get(row.value.list) : undefined"
              :list-icon="isStarred ? listIcons.get(row.value.list) : undefined"
              @drag="startDrag($event, row.rkey)"
              @nudge="nudge(row.rkey, $event)"
              @toggle="toggle(row.rkey)"
              @open="openDetails(row.rkey)"
            />
            <TransitionGroup
              v-if="childrenOf.get(row.rkey)?.length"
              tag="ul"
              name="task"
              role="list"
              class="task-sublist"
            >
              <li v-for="child in childrenOf.get(row.rkey)" :key="child.rkey" class="task-item">
                <div class="task-item-inner">
                  <TaskRow
                    subtask
                    :row="child"
                    :checked="child.value.done"
                    @toggle="toggle(child.rkey)"
                    @open="openDetails(child.rkey)"
                  />
                </div>
              </li>
            </TransitionGroup>
          </div>
        </li>
      </TransitionGroup>

      <div v-if="!openRows.length" class="task-empty">
        <template v-if="completedRows.length">
          <UIcon name="i-lucide-circle-check-big" class="text-accent size-8" aria-hidden="true" />
          <p class="font-medium">{{ $t('todo.allDone') }}</p>
          <p class="text-muted text-sm">{{ $t('todo.allDoneBody') }}</p>
        </template>
        <template v-else>
          <UIcon
            :name="isStarred ? 'i-lucide-star' : 'i-lucide-list-checks'"
            class="text-dimmed size-8"
            aria-hidden="true"
          />
          <p class="font-medium">{{ $t(isStarred ? 'todo.emptyStarred' : 'todo.empty') }}</p>
          <p class="text-muted text-sm">{{ $t(isStarred ? 'todo.emptyStarredBody' : 'todo.emptyBody') }}</p>
        </template>
      </div>
    </div>

    <div class="space-y-1">
      <RepeatingSection v-if="!isStarred" :list-id="listId" />

      <section v-if="completedRows.length && !hideDone" :aria-label="$t('todo.completed', completedRows.length)">
        <button
          type="button"
          class="section-toggle"
          :aria-expanded="completedOpen"
          :aria-controls="`completed-${listId}`"
          @click="completedOpen = !completedOpen"
        >
          <UIcon name="i-lucide-chevron-right" class="section-chevron size-4" aria-hidden="true" />
          <span>{{ $t('todo.completed', completedRows.length) }}</span>
        </button>
        <div :id="`completed-${listId}`" class="collapse-panel" :data-open="completedOpen">
          <div class="collapse-inner">
            <TransitionGroup tag="ul" name="task" role="list" class="task-list pt-1">
              <li v-for="row in completedRows" :key="row.rkey" class="task-item">
                <div class="task-item-inner">
                  <TaskRow
                    :row="row"
                    checked
                    :list-name="isStarred ? listNames.get(row.value.list) : undefined"
                    :list-icon="isStarred ? listIcons.get(row.value.list) : undefined"
                    @toggle="toggle(row.rkey)"
                    @open="openDetails(row.rkey)"
                  />
                  <TransitionGroup
                    v-if="childrenOf.get(row.rkey)?.length"
                    tag="ul"
                    name="task"
                    role="list"
                    class="task-sublist"
                  >
                    <li v-for="child in childrenOf.get(row.rkey)" :key="child.rkey" class="task-item">
                      <div class="task-item-inner">
                        <TaskRow
                          subtask
                          :row="child"
                          :checked="child.value.done"
                          @toggle="toggle(child.rkey)"
                          @open="openDetails(child.rkey)"
                        />
                      </div>
                    </li>
                  </TransitionGroup>
                </div>
              </li>
            </TransitionGroup>
          </div>
        </div>
      </section>
    </div>

    <p class="sr-only" role="status" aria-live="polite">{{ announcement }}</p>
  </section>
</template>
