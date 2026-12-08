<script setup lang="ts">
import type { LayoutHint } from '~/composables/useViewMode'

const { hint } = defineProps<{ hint: LayoutHint }>()

const compact = computed(() => hint.compact ?? 'lists')
const wide = computed(() => hint.wide ?? 'lists')
</script>

<template>
  <div aria-hidden="true">
    <div class="md:hidden">
      <div v-if="compact === 'board'" class="board-skeleton">
        <div v-for="n in 2" :key="n" class="board-column">
          <TaskSkeleton compact />
        </div>
      </div>
      <div v-else class="space-y-5">
        <div v-if="compact === 'lists'" class="flex gap-2 py-1">
          <div v-for="n in 3" :key="n" class="bg-muted h-9 w-24 animate-pulse rounded-full" />
        </div>
        <TaskSkeleton />
      </div>
    </div>
    <div class="max-md:hidden">
      <div v-if="wide === 'board'" class="board-skeleton">
        <div v-for="n in 3" :key="n" class="board-column">
          <TaskSkeleton compact />
        </div>
      </div>
      <div v-else :class="wide === 'lists' ? 'app-grid' : 'app-focus'">
        <div v-if="wide === 'lists'" class="space-y-1">
          <div v-for="n in 4" :key="n" class="bg-muted h-9 animate-pulse rounded-md" />
        </div>
        <TaskSkeleton />
      </div>
    </div>
  </div>
</template>
