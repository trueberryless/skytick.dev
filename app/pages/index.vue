<script setup lang="ts">
import { useI18n } from 'vue-i18n'

const { t } = useI18n()
useHead(() => ({ title: 'Skytick' }))
const { visited } = useVisited()

const { ready, activeListId, activeLists, setActiveList, todos } = useTodos()
const { flags, dismiss } = useAdaptive()
const tabs = ref<{ startAdd: () => void } | null>(null)
const add = ref<{ focus: () => void } | null>(null)
const list = ref<{ toggle: (rkey: string) => void } | null>(null)

function focusedTodo(): string | null {
  const el = document.activeElement?.closest<HTMLElement>('[data-todo]')
  return el?.dataset.todo ?? null
}

function move(step: 1 | -1) {
  const boxes = [...document.querySelectorAll<HTMLElement>('[data-todo] [role="checkbox"]')]
  if (!boxes.length) return
  const current = boxes.findIndex((b) => b === document.activeElement)
  const next =
    current === -1 ? (step === 1 ? 0 : boxes.length - 1) : Math.min(Math.max(current + step, 0), boxes.length - 1)
  boxes[next]?.focus()
}

function cycleList(step: 1 | -1) {
  const all = activeLists.value
  if (all.length < 2) return
  const index = all.findIndex((l) => l.rkey === activeListId.value)
  setActiveList(all[(index + step + all.length) % all.length]!.rkey)
}

useShortcuts(
  'todos',
  () => t('shortcuts.groups.todos'),
  () => [
    { keys: ['n', '/'], label: t('shortcuts.newTodo'), run: () => add.value?.focus() },
    { keys: ['j'], label: t('shortcuts.nextTodo'), run: () => move(1) },
    { keys: ['k'], label: t('shortcuts.previousTodo'), run: () => move(-1) },
    {
      keys: ['x'],
      label: t('shortcuts.toggleTodo'),
      run: () => {
        const rkey = focusedTodo()
        if (rkey) list.value?.toggle(rkey)
      },
      when: () => todos.value.length > 0,
    },
    { keys: ['l'], label: t('shortcuts.newList'), run: () => tabs.value?.startAdd() },
    { keys: [']'], label: t('shortcuts.nextList'), run: () => cycleList(1), when: () => activeLists.value.length > 1 },
    {
      keys: ['['],
      label: t('shortcuts.previousList'),
      run: () => cycleList(-1),
      when: () => activeLists.value.length > 1,
    },
  ],
)
</script>

<template>
  <WelcomeLanding v-if="!visited" />
  <div v-else class="w-full space-y-4 pt-2">
    <ListTabs ref="tabs" />
    <AddTodo ref="add" />

    <ClientOnly>
      <template v-if="ready && activeListId">
        <TodoList ref="list" :list-id="activeListId" />

        <p v-if="flags.shortcutHint" class="text-muted flex items-center justify-center gap-2 text-xs">
          <UIcon name="i-lucide-keyboard" class="size-3.5" aria-hidden="true" />
          <span>{{ $t('hints.shortcuts') }}</span>
          <button type="button" class="hover:text-default underline underline-offset-2" @click="dismiss('shortcuts')">
            {{ $t('hints.dismiss') }}
          </button>
        </p>

        <SignInPrompt />
        <RecurringSection />
        <HistoryButtons />
      </template>
      <template #fallback>
        <div class="space-y-2" aria-hidden="true">
          <div v-for="n in 3" :key="n" class="bg-muted h-9 animate-pulse rounded-lg" />
        </div>
      </template>
    </ClientOnly>
  </div>
</template>
