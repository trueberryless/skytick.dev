<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { TodoRow } from '~/composables/useTodos'
import { dayKey } from '~/utils/day'
import { dueKind, formatDue } from '~/utils/due'
import { transitionName } from '~/utils/motion'
import { linkLabel } from '~/utils/taskFields'

const BUMP_MS = 450

const props = defineProps<{
  checked: boolean
  draggable?: boolean
  lifted?: boolean
  listIcon?: string
  listName?: string
  nestInto?: string
  nested?: { done: number; total: number }
  outdent?: boolean
  row: TodoRow
  shiftable?: boolean
  subtask?: boolean
}>()
const emit = defineEmits<{
  drag: [event: PointerEvent]
  nudge: [delta: number]
  open: []
  shift: [delta: number]
  toggle: []
  zoom: []
}>()

const { t } = useI18n()
const { current } = useLocale()
const { rules, toggleStar } = useTodos()

const value = computed(() => props.row.value)
const repeating = computed(() =>
  Boolean(value.value.recurrence && rules.value.some((r) => r.rkey === value.value.recurrence)),
)
const due = computed(() => {
  const dueOn = value.value.dueOn
  if (!dueOn) return null
  const kind = dueKind(dueOn, dayKey(new Date()))
  const label =
    kind === 'today'
      ? t('due.today')
      : kind === 'tomorrow'
        ? t('due.tomorrow')
        : formatDue(dueOn, current.value, new Date())
  return { kind: props.checked ? 'later' : kind, label }
})
const reminder = computed(() => {
  const at = value.value.remindAt
  if (!at || props.checked) return ''
  return new Intl.DateTimeFormat(current.value, { hour: 'numeric', minute: '2-digit' }).format(new Date(at))
})
const link = computed(() => (value.value.link ? linkLabel(value.value.link) : ''))
const hasMeta = computed(() => Boolean(props.listName || repeating.value || due.value || reminder.value || link.value))

const landed = useLandedTask()
const names = computed(() => ({
  '--vt-row': transitionName('row', props.row.rkey),
  '--vt-text': transitionName('text', props.row.rkey),
}))
const bumped = ref(false)
let bumpTimer: ReturnType<typeof setTimeout> | undefined

watch(
  () => props.nested?.total ?? 0,
  (total, previous) => {
    if (total <= previous) return
    bumped.value = false
    clearTimeout(bumpTimer)
    requestAnimationFrame(() => (bumped.value = true))
    bumpTimer = setTimeout(() => (bumped.value = false), BUMP_MS)
  },
)

onBeforeUnmount(() => clearTimeout(bumpTimer))

function shiftBy(event: KeyboardEvent, delta: number) {
  if (!props.shiftable) return
  event.preventDefault()
  emit('shift', delta)
}

function openFromRow(event: MouseEvent) {
  if ((event.target as Element).closest('a, button, input')) return
  emit('open')
}
</script>

<template>
  <div
    class="task-row group"
    :class="{
      'task-done': checked,
      'task-lifted': lifted,
      'task-nesting': lifted && nestInto,
      'task-outdent': outdent,
      'task-subtask': subtask,
      'task-landed': landed === row.rkey,
    }"
    :data-todo="row.rkey"
    :style="names"
    @click="openFromRow"
  >
    <span v-if="nestInto" class="task-nest-badge" aria-hidden="true">
      <UIcon name="i-lucide-corner-down-right" class="size-3.5 shrink-0" />
      <span class="truncate">{{ $t('todo.nestInto', { parent: nestInto }) }}</span>
    </span>

    <button
      v-if="draggable"
      type="button"
      data-drag-handle
      class="task-handle"
      :aria-label="$t('todo.reorder', { text: value.text })"
      :aria-keyshortcuts="shiftable ? 'ArrowUp ArrowDown ArrowLeft ArrowRight' : 'ArrowUp ArrowDown'"
      @pointerdown="emit('drag', $event)"
      @keydown.up.prevent="emit('nudge', -1)"
      @keydown.down.prevent="emit('nudge', 1)"
      @keydown.left="shiftBy($event, -1)"
      @keydown.right="shiftBy($event, 1)"
    >
      <UIcon name="i-lucide-grip-vertical" class="size-4" aria-hidden="true" />
    </button>

    <TodoCheckbox
      class="task-check"
      :checked="checked"
      :label="$t(checked ? 'todo.markOpen' : 'todo.markDone', { text: value.text })"
      @toggle="emit('toggle')"
    />

    <div class="min-w-0 flex-1 py-0.5">
      <button
        type="button"
        class="task-title block w-full text-start"
        :aria-label="$t('details.openFor', { text: value.text })"
        :aria-description="value.starred ? $t('lists.starred') : undefined"
        @click="emit('open')"
      >
        <span class="todo-text wrap-break-word">{{ value.text }}</span>
        <span v-if="value.starred" class="task-star-mark sm:hidden" aria-hidden="true">
          <UIcon :name="STAR_ICONS.on" class="size-3.5 align-middle" aria-hidden="true" />
        </span>
      </button>
      <p v-if="value.notes" class="text-muted mt-0.5 line-clamp-2 text-sm wrap-break-word">{{ value.notes }}</p>
      <div v-if="hasMeta" class="task-meta">
        <span v-if="listName" class="task-chip">
          <UIcon :name="listIcon ?? 'i-lucide-list'" class="size-3.5" aria-hidden="true" />
          {{ listName }}
        </span>
        <span v-if="due" class="task-chip" :data-due="due.kind">
          <UIcon name="i-lucide-calendar" class="size-3.5" aria-hidden="true" />
          <span class="sr-only">{{ $t('due.title') }}:</span>
          {{ due.label }}
        </span>
        <span v-if="repeating" class="task-chip">
          <UIcon name="i-lucide-repeat" class="size-3.5" aria-hidden="true" />
          <span class="sr-only">{{ $t('recurrence.title') }}</span>
        </span>
        <span v-if="reminder" class="task-chip">
          <UIcon name="i-lucide-bell" class="size-3.5" aria-hidden="true" />
          <span class="sr-only">{{ $t('details.reminder') }}:</span>
          {{ reminder }}
        </span>
        <a :href="value.link" v-if="value.link" target="_blank" rel="noopener noreferrer" class="task-chip task-link">
          <UIcon name="i-lucide-link" class="size-3.5 shrink-0" aria-hidden="true" />
          <span class="truncate">{{ link }}</span>
        </a>
      </div>
    </div>

    <button
      v-if="nested"
      type="button"
      class="task-depth"
      :class="{ 'task-depth-bump': bumped }"
      data-task-depth
      :aria-label="$t('todo.openSubtasks', { text: value.text, done: nested.done, total: nested.total })"
      @click="emit('zoom')"
    >
      <UIcon name="i-lucide-list-tree" class="size-3.5" aria-hidden="true" />
      <span class="tabular-nums" aria-hidden="true">{{ nested.done }}/{{ nested.total }}</span>
      <UIcon name="i-lucide-chevron-right" class="task-trail-flip size-3.5" aria-hidden="true" />
    </button>

    <button
      v-if="!checked || value.starred"
      type="button"
      class="task-star"
      :class="{ 'task-star-on': value.starred }"
      :aria-pressed="Boolean(value.starred)"
      :aria-label="$t(value.starred ? 'todo.unstarFor' : 'todo.starFor', { text: value.text })"
      @click="toggleStar(row.rkey)"
    >
      <UIcon :name="STAR_ICONS[value.starred ? 'on' : 'off']" class="size-4" aria-hidden="true" />
    </button>
  </div>
</template>
