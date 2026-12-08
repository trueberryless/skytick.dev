<script setup lang="ts">
const props = defineProps<{ count: number; lifted?: boolean; listId: string; name: string }>()
const emit = defineEmits<{ grab: [event: PointerEvent]; nudge: [delta: number] }>()

const drop = useBoardDrop()
const isDropTarget = computed(() => drop.value?.listId === props.listId)
const bumped = ref(false)
let bumpTimer: ReturnType<typeof setTimeout> | undefined

watch(
  () => props.count,
  (count, previous) => {
    if (count <= previous) return
    bumped.value = false
    clearTimeout(bumpTimer)
    requestAnimationFrame(() => (bumped.value = true))
    bumpTimer = setTimeout(() => (bumped.value = false), 500)
  },
)

const header = useTemplateRef<{ startRename: () => void }>('header')
const composer = useTemplateRef<{ focus: () => void }>('composer')
const list = useTemplateRef<{ toggle: (rkey: string) => void }>('list')

onBeforeUnmount(() => clearTimeout(bumpTimer))

defineExpose({
  focusComposer: () => composer.value?.focus(),
  startRename: () => header.value?.startRename(),
  toggle: (rkey: string) => list.value?.toggle(rkey),
})
</script>

<template>
  <section
    class="board-column"
    :class="{ 'board-column-drop': isDropTarget, 'board-column-lifted': lifted }"
    :data-board-column="listId"
    :aria-label="name"
  >
    <ListHeader ref="header" compact :list-id="listId">
      <template #handle>
        <button
          type="button"
          class="board-handle"
          data-column-handle
          :aria-label="$t('lists.reorder', { name })"
          @pointerdown="emit('grab', $event)"
          @keydown.left.prevent="emit('nudge', -1)"
          @keydown.right.prevent="emit('nudge', 1)"
        >
          <UIcon name="i-lucide-grip-vertical" class="size-4" aria-hidden="true" />
        </button>
      </template>
      <template #meta>
        <span
          v-if="count"
          class="board-count text-muted px-1.5 text-xs tabular-nums"
          :class="{ 'board-count-bump': bumped }"
        >
          <span class="sr-only">{{ $t('lists.openCount') }}</span>
          {{ count }}
        </span>
      </template>
    </ListHeader>
    <TaskTrail :list-id="listId" />
    <TaskComposer ref="composer" :list-id="listId" compact />
    <TaskList ref="list" board :list-id="listId" />
  </section>
</template>
