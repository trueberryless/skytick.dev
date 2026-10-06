<script setup lang="ts">
import { useI18n } from 'vue-i18n'

const props = defineProps<{ listId: string }>()

const { t } = useI18n()
const { todos, toggleTodo, clearDone } = useTodos()

const SETTLE_MS = 650
const lingering = ref(new Map<string, boolean>())
const timers = new Map<string, ReturnType<typeof setTimeout>>()
const announcement = ref('')
const hideDone = useLocalStorage('skytick-hide-done', false)

const rows = computed(() => {
  const own = todos.value.filter((x) => x.value.list === props.listId)
  const effective = (rkey: string, done: boolean) => lingering.value.get(rkey) ?? done
  return own
    .map((row) => ({ row, done: effective(row.rkey, row.value.done) }))
    .filter(({ done }) => !(hideDone.value && done))
    .sort(
      (a, b) =>
        Number(a.done) - Number(b.done) ||
        (a.row.value.order ?? 0) - (b.row.value.order ?? 0) ||
        a.row.value.createdAt.localeCompare(b.row.value.createdAt),
    )
})

const doneCount = computed(() => todos.value.filter((x) => x.value.list === props.listId && x.value.done).length)
const openCount = computed(() => todos.value.filter((x) => x.value.list === props.listId && !x.value.done).length)

function toggle(rkey: string) {
  const row = todos.value.find((x) => x.rkey === rkey)
  if (!row) return
  const wasDone = row.value.done
  lingering.value = new Map(lingering.value).set(rkey, wasDone)
  clearTimeout(timers.get(rkey))
  timers.set(
    rkey,
    setTimeout(() => {
      const next = new Map(lingering.value)
      next.delete(rkey)
      lingering.value = next
      timers.delete(rkey)
    }, SETTLE_MS),
  )
  announcement.value = t(wasDone ? 'todo.announceReopened' : 'todo.announceDone', { text: row.value.text })
  void toggleTodo(rkey)
}

onBeforeUnmount(() => timers.forEach((timer) => clearTimeout(timer)))

defineExpose({ toggle })
</script>

<template>
  <section :aria-label="$t('todo.listLabel')">
    <TransitionGroup v-if="rows.length" tag="ul" name="todo-list" class="relative space-y-0.5" role="list">
      <li v-for="{ row, done } in rows" :key="row.rkey">
        <TodoItem :row="row" :checked="done" @toggle="toggle(row.rkey)" />
      </li>
    </TransitionGroup>

    <Transition name="fade" mode="out-in">
      <p v-if="!rows.length && doneCount === 0" key="empty" class="text-muted py-10 text-center text-sm">
        {{ $t('todo.empty') }}
      </p>
      <p v-else-if="openCount === 0" key="all-done" class="text-muted pt-6 text-center text-sm">
        {{ $t('todo.allDone') }}
      </p>
    </Transition>

    <div v-if="doneCount > 0" class="mt-4 flex flex-wrap items-center justify-end gap-1">
      <UButton
        color="neutral"
        variant="ghost"
        size="xs"
        :icon="hideDone ? 'i-lucide-eye' : 'i-lucide-eye-off'"
        :aria-pressed="hideDone"
        :label="hideDone ? $t('todo.showDone', doneCount) : $t('todo.hideDone')"
        @click="hideDone = !hideDone"
      />
      <UButton
        color="neutral"
        variant="ghost"
        size="xs"
        icon="i-lucide-eraser"
        :label="$t('todo.clearDone', doneCount)"
        @click="clearDone(listId)"
      />
    </div>

    <p class="sr-only" role="status" aria-live="polite">{{ announcement }}</p>
  </section>
</template>
