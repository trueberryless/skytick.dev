<script setup lang="ts">
import type { ViewMode } from '~/utils/views'

const { columns, view } = defineProps<{ columns: number; view: ViewMode }>()
</script>

<template>
  <div aria-hidden="true">
    <div v-if="view === 'board'" class="board-frame" :style="{ '--board-columns': columns }">
      <div class="board-skeleton">
        <div v-for="n in columns" :key="n" class="board-column">
          <TaskSkeleton compact />
        </div>
        <div class="board-add" />
      </div>
    </div>
    <div v-else :class="view === 'lists' ? 'app-grid' : 'app-focus'">
      <div v-if="view === 'lists'" class="space-y-1 max-md:hidden">
        <div v-for="n in 4" :key="n" class="bg-muted h-9 animate-pulse rounded-md" />
      </div>
      <div class="min-w-0 space-y-5">
        <div v-if="view === 'lists'" class="flex gap-2 py-1 md:hidden">
          <div v-for="n in 3" :key="n" class="bg-muted h-9 w-24 animate-pulse rounded-full" />
        </div>
        <TaskSkeleton />
      </div>
    </div>
  </div>
</template>
