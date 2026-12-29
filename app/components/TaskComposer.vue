<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { RuleInput } from '~/composables/useTodos'
import { STARRED_VIEW } from '~/composables/useTodos'
import { dayKey } from '~/utils/day'
import { dueKind, formatDue } from '~/utils/due'
import { describeRule } from '~/utils/recurrenceLabel'

const props = defineProps<{ compact?: boolean; listId: string }>()

const { t } = useI18n()
const { activeLists, todos } = useTodos()
const { focused } = useFocusedTask()
const { current } = useLocale()
const { flags, dismiss } = useAdaptive()

const dueOn = ref('')
const rule = ref<RuleInput | null>(null)
const starred = ref(false)
const pickingDue = ref(false)
const pickingRule = ref(false)
const form = ref<HTMLFormElement | null>(null)
const input = ref<HTMLInputElement | null>(null)

const inStarred = computed(() => props.listId === STARRED_VIEW)
const parent = computed(() => {
  const row = focused.value ? todos.value.find((x) => x.rkey === focused.value) : undefined
  return row && !inStarred.value && row.value.list === props.listId ? row : null
})
const label = computed(() => {
  if (parent.value) return t('todo.addSubtaskTo', { parent: parent.value.value.text })
  const list = props.compact ? activeLists.value.find((l) => l.rkey === props.listId) : undefined
  return list ? t('todo.addTo', { list: list.value.name }) : t('todo.add')
})
const { discard, hasText, submit, text } = useTaskDraft({
  isPicking: () => pickingDue.value || pickingRule.value,
  optionsFor: ({ listId, parent: parentKey }) => ({
    listId,
    ...(parentKey ? { first: true, parent: parentKey } : {}),
    ...(rule.value && !parentKey ? { rule: rule.value } : {}),
    ...(dueOn.value ? { dueOn: dueOn.value } : {}),
    ...(starred.value ? { starred: true } : {}),
  }),
  reset: () => {
    rule.value = null
    dueOn.value = ''
    starred.value = false
  },
  root: form,
  target: () => ({ listId: props.listId, parent: parent.value?.rkey }),
})
watch(parent, (task) => {
  if (task) rule.value = null
})
const summary = computed(() => (rule.value ? describeRule(rule.value, t, current.value) : ''))
const dueText = computed(() => {
  if (!dueOn.value) return ''
  const kind = dueKind(dueOn.value, dayKey(new Date()))
  if (kind === 'today') return t('due.today')
  if (kind === 'tomorrow') return t('due.tomorrow')
  return formatDue(dueOn.value, current.value, new Date())
})

async function add() {
  input.value?.focus()
  await submit()
}

function cancel(event: KeyboardEvent) {
  if (event.isComposing) return
  discard()
  input.value?.blur()
}

function keepFocus(event: MouseEvent) {
  if (event.target !== input.value) event.preventDefault()
}

function focus() {
  input.value?.focus()
  input.value?.select()
}

defineExpose({ focus })
</script>

<template>
  <form ref="form" class="space-y-1" @mousedown="keepFocus" @submit.prevent="add">
    <div class="composer">
      <button type="submit" class="composer-icon" :class="{ 'composer-icon-ready': hasText }" :aria-label="label">
        <UIcon name="i-lucide-plus" class="size-4" aria-hidden="true" />
      </button>
      <input
        :id="compact ? undefined : 'add-todo'"
        ref="input"
        :value="text"
        type="text"
        enterkeyhint="enter"
        autocomplete="off"
        maxlength="500"
        data-draft
        class="h-11 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-(--ui-text-muted)"
        :placeholder="$t(parent ? 'details.addSubtask' : 'todo.add')"
        :aria-label="label"
        @input="text = ($event.target as HTMLInputElement).value"
        @keydown.esc="cancel"
      />
      <div class="flex shrink-0 items-center gap-0.5">
        <DuePicker v-show="!rule || parent" v-model="dueOn" v-model:open="pickingDue" />
        <RecurrencePicker v-if="!parent" v-model="rule" v-model:open="pickingRule" />
        <button
          v-if="!inStarred"
          type="button"
          class="picker-chip"
          :class="{ 'picker-chip-set': starred }"
          :aria-pressed="starred"
          :aria-label="$t('todo.star')"
          :title="$t('todo.star')"
          @click="starred = !starred"
        >
          <UIcon :name="STAR_ICONS[starred ? 'on' : 'off']" class="size-4" aria-hidden="true" />
        </button>
      </div>
    </div>

    <p v-if="rule || dueOn" class="list-hint sm:hidden">
      <UIcon :name="rule ? 'i-lucide-repeat' : 'i-lucide-calendar'" class="size-3.5" aria-hidden="true" />
      {{ rule ? summary : dueText }}
    </p>
    <p v-else-if="flags.repeatHint && !compact && !parent" class="list-hint">
      <UIcon name="i-lucide-repeat" class="size-3.5" aria-hidden="true" />
      <span>{{ $t('hints.repeat') }}</span>
      <button type="button" class="hover:text-default shrink-0 underline underline-offset-2" @click="dismiss('repeat')">
        {{ $t('hints.dismiss') }}
      </button>
    </p>
  </form>
</template>
