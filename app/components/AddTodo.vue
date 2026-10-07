<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { RuleInput } from '~/composables/useTodos'
import { describeRule } from '~/utils/recurrenceLabel'

const { t } = useI18n()
const { addTodo } = useTodos()
const { current } = useLocale()
const { flags, dismiss } = useAdaptive()

const text = ref('')
const rule = ref<RuleInput | null>(null)
const focused = ref(false)
const input = ref<HTMLInputElement | null>(null)

const expanded = computed(() => focused.value || text.value.length > 0 || rule.value !== null)
const summary = computed(() => (rule.value ? describeRule(rule.value, t, current.value) : ''))

async function submit() {
  const value = text.value
  if (!value.trim()) return
  const options = rule.value ? { rule: rule.value } : {}
  text.value = ''
  rule.value = null
  await addTodo(value, options)
  input.value?.focus()
}

function focus() {
  input.value?.focus()
  input.value?.select()
}

defineExpose({ focus })
</script>

<template>
  <form class="space-y-2" @submit.prevent="submit">
    <div
      class="bg-default flex items-center gap-3 rounded-xl px-3 py-2 shadow-xs ring-1 ring-(--ui-border) transition-shadow ring-inset focus-within:shadow-md focus-within:ring-2 focus-within:ring-(--accent)"
    >
      <UIcon name="i-lucide-plus" class="text-muted size-5 shrink-0" aria-hidden="true" />
      <input
        id="add-todo"
        ref="input"
        v-model="text"
        type="text"
        enterkeyhint="done"
        autocomplete="off"
        maxlength="500"
        class="h-8 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-(--ui-text-dimmed)"
        :placeholder="$t('todo.add')"
        :aria-label="$t('todo.add')"
        @focus="focused = true"
        @blur="focused = false"
      />
      <Transition name="fade">
        <div v-if="expanded" class="flex shrink-0 items-center gap-1" @mousedown.prevent>
          <RecurrencePicker v-model="rule" />
          <UButton
            type="submit"
            icon="i-lucide-corner-down-left"
            size="sm"
            :disabled="!text.trim()"
            :aria-label="$t('todo.addSubmit')"
          />
        </div>
      </Transition>
    </div>

    <p v-if="rule" class="text-muted flex items-center gap-1.5 px-1 text-xs">
      <UIcon name="i-lucide-repeat" class="size-3.5" aria-hidden="true" />
      {{ summary }}
    </p>
    <p v-else-if="flags.repeatHint" class="text-muted flex items-center gap-2 px-1 text-xs">
      <UIcon name="i-lucide-repeat" class="size-3.5" aria-hidden="true" />
      <span>{{ $t('hints.repeat') }}</span>
      <button type="button" class="hover:text-default underline underline-offset-2" @click="dismiss('repeat')">
        {{ $t('hints.dismiss') }}
      </button>
    </p>
  </form>
</template>
