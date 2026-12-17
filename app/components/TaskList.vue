<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { BoardDrop } from '~/composables/useTaskView'
import type { TodoRow } from '~/composables/useTodos'
import { STARRED_VIEW } from '~/composables/useTodos'
import { createBoardScroller } from '~/utils/board-scroll'
import { compareTasks } from '~/utils/due'
import { resolveParents } from '~/utils/tree'
import type { TreeDrop, TreeRow } from '~/utils/tree-drop'
import { resolveTreeDrop } from '~/utils/tree-drop'

const props = defineProps<{ board?: boolean; listId: string }>()

const { t } = useI18n()
const { todos, activeLists, toggleTodo, reorderTodo, transferTodo, setParent, placeTodo, setActiveList } = useTodos()
const { focused, focusTask } = useFocusedTask()
const zooming = useZooming()
const boardDrop = useBoardDrop()
const boardEdge = useBoardEdge()
const landed = useLandedTask()
const { dir } = useLocale()
const { sortOf } = useSortModes()
const details = useTaskDetails()
const toast = useToast()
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
const LANDED_MS = 1400
const ARRIVING_MS = 400
const SWALLOW_MS = 280
const CHIP_INSET_PX = 48
const NEST_EDGE = 0.25
const NEST_EDGE_MAX_PX = 20
const OUTDENT_PX = 16
const OUTDENT_KEEP_PX = 8

const lingering = ref(new Map<string, boolean>())
const timers = new Map<string, ReturnType<typeof setTimeout>>()
const announcement = ref('')
const dragging = ref(false)
const pending = ref<string[] | null>(null)
const pendingParents = ref(new Map<string, string | null>())
const pendingChildren = ref(new Map<string, string[]>())
const nesting = ref<string | null>(null)
const moving = ref<string | null>(null)
const arriving = ref<string | null>(null)
const swallowing = ref<string | null>(null)
const childDrag = ref<{
  drop: TreeDrop
  into: string | null
  offset: number
  offsetX: number
  parent: string
  rkey: string
  settling: boolean
  shifts: Map<string, number>
} | null>(null)
const listRef = ref<{ $el: HTMLElement } | null>(null)
const drag = ref<{
  rkey: string
  from: number
  to: number
  offset: number
  offsetX: number
  height: number
  nest: string | null
  span: number
  settling: boolean
} | null>(null)
let pendingTimer: ReturnType<typeof setTimeout> | undefined
let parentsTimer: ReturnType<typeof setTimeout> | undefined
let press: { release: () => void } | null = null
let cancelDrag: (() => void) | null = null
let settleTimer: ReturnType<typeof setTimeout> | undefined
let saveSettled: (() => void) | null = null
let swallowClicksUntil = 0

const isStarred = computed(() => props.listId === STARRED_VIEW)
const mode = computed(() => (isStarred.value ? 'date' : sortOf(props.listId)))
const canDrag = computed(() => mode.value === 'manual' && !isStarred.value)
const listNames = computed(() => new Map(activeLists.value.map((l) => [l.rkey, l.value.name])))
const listIcons = computed(() => new Map(activeLists.value.map((l) => [l.rkey, iconOfList(l)])))
const starredKeys = computed(
  () => new Set(todos.value.filter((x) => x.value.starred && listNames.value.has(x.value.list)).map((x) => x.rkey)),
)
const starredRootKeys = computed(() => starredRoots(todos.value, (list) => listNames.value.has(list)))

function shownDone(row: TodoRow): boolean {
  return lingering.value.has(row.rkey) || row.value.done
}

function parentOf(row: TodoRow): string | undefined {
  if (!pendingParents.value.has(row.rkey)) return row.value.parent
  return pendingParents.value.get(row.rkey) ?? undefined
}

const byKey = computed(() => new Map(todos.value.map((x) => [x.rkey, x])))
const parents = computed(() =>
  resolveParents(todos.value.map((row) => ({ list: row.value.list, parent: parentOf(row), rkey: row.rkey }))),
)
const kids = computed(() => {
  const map = new Map<string, TodoRow[]>()
  for (const row of todos.value) {
    const parent = parents.value.get(row.rkey)
    if (parent) map.set(parent, [...(map.get(parent) ?? []), row])
  }
  return map
})
const root = computed(() => {
  if (isStarred.value || !focused.value) return null
  return byKey.value.get(focused.value)?.value.list === props.listId ? focused.value : null
})

function parentIn(row: TodoRow): string | null {
  return parents.value.get(row.rkey) ?? null
}

function isTopLevel(row: TodoRow): boolean {
  const parent = parentIn(row)
  if (isStarred.value) return !parent || !isNestedInStarred(row.value, starredRootKeys.value)
  return parent === root.value
}

function countsOf(rkey: string): { done: number; total: number } | undefined {
  const rows = kids.value.get(rkey)
  if (!rows?.length) return undefined
  return { done: rows.filter((row) => row.value.done).length, total: rows.length }
}

const scope = computed(() => {
  if (isStarred.value) {
    return todos.value.filter((x) => starredKeys.value.has(x.rkey) || isNestedInStarred(x.value, starredRootKeys.value))
  }
  return todos.value.filter((x) => {
    if (x.value.list !== props.listId || x.rkey === root.value) return false
    const parent = parentIn(x)
    return parent === root.value || (parent !== null && parents.value.get(parent) === root.value)
  })
})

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
    const parent = parentIn(row)
    if (!parent || isTopLevel(row)) continue
    map.set(parent, [...(map.get(parent) ?? []), row])
  }
  for (const [parent, rows] of map) {
    const order = pendingChildren.value.get(parent)
    rows.sort((a, b) =>
      order
        ? rankIn(order, a.rkey) - rankIn(order, b.rkey)
        : nestingRank(a) - nestingRank(b) || compareTasks('manual', a.value, b.value),
    )
  }
  return map
})

const completedOpen = computed({
  get: () => collapsed.value[`done:${props.listId}`] === false,
  set: (open: boolean) => (collapsed.value = { ...collapsed.value, [`done:${props.listId}`]: !open }),
})

const storeOrder = computed(() =>
  todos.value
    .filter((x) => x.value.list === props.listId && !x.value.done && (x.value.parent ?? null) === root.value)
    .sort((a, b) => compareTasks('manual', a.value, b.value))
    .map((x) => x.rkey),
)

watch(storeOrder, (order) => {
  if (pending.value && order.join() === pending.value.join()) clearPending()
})

watch(todos, (rows) => {
  if (pendingParents.value.size) {
    const settled = rows.filter(
      (row) => pendingParents.value.has(row.rkey) && pendingParents.value.get(row.rkey) === (row.value.parent ?? null),
    )
    if (settled.length) {
      const next = new Map(pendingParents.value)
      for (const row of settled) next.delete(row.rkey)
      pendingParents.value = next
    }
  }
  if (pendingChildren.value.size) {
    const next = new Map(pendingChildren.value)
    for (const [parent, order] of pendingChildren.value) {
      const stored = rows
        .filter((row) => row.value.parent === parent)
        .sort((a, b) => compareTasks('manual', a.value, b.value))
        .map((row) => row.rkey)
      if (stored.join() === order.join()) next.delete(parent)
    }
    if (next.size !== pendingChildren.value.size) pendingChildren.value = next
  }
})

function nestingRank(row: TodoRow): number {
  const pendingParent = pendingParents.value.get(row.rkey)
  return pendingParent && pendingParent !== row.value.parent ? 1 : 0
}

function rankIn(order: string[], rkey: string): number {
  const index = order.indexOf(rkey)
  return index < 0 ? order.length : index
}

function pendingIndex(rkey: string): number {
  return pending.value?.indexOf(rkey) ?? 0
}

function clearPending() {
  clearTimeout(pendingTimer)
  pending.value = null
}

function clearPendingParents() {
  clearTimeout(parentsTimer)
  pendingParents.value = new Map()
  pendingChildren.value = new Map()
}

function arrive(rkey: string) {
  arriving.value = rkey
  setTimeout(() => {
    if (arriving.value === rkey) arriving.value = null
  }, ARRIVING_MS)
}

function holdPendingParents() {
  clearTimeout(parentsTimer)
  parentsTimer = setTimeout(clearPendingParents, PENDING_MS)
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

function slideStyle(shift: number) {
  return { translate: `0 ${shift}px`, transition: 'translate 200ms cubic-bezier(0.2, 0.8, 0.2, 1)' }
}

function rowStyle(rkey: string) {
  return childDrag.value ? slideStyle(childDrag.value.shifts.get(rkey) ?? 0) : undefined
}

function childStyle(rkey: string) {
  const current = childDrag.value
  if (!current) return undefined
  if (rkey !== current.rkey) return slideStyle(current.shifts.get(rkey) ?? 0)
  const translate = `${current.offsetX}px ${current.offset}px`
  if (moving.value === rkey) return { translate }
  return {
    translate,
    transition: current.settling ? `translate ${SETTLE_DRAG_MS}ms cubic-bezier(0.2, 0.8, 0.2, 1)` : 'none',
  }
}

function childHint(rkey: string): string | undefined {
  const current = childDrag.value
  if (current?.rkey !== rkey || !current.drop.parent || current.drop.parent === current.parent) return undefined
  return todos.value.find((row) => row.rkey === current.drop.parent)?.value.text
}

function isOutdented(rkey: string): boolean {
  return childDrag.value?.rkey === rkey && childDrag.value.drop.parent === null
}

function itemStyle(rkey: string, index: number) {
  const current = drag.value
  if (!current) return incomingStyle(index)
  const height = `${current.height}px`
  if (rkey === current.rkey && nesting.value === rkey) {
    return { height, translate: `${current.offsetX}px ${current.offset}px` }
  }
  if (rkey === current.rkey) {
    return {
      height,
      translate: `${current.offsetX}px ${current.offset}px`,
      transition: current.settling ? `translate ${SETTLE_DRAG_MS}ms cubic-bezier(0.2, 0.8, 0.2, 1)` : 'none',
    }
  }
  const shift =
    current.from < index && index <= current.to
      ? -current.span
      : current.to <= index && index < current.from
        ? current.span
        : 0
  return slideStyle(shift)
}

function nestHint(rkey: string): string | undefined {
  const parent = drag.value?.rkey === rkey ? drag.value.nest : null
  return parent ? byKey.value.get(parent)?.value.text : undefined
}

const nestTarget = computed(() => drag.value?.nest ?? childDrag.value?.into ?? null)
const folding = computed(() => {
  const current = drag.value
  return current?.nest && kids.value.get(current.rkey)?.length ? current.rkey : null
})

async function zoomInto(rkey: string) {
  const row = byKey.value.get(rkey)
  if (!row) return
  if (isStarred.value) setActiveList(row.value.list)
  await focusTask(rkey)
  document.querySelector<HTMLElement>('[data-trail-current]')?.focus()
}

function incomingStyle(index: number) {
  const incoming = boardDrop.value
  if (incoming?.listId !== props.listId || openRows.value.some((row) => row.rkey === incoming.rkey)) return undefined
  return {
    translate: `0 ${index >= incoming.index ? incoming.span : 0}px`,
    transition: 'translate 200ms cubic-bezier(0.2, 0.8, 0.2, 1)',
  }
}

const incomingRoom = computed(() => {
  const incoming = boardDrop.value
  const waiting = incoming?.listId === props.listId && !openRows.value.some((row) => row.rkey === incoming.rkey)
  return waiting ? { paddingBottom: `${incoming.span}px` } : undefined
})

function startDrag(event: PointerEvent, rkey: string) {
  if (event.pointerType === 'mouse' && event.button !== 0) return
  if (beginDrag(rkey, event.clientX, event.clientY)) event.preventDefault()
}

function pressRow(event: PointerEvent, rkey: string) {
  if (!canDrag.value || event.pointerType === 'mouse' || drag.value || press) return
  if ((event.target as Element).closest('input, textarea, a, [data-drag-handle], [role="checkbox"]')) return
  const { clientX: startX, clientY: startY, pointerId } = event
  let lastX = startX
  let lastY = startY
  const timer = setTimeout(() => {
    release()
    if (beginDrag(rkey, lastX, lastY)) navigator.vibrate?.(10)
  }, LONG_PRESS_MS)

  function track(e: PointerEvent) {
    if (e.pointerId !== pointerId) return
    lastX = e.clientX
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
  if (drag.value || childDrag.value || press) event.preventDefault()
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

function edgeScroll(pointerY: number): boolean {
  const { top, bottom } = scrollEdges()
  const overshoot =
    pointerY < top + SCROLL_EDGE_PX
      ? pointerY - top - SCROLL_EDGE_PX
      : pointerY > bottom - SCROLL_EDGE_PX
        ? pointerY - bottom + SCROLL_EDGE_PX
        : 0
  if (!overshoot) return false
  window.scrollBy({
    top: Math.max(-SCROLL_MAX_STEP_PX, Math.min(SCROLL_MAX_STEP_PX, overshoot / 4)),
    behavior: 'instant',
  })
  return true
}

function columnAt(x: number): HTMLElement | null {
  if (!props.board) return null
  for (const column of document.querySelectorAll<HTMLElement>('[data-board-column]')) {
    const rect = column.getBoundingClientRect()
    if (x >= rect.left && x <= rect.right) return column
  }
  return null
}

function centersOf(column: HTMLElement): number[] {
  return Array.from(column.querySelectorAll<HTMLElement>('[data-open-tasks] > .task-item')).map((item) => {
    const rect = item.getBoundingClientRect()
    return rect.top + rect.height / 2
  })
}

function setDrop(next: BoardDrop | null) {
  const current = boardDrop.value
  if (current?.listId === next?.listId && current?.index === next?.index && !current === !next) return
  boardDrop.value = next
}

function beginDrag(rkey: string, startX: number, startY: number): boolean {
  if (drag.value || childDrag.value || !canDrag.value) return false
  if (!openRows.value.some((row) => row.rkey === rkey)) return beginChildDrag(rkey, startX, startY)
  const from = openRows.value.findIndex((row) => row.rkey === rkey)
  const items = Array.from(listRef.value?.$el.children ?? []).slice(0, openRows.value.length)
  if (from < 0 || items.length !== openRows.value.length || lingering.value.size) return false

  const keys = openRows.value.map((row) => row.rkey)
  const rects = items.map((item) => item.getBoundingClientRect())
  const origin = rects[from]!
  const firsts: DOMRect[] = []
  const lasts: DOMRect[] = []
  const bands: { rect: DOMRect; rkey: string }[] = []
  for (const [index, item] of items.entries()) {
    const key = keys[index]!
    const own = item.querySelector(`[data-todo="${key}"]`)?.getBoundingClientRect() ?? rects[index]!
    const subs = Array.from(item.querySelectorAll<HTMLElement>('.task-sublist > .task-item'))
    firsts.push(own)
    lasts.push(subs.at(-1)?.getBoundingClientRect() ?? own)
    if (index === from) continue
    bands.push({ rect: own, rkey: key })
    for (const sub of subs) {
      const subKey = sub.querySelector<HTMLElement>('[data-todo]')?.dataset.todo
      if (subKey) bands.push({ rect: sub.getBoundingClientRect(), rkey: subKey })
    }
  }
  const gap = rects.length > 1 ? Math.abs(rects[1]!.top - rects[0]!.bottom) : 0
  const span = origin.height + gap
  const min = rects[0]!.top - origin.top
  const max = rects.at(-1)!.bottom - origin.bottom
  const startScroll = window.scrollY
  const scroller = props.board ? listRef.value?.$el.closest<HTMLElement>('[data-board-scroller]') : null
  const startScrollX = scroller?.scrollLeft ?? 0
  let pointerX = startX
  let pointerY = startY
  let target: HTMLElement | null = null
  let targetCenters: number[] = []
  let targetScroll = 0
  let dropAt = 0
  let nest: string | null = null
  const pager = scroller ? createBoardScroller(scroller, (edge) => (boardEdge.value = edge), startX) : null
  let frame = requestAnimationFrame(autoScroll)
  const height = origin.height
  dragging.value = true
  drag.value = { rkey, from, to: from, offset: 0, offsetX: 0, height, nest, span, settling: false }

  function slotOffset(to: number) {
    if (to === from) return 0
    return to > from ? rects[to]!.bottom - origin.bottom : rects[to]!.top - origin.top
  }
  function update() {
    const delta = pointerY - startY + window.scrollY - startScroll
    const offsetX = props.board ? pointerX - startX + (scroller?.scrollLeft ?? 0) - startScrollX : 0
    const column = columnAt(pointerX)
    const next = column && column.dataset.boardColumn !== props.listId ? column : null
    if (next !== target) {
      target = next
      if (next) {
        targetCenters = centersOf(next)
        targetScroll = window.scrollY
        navigator.vibrate?.(8)
      }
    }
    if (target) {
      const scrolled = window.scrollY - targetScroll
      dropAt = targetCenters.filter((center) => center - scrolled < pointerY).length
      setNest(null)
      setDrop({ index: dropAt, listId: target.dataset.boardColumn ?? null, rkey, span })
      drag.value = { rkey, from, to: rects.length - 1, offset: delta, offsetX, height, nest, span, settling: false }
      return
    }
    setDrop(props.board ? { index: 0, listId: null, rkey, span } : null)
    const offset = Math.min(Math.max(delta, min), max)
    const to = slotByCenter(firsts[from]!.top + firsts[from]!.height / 2 + delta)
    drag.value = { rkey, from, to, offset, offsetX, height, nest, span, settling: false }
  }
  function slotByCenter(center: number) {
    const before = rects.filter((r, i) => i < from && center < r.top + nestEdge(firsts[i]!)).length
    const after = rects.filter((r, i) => i > from && center > r.bottom - nestEdge(lasts[i]!)).length
    setNest(bandAt(bands, center))
    return from - before + after
  }
  function setNest(next: string | null) {
    if (next === nest) return
    nest = next
    if (next) navigator.vibrate?.(8)
  }
  function autoScroll() {
    if (edgeScroll(pointerY)) update()
    if (pager) {
      pager.step(pointerX, performance.now())
      update()
    }
    frame = requestAnimationFrame(autoScroll)
  }
  function move(e: PointerEvent) {
    pointerX = e.clientX
    pointerY = e.clientY
    update()
  }
  function stop() {
    cancelAnimationFrame(frame)
    pager?.stop()
    window.removeEventListener('touchmove', preventScroll)
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    window.removeEventListener('pointercancel', cancel)
    window.removeEventListener('keydown', escape)
  }
  function finish(commit: boolean) {
    stop()
    cancelDrag = null
    swallowClicksUntil = Date.now() + SWALLOW_CLICK_MS
    const destination = commit ? target?.dataset.boardColumn : undefined
    if (target && destination) {
      drag.value = null
      dragging.value = false
      void transfer(rkey, destination, dropAt).finally(() => (boardDrop.value = null))
      return
    }
    boardDrop.value = null
    const into = commit && !target ? nest : null
    if (into && drag.value) {
      if (keys.includes(into)) settleNest(rkey, into)
      else swallowRoot(rkey, into, rects.length - 1)
      return
    }
    const to = commit ? (drag.value?.to ?? from) : from
    drag.value = { rkey, from, to, offset: slotOffset(to), offsetX: 0, height, nest: null, span, settling: true }
    saveSettled = to === from ? null : () => void reorder(rkey, to)
    settleTimer = setTimeout(async () => {
      settleTimer = undefined
      saveSettled = null
      if (to !== from) setPendingOrder(rkey, to)
      drag.value = null
      await nextTick()
      dragging.value = false
      if (to !== from) await reorder(rkey, to)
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
  cancelDrag = () => {
    stop()
    cancelDrag = null
    boardDrop.value = null
    drag.value = null
    dragging.value = false
  }
  return true
}

function settleNest(rkey: string, parent: string) {
  if (!drag.value) return
  drag.value = { ...drag.value, settling: true }
  nesting.value = rkey
  moving.value = rkey
  saveSettled = () => void nestUnder(rkey, parent)
  settleTimer = setTimeout(() => {
    settleTimer = undefined
    saveSettled = null
    pendingParents.value = new Map(pendingParents.value).set(rkey, parent)
    holdPendingParents()
    arrive(rkey)
    drag.value = null
    dragging.value = false
    void nestUnder(rkey, parent)
  }, SETTLE_DRAG_MS)
}

function swallowRoot(rkey: string, parent: string, last: number) {
  const current = drag.value
  if (!current) return
  const fly = flyTo(rkey, parent)
  drag.value = {
    ...current,
    to: last,
    offset: current.offset + fly.y,
    offsetX: current.offsetX + fly.x,
    settling: true,
  }
  nesting.value = rkey
  moving.value = rkey
  swallowing.value = rkey
  saveSettled = () => void nestUnder(rkey, parent)
  settleTimer = setTimeout(() => {
    settleTimer = undefined
    saveSettled = null
    pendingParents.value = new Map(pendingParents.value).set(rkey, parent)
    holdPendingParents()
    drag.value = null
    dragging.value = false
    swallowing.value = null
    void nestUnder(rkey, parent)
  }, SWALLOW_MS)
}

function flyTo(rkey: string, target: string): { x: number; y: number } {
  const card = listRef.value?.$el.querySelector(`[data-todo="${rkey}"]`)?.getBoundingClientRect()
  const row = listRef.value?.$el.querySelector(`[data-todo="${target}"]`)
  const chip = row?.querySelector('[data-task-depth]')?.getBoundingClientRect()
  const box = row?.getBoundingClientRect()
  if (!card || !box) return { x: 0, y: 0 }
  const x = chip
    ? chip.left + chip.width / 2
    : dir.value === 'rtl'
      ? box.left + CHIP_INSET_PX
      : box.right - CHIP_INSET_PX
  const y = chip ? chip.top + chip.height / 2 : box.top + box.height / 2
  return { x: x - (card.left + card.width / 2), y: y - (card.top + card.height / 2) }
}

function nestEdge(rect: DOMRect): number {
  return Math.min(rect.height * NEST_EDGE, NEST_EDGE_MAX_PX)
}

function bandAt(bands: { rect: DOMRect; rkey: string }[], center: number): string | null {
  const band = bands.find(({ rect }) => center >= rect.top + nestEdge(rect) && center <= rect.bottom - nestEdge(rect))
  return band?.rkey ?? null
}

async function nestUnder(rkey: string, parent: string) {
  const row = todos.value.find((x) => x.rkey === rkey)
  const main = todos.value.find((x) => x.rkey === parent)
  let nested = false
  try {
    nested = await setParent(rkey, parent)
  } catch {
    failMove(rkey)
  } finally {
    nesting.value = null
    moving.value = null
    if (!nested) forgetPlacement(rkey)
  }
  if (!nested) return
  land(rkey)
  if (row && main) announcement.value = t('todo.announceNested', { text: row.value.text, parent: main.value.text })
}

function failMove(rkey: string) {
  const row = todos.value.find((x) => x.rkey === rkey)
  toast.add({
    title: t('todo.moveFailed', { text: row?.value.text ?? '' }),
    color: 'error',
    icon: 'i-lucide-circle-alert',
  })
}

async function reorder(rkey: string, to: number) {
  try {
    await reorderTodo(rkey, to)
  } catch {
    clearPending()
    failMove(rkey)
  }
}

function forgetPlacement(rkey: string, parent = pendingParents.value.get(rkey)) {
  if (pendingParents.value.has(rkey)) {
    const next = new Map(pendingParents.value)
    next.delete(rkey)
    pendingParents.value = next
  }
  if (parent && pendingChildren.value.get(parent)?.includes(rkey)) {
    const next = new Map(pendingChildren.value)
    next.delete(parent)
    pendingChildren.value = next
  }
  clearPending()
}

function land(rkey: string) {
  landed.value = rkey
  setTimeout(() => {
    if (landed.value === rkey) landed.value = null
  }, LANDED_MS)
}

function beginChildDrag(rkey: string, startX: number, startY: number): boolean {
  const items = Array.from(listRef.value?.$el.children ?? []).slice(0, openRows.value.length)
  if (items.length !== openRows.value.length || lingering.value.size) return false
  const flat: (TreeRow & { rect: DOMRect })[] = []
  for (const [index, row] of openRows.value.entries()) {
    const own = items[index]?.querySelector(`[data-todo="${row.rkey}"]`)
    if (!own) return false
    flat.push({ parent: null, rect: own.getBoundingClientRect(), rkey: row.rkey })
    for (const child of items[index]!.querySelectorAll<HTMLElement>('.task-sublist > .task-item')) {
      const key = child.querySelector<HTMLElement>('[data-todo]')?.dataset.todo
      if (key) flat.push({ parent: row.rkey, rect: child.getBoundingClientRect(), rkey: key })
    }
  }
  const from = flat.findIndex((row) => row.rkey === rkey)
  const origin = flat[from]
  if (!origin?.parent || todos.value.find((x) => x.rkey === rkey)?.value.done) return false

  const parent = origin.parent
  const rects = flat.map((row) => row.rect)
  const bands = flat.filter((row) => row.rkey !== rkey && row.rkey !== parent)
  const span = origin.rect.height
  const min = rects[0]!.top - origin.rect.top
  const max = rects.at(-1)!.bottom - origin.rect.bottom
  const startScroll = window.scrollY
  const base = root.value
  const stay: TreeDrop = resolveTreeDrop(flat, from, from, false)
  let pointerX = startX
  let pointerY = startY
  let to = from
  let outdent = false
  let drop = stay
  let into: string | null = null
  let shifts = new Map<string, number>()
  let frame = requestAnimationFrame(autoScroll)
  dragging.value = true
  childDrag.value = { drop, into, offset: 0, offsetX: 0, parent, rkey, settling: false, shifts }

  function slotOffset(slot: number) {
    if (slot === from) return 0
    return slot > from ? rects[slot]!.bottom - origin!.rect.bottom : rects[slot]!.top - origin!.rect.top
  }
  function shiftsFor(slot: number) {
    const next = new Map<string, number>()
    for (const [index, row] of flat.entries()) {
      if (from < index && index <= slot) next.set(row.rkey, -span)
      else if (slot <= index && index < from) next.set(row.rkey, span)
    }
    return next
  }
  function groupEnd(key: string) {
    return flat.findLastIndex((row, index) => index !== from && (row.rkey === key || row.parent === key))
  }
  function landingOf(key: string) {
    const end = groupEnd(key)
    return end > from ? end : end + 1
  }
  function intoDrop(key: string): TreeDrop {
    return { index: flat.filter((row, index) => index !== from && row.parent === key).length, parent: key }
  }
  function update() {
    const delta = pointerY - startY + window.scrollY - startScroll
    const dx = (pointerX - startX) * (dir.value === 'rtl' ? -1 : 1)
    outdent = dx < -(outdent ? OUTDENT_KEEP_PX : OUTDENT_PX)
    const center = origin!.rect.top + origin!.rect.height / 2 + delta
    const before = rects.filter((r, i) => i < from && center < r.top + nestEdge(r)).length
    const after = rects.filter((r, i) => i > from && center > r.bottom - nestEdge(r)).length
    const slot = from - before + after
    if (slot !== to) shifts = shiftsFor(slot)
    to = slot
    const target = outdent ? null : bandAt(bands, center)
    const next = target ? intoDrop(target) : resolveTreeDrop(flat, from, to, outdent)
    if (next.parent !== drop.parent || target !== into) navigator.vibrate?.(8)
    drop = next
    into = target
    const offset = Math.min(Math.max(delta, min), max)
    childDrag.value = { drop, into, offset, offsetX: 0, parent, rkey, settling: false, shifts }
  }
  function autoScroll() {
    if (edgeScroll(pointerY)) update()
    frame = requestAnimationFrame(autoScroll)
  }
  function move(e: PointerEvent) {
    pointerX = e.clientX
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
    cancelDrag = null
    swallowClicksUntil = Date.now() + SWALLOW_CLICK_MS
    const target = commit ? into : null
    if (target && !openRows.value.some((row) => row.rkey === target)) {
      swallowChild(rkey, parent, target, shiftsFor(flat.length - 1))
      return
    }
    const slot = target ? landingOf(target) : commit ? to : from
    const final = commit ? drop : stay
    const changed = final.parent !== parent || final.index !== stay.index
    if (final.parent !== parent) moving.value = rkey
    childDrag.value = {
      drop: final,
      into: null,
      offset: slotOffset(slot),
      offsetX: 0,
      parent,
      rkey,
      settling: true,
      shifts: commit ? shiftsFor(slot) : new Map(),
    }
    saveSettled = changed ? () => void place(rkey, parent, final, base) : null
    settleTimer = setTimeout(async () => {
      settleTimer = undefined
      saveSettled = null
      if (changed) holdPlacement(rkey, final, flat, from, slot, base)
      childDrag.value = null
      await nextTick()
      dragging.value = false
      try {
        if (changed) await place(rkey, parent, final, base)
      } finally {
        moving.value = null
      }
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
  cancelDrag = () => {
    stop()
    cancelDrag = null
    childDrag.value = null
    dragging.value = false
  }
  return true
}

function swallowChild(rkey: string, parent: string, target: string, shifts: Map<string, number>) {
  const current = childDrag.value
  if (!current) return
  const fly = flyTo(rkey, target)
  const final: TreeDrop = { index: kids.value.get(target)?.length ?? 0, parent: target }
  childDrag.value = {
    ...current,
    drop: final,
    into: null,
    offset: current.offset + fly.y,
    offsetX: fly.x,
    settling: true,
    shifts,
  }
  nesting.value = rkey
  moving.value = rkey
  swallowing.value = rkey
  saveSettled = () => void place(rkey, parent, final)
  settleTimer = setTimeout(async () => {
    settleTimer = undefined
    saveSettled = null
    pendingParents.value = new Map(pendingParents.value).set(rkey, target)
    holdPendingParents()
    childDrag.value = null
    swallowing.value = null
    await nextTick()
    dragging.value = false
    try {
      await place(rkey, parent, final)
    } finally {
      nesting.value = null
      moving.value = null
    }
  }, SWALLOW_MS)
}

function holdPlacement(rkey: string, drop: TreeDrop, flat: TreeRow[], from: number, slot: number, base: string | null) {
  const moved: TreeRow[] = flat.filter((_, index) => index !== from)
  moved.splice(slot, 0, { parent: drop.parent, rkey })
  pendingParents.value = new Map(pendingParents.value).set(rkey, drop.parent ?? base)
  arrive(rkey)
  if (drop.parent) {
    const order = moved.filter((row) => row.parent === drop.parent).map((row) => row.rkey)
    pendingChildren.value = new Map(pendingChildren.value).set(drop.parent, order)
  } else {
    pending.value = moved.filter((row) => row.parent === null).map((row) => row.rkey)
    clearTimeout(pendingTimer)
    pendingTimer = setTimeout(clearPending, PENDING_MS)
  }
  holdPendingParents()
}

async function place(rkey: string, from: string, drop: TreeDrop, base = root.value) {
  const row = todos.value.find((x) => x.rkey === rkey)
  const parent = drop.parent ?? base
  let placed = false
  try {
    placed = await placeTodo(rkey, parent, drop.index, drop.parent === null)
  } catch {
    failMove(rkey)
  } finally {
    if (!placed) forgetPlacement(rkey, parent ?? undefined)
  }
  if (!row || !placed) return
  if (drop.parent === from) {
    announcement.value = t('todo.announceMoved', {
      text: row.value.text,
      position: drop.index + 1,
      total: childrenOf.value.get(from)?.length ?? drop.index + 1,
    })
    return
  }
  land(rkey)
  const main = parent ? todos.value.find((x) => x.rkey === parent) : undefined
  announcement.value = main
    ? t('todo.announceNested', { text: row.value.text, parent: main.value.text })
    : t('todo.announceUnnested', { text: row.value.text })
}

async function nudgeChild(rkey: string, parent: string, delta: number) {
  const siblings = (childrenOf.value.get(parent) ?? []).map((row) => row.rkey)
  const from = siblings.indexOf(rkey)
  const to = from + delta
  if (from < 0 || to < 0 || to >= siblings.length) return
  siblings.splice(to, 0, ...siblings.splice(from, 1))
  pendingChildren.value = new Map(pendingChildren.value).set(parent, siblings)
  holdPendingParents()
  await place(rkey, parent, { index: to, parent })
  await nextTick()
  document.querySelector<HTMLElement>(`[data-todo="${rkey}"] [data-drag-handle]`)?.focus()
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

async function transfer(rkey: string, listId: string, index: number) {
  const row = todos.value.find((x) => x.rkey === rkey)
  const list = activeLists.value.find((l) => l.rkey === listId)
  const zoomed = focused.value ? byKey.value.get(focused.value) : undefined
  await transferTodo(rkey, listId, index, zoomed?.value.list === listId ? zoomed.rkey : undefined)
  land(rkey)
  if (row && list) announcement.value = t('todo.announceMovedTo', { text: row.value.text, list: list.value.name })
}

async function moveToNeighbour(rkey: string, delta: number) {
  const ids = activeLists.value.map((l) => l.rkey)
  const target = ids[ids.indexOf(props.listId) + (dir.value === 'rtl' ? -delta : delta)]
  if (!target) return
  await transfer(rkey, target, 0)
  await nextTick()
  const row = document.querySelector<HTMLElement>(`[data-todo="${rkey}"]`)
  ;(row?.querySelector<HTMLElement>('[data-drag-handle]') ?? row?.querySelector<HTMLElement>('.task-title'))?.focus()
}

async function nudge(rkey: string, delta: number) {
  const from = openRows.value.findIndex((row) => row.rkey === rkey)
  const to = from + delta
  if (from < 0 || to < 0 || to >= openRows.value.length || lingering.value.size) return
  setPendingOrder(rkey, to)
  await reorder(rkey, to)
  await nextTick()
  document.querySelector<HTMLElement>(`[data-todo="${rkey}"] [data-drag-handle]`)?.focus()
}

onBeforeUnmount(() => {
  cancelDrag?.()
  clearTimeout(settleTimer)
  saveSettled?.()
  press?.release()
  for (const timer of timers.values()) clearTimeout(timer)
  clearTimeout(pendingTimer)
  clearTimeout(parentsTimer)
})

defineExpose({ toggle })
</script>

<template>
  <section :aria-label="$t('todo.listLabel')" class="space-y-4">
    <div class="task-list-room" :style="incomingRoom">
      <TransitionGroup
        ref="listRef"
        tag="ul"
        name="task"
        :css="!zooming"
        :move-class="dragging ? 'task-still' : 'task-move'"
        class="task-list"
        :class="{ 'is-dragging': drag || childDrag }"
        role="list"
        data-open-tasks
        @contextmenu="blockContextMenu"
        @click.capture="swallowClick"
      >
        <li
          v-for="(row, index) in openRows"
          :key="row.rkey"
          class="task-item"
          :style="itemStyle(row.rkey, index)"
          :class="{
            'task-item-lifted': drag?.rkey === row.rkey,
            'task-item-nested': nesting === row.rkey,
            'task-item-moving': moving === row.rkey,
            'task-item-arrived': arriving === row.rkey,
            'task-item-folded': folding === row.rkey,
            'task-item-swallowed': swallowing === row.rkey,
          }"
          @pointerdown="pressRow($event, row.rkey)"
        >
          <div class="task-item-inner" :class="{ 'task-nest-target': nestTarget === row.rkey }">
            <TaskRow
              :row="row"
              :checked="shownDone(row)"
              :draggable="canDrag && !shownDone(row)"
              :lifted="drag?.rkey === row.rkey"
              :nest-into="nestHint(row.rkey)"
              :nested="folding === row.rkey ? countsOf(row.rkey) : undefined"
              :style="rowStyle(row.rkey)"
              :list-name="isStarred ? listNames.get(row.value.list) : undefined"
              :list-icon="isStarred ? listIcons.get(row.value.list) : undefined"
              @drag="startDrag($event, row.rkey)"
              :shiftable="board"
              @nudge="nudge(row.rkey, $event)"
              @shift="moveToNeighbour(row.rkey, $event)"
              @toggle="toggle(row.rkey)"
              @open="openDetails(row.rkey)"
            />
            <TransitionGroup
              v-if="childrenOf.get(row.rkey)?.length"
              tag="ul"
              name="task"
              :css="!zooming"
              move-class="task-still"
              role="list"
              class="task-sublist"
            >
              <li
                v-for="child in childrenOf.get(row.rkey)"
                :key="child.rkey"
                class="task-item"
                :class="{
                  'task-item-arrived': arriving === child.rkey,
                  'task-item-lifted': childDrag?.rkey === child.rkey,
                  'task-item-moving': moving === child.rkey,
                  'task-item-nested': nesting === child.rkey,
                  'task-item-swallowed': swallowing === child.rkey,
                }"
                :style="childStyle(child.rkey)"
                @pointerdown="pressRow($event, child.rkey)"
              >
                <div class="task-item-inner" :class="{ 'task-nest-target': nestTarget === child.rkey }">
                  <TaskRow
                    subtask
                    :row="child"
                    :checked="child.value.done"
                    :draggable="canDrag && !child.value.done"
                    :lifted="childDrag?.rkey === child.rkey"
                    :outdent="isOutdented(child.rkey)"
                    :nest-into="childHint(child.rkey)"
                    :nested="countsOf(child.rkey)"
                    @drag="startDrag($event, child.rkey)"
                    @nudge="nudgeChild(child.rkey, row.rkey, $event)"
                    @toggle="toggle(child.rkey)"
                    @open="openDetails(child.rkey)"
                    @zoom="zoomInto(child.rkey)"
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
        <template v-else-if="root">
          <UIcon name="i-lucide-list-tree" class="text-dimmed size-8" aria-hidden="true" />
          <p class="font-medium">{{ $t('todo.emptySubtasks') }}</p>
          <p class="text-muted text-sm">{{ $t('todo.emptySubtasksBody') }}</p>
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
      <RepeatingSection v-if="!isStarred && !root" :list-id="listId" />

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
            <TransitionGroup tag="ul" name="task" :css="!zooming" role="list" class="task-list pt-1">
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
                    :css="!zooming"
                    move-class="task-still"
                    role="list"
                    class="task-sublist"
                  >
                    <li v-for="child in childrenOf.get(row.rkey)" :key="child.rkey" class="task-item">
                      <div class="task-item-inner">
                        <TaskRow
                          subtask
                          :row="child"
                          :checked="child.value.done"
                          :nested="countsOf(child.rkey)"
                          @toggle="toggle(child.rkey)"
                          @open="openDetails(child.rkey)"
                          @zoom="zoomInto(child.rkey)"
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
