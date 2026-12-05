<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { dayKey } from '~/utils/day'
import { formatDue } from '~/utils/due'
import { nextOccurrence } from '~/utils/recurrence'
import { describeRule } from '~/utils/recurrenceLabel'

const props = defineProps<{ listId: string }>()

const { t } = useI18n()
const { current } = useLocale()
const { rules, updateRule, removeRule } = useTodos()
const collapsed = useCollapsed()

const rows = computed(() =>
  rules.value
    .filter((r) => r.value.list === props.listId)
    .map((r) => {
      const next = nextOccurrence(r.value, dayKey(new Date()))
      return {
        rkey: r.rkey,
        text: r.value.text,
        paused: r.value.paused === true,
        summary: describeRule(r.value, t, current.value),
        next: next ? formatDue(next, current.value, new Date()) : '',
      }
    })
    .sort((a, b) => a.text.localeCompare(b.text, current.value)),
)

const open = computed({
  get: () => collapsed.value[`rules:${props.listId}`] === false,
  set: (value: boolean) => (collapsed.value = { ...collapsed.value, [`rules:${props.listId}`]: !value }),
})
</script>

<template>
  <section v-if="rows.length" :aria-label="$t('recurrence.section', rows.length)">
    <button
      type="button"
      class="section-toggle"
      :aria-expanded="open"
      :aria-controls="`rules-${listId}`"
      @click="open = !open"
    >
      <UIcon name="i-lucide-chevron-right" class="section-chevron size-4" aria-hidden="true" />
      <span>{{ $t('recurrence.section', rows.length) }}</span>
    </button>
    <div :id="`rules-${listId}`" class="collapse-panel" :data-open="open">
      <div class="collapse-inner">
        <TransitionGroup tag="ul" name="task" role="list" class="task-list pt-1">
          <li v-for="row in rows" :key="row.rkey" class="task-item">
            <div class="task-item-inner">
              <div class="rule-row">
                <span class="task-check grid size-5 place-items-center" aria-hidden="true">
                  <UIcon :name="row.paused ? 'i-lucide-circle-pause' : 'i-lucide-repeat'" class="text-muted size-4" />
                </span>
                <div class="min-w-0 flex-1 py-0.5" :class="{ 'opacity-60': row.paused }">
                  <p class="truncate">{{ row.text }}</p>
                  <p class="text-muted truncate text-xs">
                    {{ row.summary }}
                    <template v-if="row.next && !row.paused">
                      · {{ $t('recurrence.next', { date: row.next }) }}</template
                    >
                    <template v-if="row.paused"> · {{ $t('recurrence.paused') }}</template>
                  </p>
                </div>
                <div class="flex shrink-0 items-center gap-0.5">
                  <UButton
                    :icon="row.paused ? 'i-lucide-play' : 'i-lucide-pause'"
                    color="neutral"
                    variant="ghost"
                    size="md"
                    square
                    :aria-label="$t(row.paused ? 'recurrence.resume' : 'recurrence.pause', { text: row.text })"
                    @click="updateRule(row.rkey, { paused: row.paused ? undefined : true })"
                  />
                  <UButton
                    icon="i-lucide-trash-2"
                    color="neutral"
                    variant="ghost"
                    size="md"
                    square
                    :aria-label="$t('recurrence.delete', { text: row.text })"
                    @click="removeRule(row.rkey)"
                  />
                </div>
              </div>
            </div>
          </li>
        </TransitionGroup>
      </div>
    </div>
  </section>
</template>
