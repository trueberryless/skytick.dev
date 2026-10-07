<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { describeRule } from '~/utils/recurrenceLabel'
import { nextOccurrence } from '~/utils/recurrence'
import { dayKey } from '~/utils/day'

const { t } = useI18n()
const { current } = useLocale()
const { rules, activeLists, updateRule, removeRule } = useTodos()
const { flags } = useAdaptive()

const rows = computed(() =>
  rules.value
    .map((r) => {
      const next = nextOccurrence(r.value, dayKey(new Date()))
      return {
        rkey: r.rkey,
        text: r.value.text,
        paused: r.value.paused === true,
        list:
          activeLists.value.length > 1 ? activeLists.value.find((l) => l.rkey === r.value.list)?.value.name : undefined,
        summary: describeRule(r.value, t, current.value),
        next: next
          ? new Intl.DateTimeFormat(current.value, { weekday: 'short', day: 'numeric', month: 'short' }).format(
              new Date(`${next}T00:00:00`),
            )
          : '',
      }
    })
    .sort((a, b) => a.text.localeCompare(b.text, current.value)),
)
</script>

<template>
  <div
    v-if="flags.recurringSection"
    class="pointer-events-none fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-30 m-0 md:bottom-24"
  >
    <div class="mx-auto flex max-w-5xl px-4">
      <UPopover :content="{ side: 'top', align: 'start', sideOffset: 8, collisionPadding: 16 }">
        <button
          type="button"
          class="border-accented bg-default hover:text-accent pointer-events-auto inline-flex items-center gap-2 rounded-full border px-3.5 py-2 text-sm font-medium shadow-md transition-colors"
        >
          <UIcon name="i-lucide-repeat" class="size-4" aria-hidden="true" />
          {{ $t('recurrence.section', rows.length) }}
          <UIcon name="i-lucide-chevron-up" class="size-4" aria-hidden="true" />
        </button>
        <template #content>
          <ul
            class="max-h-[min(var(--reka-popper-available-height,24rem),32rem)] w-[min(28rem,calc(100vw-2rem))] space-y-1 overflow-y-auto p-2"
            :aria-label="$t('recurrence.section', rows.length)"
          >
            <li
              v-for="row in rows"
              :key="row.rkey"
              class="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-(--ui-bg-muted)"
            >
              <div class="min-w-0 flex-1" :class="row.paused ? 'opacity-60' : ''">
                <p class="truncate text-sm">{{ row.text }}</p>
                <p class="text-muted truncate text-xs">
                  {{ row.summary }}<template v-if="row.list"> · {{ row.list }}</template
                  ><template v-if="row.next && !row.paused">
                    · {{ $t('recurrence.next', { date: row.next }) }}</template
                  >
                </p>
              </div>
              <UButton
                :icon="row.paused ? 'i-lucide-play' : 'i-lucide-pause'"
                color="neutral"
                variant="ghost"
                size="sm"
                :aria-label="$t(row.paused ? 'recurrence.resume' : 'recurrence.pause', { text: row.text })"
                @click="updateRule(row.rkey, { paused: row.paused ? undefined : true })"
              />
              <UButton
                icon="i-lucide-trash-2"
                color="neutral"
                variant="ghost"
                size="sm"
                :aria-label="$t('recurrence.delete', { text: row.text })"
                @click="removeRule(row.rkey)"
              />
            </li>
          </ul>
        </template>
      </UPopover>
    </div>
  </div>
</template>
