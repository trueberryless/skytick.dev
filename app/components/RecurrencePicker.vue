<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { RuleInput } from '~/composables/useTodos'
import { dayKey } from '~/utils/day'
import type { Freq } from '~/utils/records'
import { describeRule, weekdayNames } from '~/utils/recurrenceLabel'

const model = defineModel<RuleInput | null>({ default: null })
const { compact = false, labelled = false } = defineProps<{ compact?: boolean; labelled?: boolean }>()

const { t } = useI18n()
const { current } = useLocale()

const open = defineModel<boolean>('open', { default: false })
const freq = ref<Freq>('daily')
const interval = ref(1)
const weekdays = ref<number[]>([new Date().getDay()])
const monthDay = ref(new Date().getDate())
const remindOn = ref(false)
const remindHour = ref(9)
const hours = computed(() => {
  const format = new Intl.DateTimeFormat(current.value, { hour: 'numeric' })
  return Array.from({ length: 24 }, (_, hour) => ({ value: hour, label: format.format(new Date(2026, 0, 1, hour)) }))
})

watch(open, (isOpen) => {
  const rule = model.value
  if (!isOpen || !rule) return
  freq.value = rule.freq
  interval.value = rule.interval
  weekdays.value = rule.weekdays?.length ? [...rule.weekdays] : [new Date().getDay()]
  monthDay.value = rule.monthDay ?? new Date().getDate()
  remindOn.value = rule.remindHour !== undefined
  remindHour.value = rule.remindHour ?? 9
})

const freqs: Freq[] = ['daily', 'weekly', 'monthly', 'yearly']
const days = computed(() => weekdayNames(current.value))

function build(): RuleInput {
  const startOn = dayKey(new Date())
  return {
    freq: freq.value,
    interval: Math.max(1, Math.floor(interval.value) || 1),
    ...(freq.value === 'weekly' ? { weekdays: weekdays.value.toSorted((a, b) => a - b) } : {}),
    ...(freq.value === 'monthly' ? { monthDay: monthDay.value } : {}),
    ...(remindOn.value ? { remindHour: remindHour.value } : {}),
    startOn,
  }
}

const summary = computed(() => (model.value ? describeRule(model.value, t, current.value) : t('recurrence.never')))

function apply() {
  if (freq.value === 'weekly' && weekdays.value.length === 0) weekdays.value = [new Date().getDay()]
  model.value = build()
  open.value = false
}

function clear() {
  model.value = null
  open.value = false
}

function toggleDay(day: number) {
  weekdays.value = weekdays.value.includes(day) ? weekdays.value.filter((d) => d !== day) : [...weekdays.value, day]
}
</script>

<template>
  <UPopover v-model:open="open" :content="{ align: 'end', collisionPadding: 12 }">
    <button
      type="button"
      class="picker-chip"
      :class="{ 'picker-chip-set': model }"
      :aria-label="model ? `${$t('recurrence.title')}: ${summary}` : $t('recurrence.title')"
      :title="$t('recurrence.title')"
    >
      <UIcon name="i-lucide-repeat" class="size-4 shrink-0" aria-hidden="true" />
      <span v-if="labelled" class="max-w-48 truncate">{{ model ? summary : $t('recurrence.title') }}</span>
      <span v-else-if="model && !compact" class="max-w-40 truncate max-sm:hidden">{{ summary }}</span>
    </button>
    <template #content>
      <form class="w-72 space-y-4 p-4" @submit.prevent="apply">
        <p class="text-sm font-semibold">{{ $t('recurrence.title') }}</p>

        <div class="grid grid-cols-4 gap-1" role="radiogroup" :aria-label="$t('recurrence.frequency')">
          <button
            v-for="f in freqs"
            :key="f"
            type="button"
            role="radio"
            :aria-checked="freq === f"
            class="rounded-md px-2 py-1.5 text-xs font-medium transition-colors"
            :class="freq === f ? 'bg-accent' : 'bg-muted hover:bg-elevated'"
            @click="freq = f"
          >
            {{ $t(`recurrence.freq.${f}`) }}
          </button>
        </div>

        <label class="flex items-center gap-2 text-sm">
          <span>{{ $t('recurrence.every') }}</span>
          <input
            v-model.number="interval"
            type="number"
            min="1"
            max="99"
            inputmode="numeric"
            class="border-default bg-default w-16 rounded-md border px-2 py-1 text-sm"
          />
          <span>{{ $t(`recurrence.unit.${freq}`, interval) }}</span>
        </label>

        <div v-if="freq === 'weekly'" class="flex flex-wrap gap-1" role="group" :aria-label="$t('recurrence.onDays')">
          <button
            v-for="(name, day) in days"
            :key="day"
            type="button"
            :aria-pressed="weekdays.includes(day)"
            class="rounded-md px-2 py-1 text-xs font-medium transition-colors"
            :class="weekdays.includes(day) ? 'bg-accent' : 'bg-muted hover:bg-elevated'"
            @click="toggleDay(day)"
          >
            {{ name }}
          </button>
        </div>

        <label v-if="freq === 'monthly'" class="flex items-center gap-2 text-sm">
          <span>{{ $t('recurrence.onDay') }}</span>
          <input
            v-model.number="monthDay"
            type="number"
            min="1"
            max="31"
            inputmode="numeric"
            class="border-default bg-default w-16 rounded-md border px-2 py-1 text-sm"
          />
        </label>

        <div class="space-y-2">
          <label class="flex items-center gap-2 text-sm">
            <input v-model="remindOn" type="checkbox" class="size-4 accent-(--accent)" />
            {{ $t('recurrence.remind') }}
          </label>
          <select
            v-if="remindOn"
            v-model.number="remindHour"
            :aria-label="$t('details.reminderHour')"
            class="border-default bg-default rounded-md border px-2 py-1 text-sm"
          >
            <option v-for="h in hours" :key="h.value" :value="h.value">{{ h.label }}</option>
          </select>
        </div>

        <div class="flex justify-between gap-2">
          <UButton
            v-if="model"
            type="button"
            color="neutral"
            variant="ghost"
            size="sm"
            :label="$t('recurrence.remove')"
            @click="clear"
          />
          <span v-else />
          <UButton type="submit" size="sm" :label="$t('common.save')" />
        </div>
      </form>
    </template>
  </UPopover>
</template>
