<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'
import { useI18n } from 'vue-i18n'
import type { TodoRow } from '~/composables/useTodos'
import { dayKey } from '~/utils/day'
import { isOverdue, linkLabel } from '~/utils/taskFields'

const props = defineProps<{ row: TodoRow; checked: boolean; sortable?: boolean; lifted?: boolean }>()
const emit = defineEmits<{ drag: [event: PointerEvent]; nudge: [delta: number]; toggle: [] }>()

const { t } = useI18n()
const { current } = useLocale()
const { activeLists, rules, editTodo, removeTodo, moveTodo } = useTodos()

const editing = ref(false)
const draft = ref('')
const editInput = ref<HTMLInputElement | null>(null)
const detailsOpen = ref(false)

const repeating = computed(() =>
  Boolean(props.row.value.recurrence && rules.value.some((r) => r.rkey === props.row.value.recurrence)),
)
const dueLabel = computed(() => {
  const due = props.row.value.dueOn
  if (!due || due === dayKey(new Date())) return ''
  return new Intl.DateTimeFormat(current.value, { weekday: 'short', day: 'numeric', month: 'short' }).format(
    new Date(`${due}T00:00:00`),
  )
})
const overdue = computed(() => isOverdue(props.row.value.dueOn, props.checked))
const reminderLabel = computed(() => {
  const at = props.row.value.remindAt
  if (!at || props.checked) return ''
  return new Intl.DateTimeFormat(current.value, { weekday: 'short', hour: 'numeric' }).format(new Date(at))
})
const linkText = computed(() => (props.row.value.link ? linkLabel(props.row.value.link) : ''))

async function startEdit() {
  draft.value = props.row.value.text
  editing.value = true
  await nextTick()
  editInput.value?.focus()
  editInput.value?.select()
}

async function commit() {
  if (!editing.value) return
  editing.value = false
  await editTodo(props.row.rkey, draft.value)
}

function cancel() {
  editing.value = false
}

const menu = computed<DropdownMenuItem[] | DropdownMenuItem[][]>(() => {
  const moves = activeLists.value
    .filter((l) => l.rkey !== props.row.value.list)
    .map((l) => ({
      label: l.value.name,
      icon: 'i-lucide-arrow-right',
      onSelect: () => void moveTodo(props.row.rkey, l.rkey),
    }))
  return [
    [
      { label: t('todo.edit'), icon: 'i-lucide-pencil', onSelect: () => void startEdit() },
      { label: t('details.open'), icon: 'i-lucide-sliders-horizontal', onSelect: () => (detailsOpen.value = true) },
    ],
    ...(moves.length ? [[{ label: t('todo.moveTo'), type: 'label' as const }, ...moves]] : []),
    [
      {
        label: t('common.delete'),
        icon: 'i-lucide-trash-2',
        color: 'error' as const,
        onSelect: () => void removeTodo(props.row.rkey),
      },
    ],
  ]
})

defineExpose({ startEdit })
</script>

<template>
  <div
    class="group relative flex items-start gap-3 rounded-lg px-3 py-2 transition-colors focus-within:bg-(--ui-bg-muted) hover:bg-(--ui-bg-muted)"
    :class="{ 'todo-done': checked, 'todo-lifted-row': lifted }"
    :data-todo="row.rkey"
  >
    <button
      v-if="sortable"
      type="button"
      data-drag-handle
      class="text-muted hover:text-default absolute -start-4 top-2 z-10 flex h-6 w-4 cursor-grab touch-none items-center justify-center rounded-md opacity-100 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 active:cursor-grabbing sm:-start-7 sm:w-5 [@media(hover:hover)]:opacity-0"
      :aria-label="$t('todo.reorder', { text: row.value.text })"
      @pointerdown="emit('drag', $event)"
      @keydown.up.prevent="emit('nudge', -1)"
      @keydown.down.prevent="emit('nudge', 1)"
    >
      <UIcon name="i-lucide-grip-vertical" class="size-4 shrink-0" aria-hidden="true" />
    </button>

    <TodoCheckbox
      class="mt-0.5"
      :checked="checked"
      :label="$t(checked ? 'todo.markOpen' : 'todo.markDone', { text: row.value.text })"
      @toggle="emit('toggle')"
    />

    <form v-if="editing" class="min-w-0 flex-1" @submit.prevent="commit">
      <input
        ref="editInput"
        v-model="draft"
        type="text"
        maxlength="500"
        class="border-default bg-default -mx-[9px] -my-1 h-8 w-[calc(100%+18px)] rounded-md border px-2 text-base"
        :aria-label="$t('todo.edit')"
        @blur="commit"
        @keydown.esc.prevent="cancel"
      />
    </form>
    <div v-else class="min-w-0 flex-1">
      <button
        type="button"
        class="block w-full cursor-text text-start text-base leading-6 focus:outline-none focus-visible:underline"
        @dblclick="startEdit"
        @keydown.f2.prevent="startEdit"
      >
        <span class="todo-text wrap-break-word">{{ row.value.text }}</span>
      </button>
      <p v-if="row.value.notes" class="text-muted mt-0.5 line-clamp-2 text-sm wrap-break-word">
        {{ row.value.notes }}
      </p>
      <div
        v-if="repeating || dueLabel || reminderLabel || row.value.link"
        class="text-muted mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs"
      >
        <span v-if="repeating" class="inline-flex items-center gap-1">
          <UIcon name="i-lucide-repeat" class="size-3" aria-hidden="true" />
          <span class="sr-only">{{ $t('recurrence.title') }}</span>
        </span>
        <span v-if="dueLabel" class="inline-flex items-center gap-1" :class="overdue ? 'text-warning' : ''">
          <UIcon name="i-lucide-calendar" class="size-3" aria-hidden="true" />
          <span class="sr-only">{{ $t('details.deadline') }}:</span>
          {{ dueLabel }}
        </span>
        <span v-if="reminderLabel" class="inline-flex items-center gap-1">
          <UIcon name="i-lucide-bell" class="size-3" aria-hidden="true" />
          <span class="sr-only">{{ $t('details.reminder') }}:</span>
          {{ reminderLabel }}
        </span>
        <a
          v-if="row.value.link"
          :href="row.value.link"
          target="_blank"
          rel="noopener noreferrer"
          class="hover:text-default inline-flex max-w-48 items-center gap-1 underline underline-offset-2"
        >
          <UIcon name="i-lucide-link" class="size-3 shrink-0" aria-hidden="true" />
          <span class="truncate">{{ linkText }}</span>
        </a>
      </div>
    </div>

    <UDropdownMenu :items="menu" :content="{ align: 'end' }">
      <UButton
        icon="i-lucide-ellipsis"
        color="neutral"
        variant="ghost"
        size="sm"
        class="-my-1 opacity-100 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100 [@media(hover:hover)]:opacity-0"
        :aria-label="$t('todo.actions', { text: row.value.text })"
      />
    </UDropdownMenu>
    <TodoDetails v-model:open="detailsOpen" :row="row" />
  </div>
</template>
