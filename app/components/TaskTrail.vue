<script setup lang="ts">
import type { TodoRow } from '~/composables/useTodos'
import { transitionName } from '~/utils/motion'
import { ancestorsOf, foldTrail, resolveParents } from '~/utils/tree'

const ROOMY_PX = 448

const props = defineProps<{ listId: string }>()

const { todos, activeLists } = useTodos()
const { focused, focusTask, hrefFor } = useFocusedTask()
const details = useTaskDetails()
const nav = useTemplateRef<HTMLElement>('nav')
const { width } = useElementSize(nav)

const byKey = computed(() => new Map(todos.value.map((row) => [row.rkey, row])))
const current = computed(() => {
  const row = focused.value ? byKey.value.get(focused.value) : undefined
  return row?.value.list === props.listId ? row : null
})
const path = computed(() => {
  if (!current.value) return []
  const parents = resolveParents(
    todos.value.map((row) => ({ list: row.value.list, parent: row.value.parent, rkey: row.rkey })),
  )
  return ancestorsOf(parents, current.value.rkey)
    .map((rkey) => byKey.value.get(rkey))
    .filter((row): row is TodoRow => Boolean(row))
})
const crumbs = computed(() => foldTrail(path.value, 1, width.value >= ROOMY_PX ? 1 : 0))
const folded = computed(() =>
  path.value
    .filter((row) => !crumbs.value.includes(row))
    .map((row) => ({ label: row.value.text, onSelect: () => void go(row.rkey) })),
)
const upName = computed(
  () => path.value.at(-1)?.value.text ?? activeLists.value.find((l) => l.rkey === props.listId)?.value.name ?? '',
)

async function go(rkey: string | null) {
  const from = current.value?.rkey
  await focusTask(rkey, false)
  const row = from ? document.querySelector<HTMLElement>(`[data-todo="${from}"] .task-title`) : null
  ;(row ?? document.querySelector<HTMLElement>('[data-trail-current]'))?.focus()
}

function follow(event: MouseEvent, rkey: string) {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return
  event.preventDefault()
  void go(rkey)
}
</script>

<template>
  <nav v-if="current" ref="nav" class="task-trail" :aria-label="$t('todo.trail')">
    <button
      type="button"
      class="task-trail-up"
      :aria-label="$t('todo.trailUp', { parent: upName })"
      :title="$t('todo.trailUp', { parent: upName })"
      @click="go(path.at(-1)?.rkey ?? null)"
    >
      <UIcon name="i-lucide-arrow-left" class="task-trail-flip size-4" aria-hidden="true" />
    </button>
    <ol class="task-trail-path">
      <li
        v-for="(crumb, index) in crumbs"
        :key="crumb?.rkey ?? `folded-${index}`"
        :class="crumb ? 'task-trail-step' : 'task-trail-fixed'"
      >
        <UDropdownMenu v-if="!crumb" :items="folded" :content="{ align: 'start' }">
          <button type="button" class="task-trail-crumb task-trail-more" :aria-label="$t('todo.trailMore')">
            <UIcon name="i-lucide-ellipsis" class="size-4" aria-hidden="true" />
          </button>
        </UDropdownMenu>
        <a
          v-else
          :href="hrefFor(crumb.rkey)"
          class="task-trail-crumb"
          :style="{ '--vt-text': transitionName('text', crumb.rkey) }"
          data-trail-text
          @click="follow($event, crumb.rkey)"
        >
          <span class="task-trail-text">{{ crumb.value.text }}</span>
        </a>
        <UIcon name="i-lucide-chevron-right" class="task-trail-sep task-trail-flip" aria-hidden="true" />
      </li>
      <li class="task-trail-here">
        <button
          type="button"
          class="task-trail-crumb task-trail-current"
          :class="{ 'task-trail-done': current.value.done }"
          :style="{ '--vt-text': transitionName('text', current.rkey) }"
          aria-current="page"
          :aria-label="$t('details.openFor', { text: current.value.text })"
          data-trail-text
          data-trail-current
          @click="details = current.rkey"
        >
          <span class="task-trail-text">{{ current.value.text }}</span>
        </button>
      </li>
    </ol>
  </nav>
</template>
