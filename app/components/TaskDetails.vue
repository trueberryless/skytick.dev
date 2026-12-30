<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { RuleInput } from '~/composables/useTodos'
import { dayKey } from '~/utils/day'
import { MAX_DESCRIPTION, MAX_LINK, normalizeLink, splitReminder, toReminderIso } from '~/utils/taskFields'
import { parentChoices, resolveParents } from '~/utils/tree'

const PATH_SEPARATOR = ' › '

const { t } = useI18n()
const toast = useToast()
const openRkey = useTaskDetails()
const {
  todos,
  rules,
  activeLists,
  activeListId,
  updateTodo,
  removeTodo,
  toggleTodo,
  addRule,
  updateRule,
  setParent,
  setActiveList,
} = useTodos()
const { undo } = useHistory()
const { current } = useLocale()
const { permission, requestPermission } = useReminders()
const isDesktop = useMediaQuery('(min-width: 48rem)')
const { focusTask } = useFocusedTask()
const { view } = useViewMode()

const live = computed(() => todos.value.find((x) => x.rkey === openRkey.value) ?? null)
const shown = shallowRef(live.value)
watch(live, (value) => {
  if (value) shown.value = value
})
const row = computed(() => live.value ?? shown.value)
const open = computed({
  get: () => Boolean(live.value),
  set: (value: boolean) => {
    if (!value) openRkey.value = null
  },
})

const title = ref('')
const notes = ref('')
const link = ref('')
const linkError = ref(false)
const reminderOn = ref(false)
const remindDay = ref('')
const remindHour = ref(9)
const subtaskInput = ref<HTMLInputElement | null>(null)
const subtaskRow = ref<HTMLElement | null>(null)

const rule = computed(() => rules.value.find((r) => r.rkey === row.value?.value.recurrence) ?? null)
const ruleModel = computed<RuleInput | null>({
  get: () => (rule.value && !rule.value.value.paused ? rule.value.value : null),
  set: (value) => void applyRule(value),
})
const dueModel = computed({
  get: () => row.value?.value.dueOn ?? '',
  set: (value: string) => row.value && void updateTodo(row.value.rkey, { dueOn: value || null }),
})
const listModel = computed({
  get: () => row.value?.value.list ?? '',
  set: (value: string) => row.value && void updateTodo(row.value.rkey, { list: value }),
})
const listItems = computed(() => activeLists.value.map((l) => ({ label: l.value.name, value: l.rkey })))
const children = computed(() =>
  row.value
    ? todos.value
        .filter((x) => x.value.parent === row.value!.rkey)
        .sort((a, b) => (a.value.order ?? 0) - (b.value.order ?? 0))
    : [],
)
const isSubtask = computed(() => Boolean(row.value?.value.parent))
const parentItems = computed(() => {
  const task = row.value
  if (!task) return []
  const { list, parent } = task.value
  const rows = todos.value
    .filter((x) => x.value.list === list)
    .sort((a, b) => (a.value.order ?? 0) - (b.value.order ?? 0))
  const byKey = new Map(rows.map((x) => [x.rkey, x]))
  const parents = resolveParents(rows.map((x) => ({ list: x.value.list, parent: x.value.parent, rkey: x.rkey })))
  return parentChoices(
    parents,
    rows.map((x) => x.rkey),
    task.rkey,
  )
    .filter(({ rkey }) => !byKey.get(rkey)?.value.done || rkey === parent)
    .map(({ path, rkey }) => ({
      label: t('todo.nestInto', {
        parent: path.map((key) => (key ? (byKey.get(key)?.value.text ?? '') : '…')).join(PATH_SEPARATOR),
      }),
      value: rkey,
    }))
})
const parentModel = computed({
  get: () => row.value?.value.parent ?? '',
  set: (value: string) => row.value && void setParent(row.value.rkey, value || null),
})
const {
  discard: discardSubtask,
  hasText: hasSubtask,
  leave: leaveSubtask,
  submit: addSubtask,
  text: subtask,
} = useTaskDraft({
  optionsFor: (target) => ({ ...target }),
  root: subtaskRow,
  target: () => ({ listId: row.value?.value.list ?? '', parent: row.value?.rkey }),
})
watch(open, (isOpen) => {
  if (!isOpen) leaveSubtask()
})

async function openAsList() {
  const task = row.value
  if (!task) return
  openRkey.value = null
  if (view.value !== 'board' && task.value.list !== activeListId.value) setActiveList(task.value.list)
  await focusTask(task.rkey)
  document.querySelector<HTMLElement>('[data-trail-current]')?.focus()
}

const createdLabel = computed(() =>
  row.value
    ? new Intl.DateTimeFormat(current.value, { dateStyle: 'medium' }).format(new Date(row.value.value.createdAt))
    : '',
)
const hours = computed(() => {
  const format = new Intl.DateTimeFormat(current.value, { hour: 'numeric' })
  return Array.from({ length: 24 }, (_, hour) => ({ value: hour, label: format.format(new Date(2026, 0, 1, hour)) }))
})

watch(
  () => row.value?.rkey,
  () => syncFields(),
  { immediate: true },
)
watch(
  () => row.value?.value,
  () => {
    const active = document.activeElement
    if (active instanceof HTMLElement && active.closest('[data-task-details]')) return
    syncFields()
  },
)

function syncFields() {
  const value = row.value?.value
  if (!value) return
  title.value = value.text
  notes.value = value.notes ?? ''
  link.value = value.link ?? ''
  linkError.value = false
  const reminder = splitReminder(value.remindAt)
  reminderOn.value = Boolean(reminder)
  remindDay.value = reminder?.day ?? value.dueOn ?? dayKey(new Date())
  remindHour.value = reminder?.hour ?? 9
  subtask.value = ''
}

async function saveTitle() {
  if (!row.value || !title.value.trim()) {
    title.value = row.value?.value.text ?? ''
    return
  }
  if (title.value.trim() !== row.value.value.text) await updateTodo(row.value.rkey, { text: title.value })
}

async function saveNotes() {
  if (row.value && notes.value !== (row.value.value.notes ?? ''))
    await updateTodo(row.value.rkey, { notes: notes.value })
}

async function saveLink() {
  if (!row.value) return
  const normalized = normalizeLink(link.value)
  if (normalized === null) {
    linkError.value = true
    return
  }
  if (normalized !== (row.value.value.link ?? '')) await updateTodo(row.value.rkey, { link: normalized })
  link.value = normalized
}

async function saveReminder() {
  if (!row.value) return
  const remindAt = reminderOn.value ? toReminderIso(remindDay.value, remindHour.value) : null
  await updateTodo(row.value.rkey, { remindAt })
  if (remindAt) void requestPermission()
}

async function applyRule(value: RuleInput | null) {
  const task = row.value
  if (!task) return
  if (rule.value) {
    if (value) await updateRule(rule.value.rkey, { ...value, paused: undefined })
    else await updateRule(rule.value.rkey, { paused: true })
    return
  }
  if (!value) return
  const startOn = task.value.dueOn ?? value.startOn
  const rkey = await addRule(task.value.text, task.value.list, { ...value, startOn, lastGeneratedOn: startOn })
  await updateTodo(task.rkey, { recurrence: rkey, occurrenceOn: startOn, dueOn: startOn })
}

function addSubtaskOrFocus() {
  subtaskInput.value?.focus()
  void addSubtask()
}

async function remove() {
  const task = row.value
  if (!task) return
  discardSubtask()
  openRkey.value = null
  await removeTodo(task.rkey)
  toast.add({
    title: t('details.deleted'),
    description: task.value.text,
    icon: 'i-lucide-trash-2',
    duration: 5000,
    actions: [{ label: t('history.undo'), icon: 'i-lucide-undo-2', onClick: () => void undo() }],
  })
}
</script>

<template>
  <USlideover
    v-model:open="open"
    :side="isDesktop ? 'right' : 'bottom'"
    :title="$t('details.title')"
    :description="$t('details.description')"
    :ui="{
      content: isDesktop ? 'max-w-md' : 'max-h-[88dvh] rounded-t-xl',
      body: 'p-0 sm:p-0',
      description: 'sr-only',
      footer: 'pb-[max(1rem,env(safe-area-inset-bottom))]',
    }"
  >
    <template #body>
      <form v-if="row" data-task-details class="details" @submit.prevent>
        <div class="flex items-start gap-3">
          <TodoCheckbox
            class="mt-2.5"
            :checked="row.value.done"
            :label="$t(row.value.done ? 'todo.markOpen' : 'todo.markDone', { text: row.value.text })"
            @toggle="toggleTodo(row.rkey)"
          />
          <textarea
            v-model="title"
            rows="1"
            maxlength="500"
            class="details-title field-sizing-content"
            :aria-label="$t('details.text')"
            @blur="saveTitle"
            @keydown.enter.prevent="($event.target as HTMLElement).blur()"
          />
        </div>

        <label class="details-field">
          <UIcon name="i-lucide-align-left" class="details-icon" aria-hidden="true" />
          <span class="sr-only">{{ $t('details.notes') }}</span>
          <textarea
            v-model="notes"
            rows="1"
            :maxlength="MAX_DESCRIPTION"
            class="details-input field-sizing-content"
            :placeholder="$t('details.notesPlaceholder')"
            @blur="saveNotes"
          />
        </label>

        <div class="details-field details-field-center">
          <UIcon name="i-lucide-calendar-clock" class="details-icon" aria-hidden="true" />
          <div class="flex min-w-0 flex-wrap items-center gap-2">
            <DuePicker v-model="dueModel" labelled class="details-chip" />
            <RecurrencePicker v-if="!isSubtask" v-model="ruleModel" labelled class="details-chip" />
          </div>
        </div>

        <fieldset class="details-field">
          <UIcon name="i-lucide-bell" class="details-icon mt-1.5" aria-hidden="true" />
          <div class="min-w-0 flex-1 space-y-2">
            <legend class="sr-only">{{ $t('details.reminder') }}</legend>
            <USwitch
              v-model="reminderOn"
              :label="$t('details.reminder')"
              class="mt-1.5"
              @update:model-value="saveReminder"
            />
            <div v-if="reminderOn" class="flex flex-wrap gap-2">
              <input
                v-model="remindDay"
                type="date"
                required
                class="details-box w-auto"
                :aria-label="$t('details.reminderDay')"
                @change="saveReminder"
              />
              <select
                v-model.number="remindHour"
                class="details-box w-auto"
                :aria-label="$t('details.reminderHour')"
                @change="saveReminder"
              >
                <option v-for="h in hours" :key="h.value" :value="h.value">{{ h.label }}</option>
              </select>
            </div>
            <p v-if="reminderOn" class="text-muted text-xs">{{ $t('details.reminderHint') }}</p>
            <p
              v-if="reminderOn && (permission === 'denied' || permission === 'unsupported')"
              class="text-warning text-xs"
              role="status"
            >
              {{ $t('details.reminderBlocked') }}
            </p>
          </div>
        </fieldset>

        <label class="details-field details-field-center">
          <UIcon name="i-lucide-link" class="details-icon" aria-hidden="true" />
          <span class="sr-only">{{ $t('details.link') }}</span>
          <input
            v-model="link"
            type="text"
            inputmode="url"
            autocapitalize="none"
            spellcheck="false"
            :maxlength="MAX_LINK"
            placeholder="https://"
            class="details-input"
            :aria-invalid="linkError"
            :aria-describedby="linkError ? 'task-link-error' : undefined"
            @input="linkError = false"
            @blur="saveLink"
          />
        </label>
        <p v-if="linkError" id="task-link-error" class="text-error -mt-2 ps-9 text-xs" role="alert">
          {{ $t('details.linkInvalid') }}
        </p>

        <label v-if="listItems.length > 1 && !isSubtask" class="details-field details-field-center">
          <UIcon name="i-lucide-list" class="details-icon" aria-hidden="true" />
          <span class="sr-only">{{ $t('details.list') }}</span>
          <select v-model="listModel" class="details-box">
            <option v-for="item in listItems" :key="item.value" :value="item.value">{{ item.label }}</option>
          </select>
        </label>

        <label v-if="parentItems.length" class="details-field details-field-center">
          <UIcon name="i-lucide-corner-down-right" class="details-icon" aria-hidden="true" />
          <span class="sr-only">{{ $t('details.mainTask') }}</span>
          <select v-model="parentModel" class="details-box">
            <option value="">{{ $t('details.notSubtask') }}</option>
            <option v-for="item in parentItems" :key="item.value" :value="item.value">{{ item.label }}</option>
          </select>
        </label>

        <div class="details-field">
          <UIcon
            name="i-lucide-list-tree"
            class="details-icon"
            :class="children.length ? 'mt-1.5' : 'mt-2'"
            aria-hidden="true"
          />
          <div class="min-w-0 flex-1">
            <p class="sr-only">{{ $t('details.subtasks') }}</p>
            <ul v-if="children.length" class="mb-1" role="list" :aria-label="$t('details.subtasks')">
              <li v-for="child in children" :key="child.rkey" class="flex items-center gap-3 py-1.5">
                <TodoCheckbox
                  :checked="child.value.done"
                  :label="$t(child.value.done ? 'todo.markOpen' : 'todo.markDone', { text: child.value.text })"
                  @toggle="toggleTodo(child.rkey)"
                />
                <button
                  type="button"
                  class="min-w-0 flex-1 truncate text-start text-sm"
                  :class="{ 'text-muted line-through': child.value.done }"
                  @click="openRkey = child.rkey"
                >
                  {{ child.value.text }}
                </button>
              </li>
            </ul>
            <div ref="subtaskRow" class="flex items-center gap-3">
              <button
                type="button"
                class="composer-icon"
                :class="{ 'composer-icon-ready': hasSubtask }"
                :aria-label="$t('details.addSubtask')"
                @click="addSubtaskOrFocus"
                @mousedown.prevent
              >
                <UIcon name="i-lucide-plus" class="size-4" aria-hidden="true" />
              </button>
              <input
                ref="subtaskInput"
                :value="subtask"
                type="text"
                maxlength="500"
                enterkeyhint="done"
                class="details-input"
                :placeholder="$t('details.addSubtask')"
                :aria-label="$t('details.addSubtask')"
                @input="subtask = ($event.target as HTMLInputElement).value"
                @keydown.enter.prevent="!$event.isComposing && addSubtask()"
              />
            </div>
            <button type="button" class="details-open-list" @click="openAsList">
              <span class="grid size-5 shrink-0 place-items-center" aria-hidden="true">
                <UIcon name="i-lucide-arrow-up-right" class="size-4" />
              </span>
              <span class="flex min-w-0 items-center gap-1">
                {{ $t('details.openAsList') }}
              </span>
            </button>
          </div>
        </div>
      </form>
    </template>
    <template #footer>
      <div v-if="row" class="flex w-full items-center gap-2">
        <UButton
          v-if="isSubtask"
          color="neutral"
          variant="ghost"
          icon="i-lucide-arrow-left"
          :label="$t('details.parent')"
          @click="openRkey = row.value.parent ?? null"
        />
        <p v-else class="text-muted min-w-0 flex-1 truncate text-xs">
          {{ $t('details.created', { date: createdLabel }) }}
        </p>
        <div v-if="isSubtask" class="flex-1" />
        <UButton color="error" variant="ghost" icon="i-lucide-trash-2" :label="$t('common.delete')" @click="remove" />
      </div>
    </template>
  </USlideover>
</template>
