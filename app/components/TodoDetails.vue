<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { TodoRow } from '~/composables/useTodos'
import { dayKey } from '~/utils/day'
import { MAX_DESCRIPTION, MAX_LINK, normalizeLink, splitReminder, toReminderIso } from '~/utils/taskFields'

const props = defineProps<{ row: TodoRow }>()
const open = defineModel<boolean>('open', { required: true })

const { t } = useI18n()
const { activeLists, updateTodo } = useTodos()
const { current } = useLocale()
const { permission, requestPermission } = useReminders()

const text = ref('')
const description = ref('')
const link = ref('')
const dueOn = ref('')
const remindDay = ref('')
const remindHour = ref(9)
const reminderOn = ref(false)
const list = ref('')
const linkError = ref(false)

const hours = computed(() => {
  const format = new Intl.DateTimeFormat(current.value, { hour: 'numeric' })
  return Array.from({ length: 24 }, (_, hour) => ({
    value: hour,
    label: format.format(new Date(2026, 0, 1, hour)),
  }))
})

watch(
  open,
  (isOpen) => {
    if (!isOpen) return
    const v = props.row.value
    text.value = v.text
    description.value = v.notes ?? ''
    link.value = v.link ?? ''
    dueOn.value = v.dueOn ?? ''
    const reminder = splitReminder(v.remindAt)
    reminderOn.value = Boolean(reminder)
    remindDay.value = reminder?.day ?? v.dueOn ?? dayKey(new Date())
    remindHour.value = reminder?.hour ?? 9
    list.value = v.list
    linkError.value = false
  },
  { immediate: true },
)

watch(reminderOn, (on) => {
  if (on && !remindDay.value) remindDay.value = dueOn.value || dayKey(new Date())
})

async function save() {
  const normalized = normalizeLink(link.value)
  if (normalized === null) {
    linkError.value = true
    return
  }
  const remindAt = reminderOn.value ? toReminderIso(remindDay.value, remindHour.value) : null
  await updateTodo(props.row.rkey, {
    text: text.value,
    notes: description.value,
    link: normalized,
    dueOn: dueOn.value || null,
    remindAt,
    list: list.value,
  })
  if (remindAt) void requestPermission()
  open.value = false
}

const listItems = computed(() => activeLists.value.map((l) => ({ label: l.value.name, value: l.rkey })))
const fieldClass = 'border-default bg-default w-full rounded-md border px-3 py-2 text-sm'
</script>

<template>
  <UModal v-model:open="open" :title="$t('details.title')" :description="$t('details.description')">
    <template #body>
      <form id="task-details" class="space-y-4" @submit.prevent="save">
        <label class="block space-y-1">
          <span class="text-sm font-medium">{{ $t('details.text') }}</span>
          <input v-model="text" type="text" maxlength="500" required :class="fieldClass" />
        </label>

        <label class="block space-y-1">
          <span class="text-sm font-medium">{{ $t('details.notes') }}</span>
          <textarea v-model="description" rows="3" :maxlength="MAX_DESCRIPTION" :class="fieldClass" />
        </label>

        <label class="block space-y-1">
          <span class="text-sm font-medium">{{ $t('details.link') }}</span>
          <input
            v-model="link"
            type="text"
            inputmode="url"
            autocapitalize="none"
            spellcheck="false"
            :maxlength="MAX_LINK"
            placeholder="https://"
            :aria-invalid="linkError"
            :aria-describedby="linkError ? 'task-link-error' : undefined"
            :class="fieldClass"
            @input="linkError = false"
          />
          <span v-if="linkError" id="task-link-error" class="text-error block text-xs" role="alert">{{
            $t('details.linkInvalid')
          }}</span>
        </label>

        <label class="block space-y-1">
          <span class="text-sm font-medium">{{ $t('details.deadline') }}</span>
          <input v-model="dueOn" type="date" :class="fieldClass" />
        </label>

        <fieldset class="space-y-2">
          <legend class="sr-only">{{ $t('details.reminder') }}</legend>
          <label class="flex items-center gap-2 text-sm font-medium">
            <input v-model="reminderOn" type="checkbox" class="size-4 accent-(--accent)" />
            {{ $t('details.reminder') }}
          </label>
          <div v-if="reminderOn" class="flex flex-wrap gap-2">
            <input
              v-model="remindDay"
              type="date"
              required
              :aria-label="$t('details.reminderDay')"
              :class="[fieldClass, 'w-auto']"
            />
            <select
              v-model.number="remindHour"
              :aria-label="$t('details.reminderHour')"
              :class="[fieldClass, 'w-auto']"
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
        </fieldset>

        <label v-if="listItems.length > 1" class="block space-y-1">
          <span class="text-sm font-medium">{{ $t('details.list') }}</span>
          <select v-model="list" :class="fieldClass">
            <option v-for="item in listItems" :key="item.value" :value="item.value">{{ item.label }}</option>
          </select>
        </label>
      </form>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton color="neutral" variant="ghost" :label="$t('common.cancel')" @click="open = false" />
        <UButton type="submit" form="task-details" :label="$t('common.save')" />
      </div>
    </template>
  </UModal>
</template>
