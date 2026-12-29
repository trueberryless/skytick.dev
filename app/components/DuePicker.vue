<script setup lang="ts">
import { CalendarDate } from '@internationalized/date'
import { useI18n } from 'vue-i18n'
import { parseDayKey } from '~/utils/day'
import { dueKind, formatDue, quickDates } from '~/utils/due'

const model = defineModel<string>({ default: '' })
const {
  compact = false,
  label,
  labelled = false,
} = defineProps<{ compact?: boolean; label?: string; labelled?: boolean }>()

const { t } = useI18n()
const { current } = useLocale()
const open = defineModel<boolean>('open', { default: false })

const quick = computed(() => quickDates(new Date()))
const display = computed(() => {
  if (!model.value) return ''
  const kind = dueKind(model.value, quick.value.today)
  if (kind === 'today') return t('due.today')
  if (kind === 'tomorrow') return t('due.tomorrow')
  return formatDue(model.value, current.value, new Date())
})
const overdue = computed(() => Boolean(model.value) && dueKind(model.value, quick.value.today) === 'overdue')

const calendar = computed({
  get: () => {
    const date = parseDayKey(model.value)
    return date ? new CalendarDate(date.getFullYear(), date.getMonth() + 1, date.getDate()) : undefined
  },
  set: (value: CalendarDate | undefined) => {
    if (!value) return
    pick(`${value.year}-${String(value.month).padStart(2, '0')}-${String(value.day).padStart(2, '0')}`)
  },
})

function pick(day: string) {
  model.value = day
  open.value = false
}

function clear() {
  model.value = ''
  open.value = false
}
</script>

<template>
  <UPopover v-model:open="open" :content="{ align: 'end', collisionPadding: 12 }">
    <button
      type="button"
      class="picker-chip"
      :class="{ 'picker-chip-set': model, 'text-error': overdue }"
      :aria-label="model ? `${label ?? $t('due.title')}: ${display}` : (label ?? $t('due.title'))"
      :title="label ?? $t('due.title')"
    >
      <UIcon name="i-lucide-calendar" class="size-4 shrink-0" aria-hidden="true" />
      <span v-if="labelled" class="truncate">{{ model ? display : $t('due.add') }}</span>
      <span v-else-if="model && !compact" class="truncate max-sm:hidden">{{ display }}</span>
    </button>
    <template #content>
      <div class="w-72 space-y-2 p-2">
        <div class="grid grid-cols-3 gap-1">
          <button type="button" class="quick-date" @click="pick(quick.today)">
            <UIcon name="i-lucide-sun" class="size-4" aria-hidden="true" />
            {{ $t('due.today') }}
          </button>
          <button type="button" class="quick-date" @click="pick(quick.tomorrow)">
            <UIcon name="i-lucide-sunrise" class="size-4" aria-hidden="true" />
            {{ $t('due.tomorrow') }}
          </button>
          <button type="button" class="quick-date" @click="pick(quick.nextWeek)">
            <UIcon name="i-lucide-calendar-range" class="size-4" aria-hidden="true" />
            {{ $t('due.nextWeek') }}
          </button>
        </div>
        <UCalendar v-model="calendar" :locale="current" size="sm" class="mx-auto" />
        <div v-if="model" class="border-default flex justify-end border-t pt-2">
          <UButton
            color="neutral"
            variant="ghost"
            size="sm"
            icon="i-lucide-x"
            :label="$t('due.clear')"
            @click="clear"
          />
        </div>
      </div>
    </template>
  </UPopover>
</template>
