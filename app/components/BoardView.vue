<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { createBoardScroller } from '~/utils/board-scroll'

const SETTLE_MS = 180

interface ColumnApi {
  focusComposer: () => void
  startRename: () => void
  toggle: (rkey: string) => void
}
const SWAP_AT = 0.25

const { t } = useI18n()
const { reorderList } = useTodos()
const { addList, items } = useListNav()
const { dir } = useLocale()
const boardEdge = useBoardEdge()
const boardDrop = useBoardDrop()
const { todos } = useTodos()
const columnApis = new Map<string, ColumnApi>()
let stopDrag: (() => void) | undefined
let settleTimer: ReturnType<typeof setTimeout> | undefined

const scroller = useTemplateRef<HTMLElement>('scroller')
const input = useTemplateRef<HTMLInputElement>('input')
const { arrivedState } = useScroll(scroller)
const adding = ref(false)
const name = ref('')
const announcement = ref('')
const drag = ref<{ rkey: string; from: number; to: number; offset: number; span: number; settling: boolean } | null>(
  null,
)

const fadeStart = computed(() => !(dir.value === 'rtl' ? arrivedState.right : arrivedState.left))
const fadeEnd = computed(() => !(dir.value === 'rtl' ? arrivedState.left : arrivedState.right))

function columnStyle(rkey: string, index: number) {
  const current = drag.value
  if (!current) return undefined
  if (rkey === current.rkey) {
    return {
      translate: `${current.offset}px 0`,
      transition: current.settling ? `translate ${SETTLE_MS}ms cubic-bezier(0.2, 0.8, 0.2, 1)` : 'none',
    }
  }
  const shift =
    current.from < index && index <= current.to
      ? -current.span
      : current.to <= index && index < current.from
        ? current.span
        : 0
  return { translate: `${shift}px 0`, transition: 'translate 200ms cubic-bezier(0.2, 0.8, 0.2, 1)' }
}

function grab(event: PointerEvent, rkey: string) {
  if ((event.pointerType === 'mouse' && event.button !== 0) || drag.value || !scroller.value) return
  const element = scroller.value
  const columns = Array.from(element.querySelectorAll<HTMLElement>('[data-board-column]'))
  const from = items.value.findIndex((item) => item.id === rkey)
  if (from < 0 || columns.length !== items.value.length) return
  event.preventDefault()

  const rects = columns.map((column) => column.getBoundingClientRect())
  const origin = rects[from]!
  const gap =
    rects.length > 1
      ? Math.max(0, dir.value === 'rtl' ? rects[0]!.left - rects[1]!.right : rects[1]!.left - rects[0]!.right)
      : 0
  const span = (origin.width + gap) * (dir.value === 'rtl' ? -1 : 1)
  const startX = event.clientX
  const startScroll = element.scrollLeft
  const pager = createBoardScroller(element, (edge) => (boardEdge.value = edge))
  let pointerX = startX
  let frame = requestAnimationFrame(follow)
  drag.value = { rkey, from, to: from, offset: 0, span, settling: false }

  function update() {
    const offset = pointerX - startX + element.scrollLeft - startScroll
    const left = origin.left + offset
    const right = origin.right + offset
    const passed = (rect: DOMRect) =>
      rect.left >= origin.left ? right >= rect.left + rect.width * SWAP_AT : left <= rect.right - rect.width * SWAP_AT
    const before = rects.filter((rect, i) => i < from && passed(rect)).length
    const after = rects.filter((rect, i) => i > from && passed(rect)).length
    drag.value = { rkey, from, to: from - before + after, offset, span, settling: false }
  }
  function follow() {
    pager.step(pointerX, performance.now())
    update()
    frame = requestAnimationFrame(follow)
  }
  function move(e: PointerEvent) {
    pointerX = e.clientX
    update()
  }
  function finish(commit: boolean) {
    cancelAnimationFrame(frame)
    pager.stop()
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    window.removeEventListener('pointercancel', cancel)
    window.removeEventListener('keydown', escape)
    const to = commit ? (drag.value?.to ?? from) : from
    const target = rects[to]!
    const offset = to === from ? 0 : dir.value === 'rtl' ? target.right - origin.right : target.left - origin.left
    drag.value = { rkey, from, to, offset, span, settling: true }
    settleTimer = setTimeout(async () => {
      settleTimer = undefined
      stopDrag = undefined
      drag.value = null
      if (to !== from) await moveColumn(rkey, to)
    }, SETTLE_MS)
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
  stopDrag = () => {
    cancelAnimationFrame(frame)
    pager.stop()
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    window.removeEventListener('pointercancel', cancel)
    window.removeEventListener('keydown', escape)
  }
}

function columnFor(listId: string | undefined): ColumnApi | undefined {
  return listId ? columnApis.get(listId) : undefined
}

function focusedListId(): string | undefined {
  const focused = document.activeElement?.closest<HTMLElement>('[data-board-column]')?.dataset.boardColumn
  return focused ?? items.value[0]?.id
}

function setColumn(listId: string, api: unknown) {
  if (api) columnApis.set(listId, api as ColumnApi)
  else columnApis.delete(listId)
}

onBeforeUnmount(() => {
  stopDrag?.()
  clearTimeout(settleTimer)
  boardEdge.value = null
})

async function moveColumn(rkey: string, to: number) {
  await reorderList(rkey, to)
  const item = items.value.find((i) => i.id === rkey)
  if (item)
    announcement.value = t('lists.announceMoved', { name: item.name, position: to + 1, total: items.value.length })
}

async function nudge(rkey: string, delta: number) {
  const from = items.value.findIndex((item) => item.id === rkey)
  const to = from + (dir.value === 'rtl' ? -delta : delta)
  if (from < 0 || to < 0 || to >= items.value.length) return
  await moveColumn(rkey, to)
  await nextTick()
  const handle = scroller.value?.querySelector<HTMLElement>(`[data-board-column="${rkey}"] [data-column-handle]`)
  handle?.focus()
  handle?.closest('[data-board-column]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

async function startAdd() {
  adding.value = true
  name.value = ''
  await nextTick()
  input.value?.focus()
}

async function commitAdd() {
  if (!adding.value) return
  const value = name.value
  adding.value = false
  name.value = ''
  if (!value.trim()) return
  const rkey = await addList(value)
  await nextTick()
  scroller.value
    ?.querySelector(`[data-board-column="${rkey}"]`)
    ?.scrollIntoView({ inline: 'nearest', block: 'nearest' })
}

defineExpose({
  focusComposer: () => columnFor(focusedListId())?.focusComposer(),
  focusedListId,
  startAdd,
  startRename: () => columnFor(focusedListId())?.startRename(),
  toggle: (rkey: string) => columnFor(todos.value.find((todo) => todo.rkey === rkey)?.value.list)?.toggle(rkey),
})
</script>

<template>
  <div class="board" :class="{ 'fade-start': fadeStart, 'fade-end': fadeEnd, 'board-dragging': drag || boardDrop }">
    <div ref="scroller" class="board-scroller" data-board-scroller>
      <BoardColumn
        v-for="(item, index) in items"
        :key="item.id"
        :list-id="item.id"
        :name="item.name"
        :count="item.count"
        :lifted="drag?.rkey === item.id"
        :ref="(api) => setColumn(item.id, api)"
        :style="columnStyle(item.id, index)"
        @grab="grab($event, item.id)"
        @nudge="nudge(item.id, $event)"
      />
      <div class="board-add">
        <form v-if="adding" @submit.prevent="commitAdd">
          <input
            ref="input"
            v-model="name"
            type="text"
            maxlength="100"
            class="border-default bg-default h-9 w-full rounded-md border px-[9px] text-sm"
            :placeholder="$t('lists.namePlaceholder')"
            :aria-label="$t('lists.namePlaceholder')"
            @blur="commitAdd"
            @keydown.esc.prevent="adding = false"
          />
        </form>
        <button v-else type="button" class="list-nav-item text-muted" @click="startAdd">
          <UIcon name="i-lucide-plus" class="size-4 shrink-0" aria-hidden="true" />
          <span>{{ $t('lists.add') }}</span>
        </button>
      </div>
    </div>
    <div v-if="boardEdge" :key="boardEdge.id" class="board-edge" :data-side="boardEdge.side" aria-hidden="true" />
    <p class="sr-only" role="status" aria-live="polite">{{ announcement }}</p>
  </div>
</template>
