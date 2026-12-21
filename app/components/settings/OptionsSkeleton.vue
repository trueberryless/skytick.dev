<script setup lang="ts">
const { lines = 2 } = defineProps<{ lines?: number }>()
</script>

<template>
  <div class="view-options" aria-hidden="true">
    <div v-for="n in 3" :key="n" class="view-option">
      <div class="bg-muted aspect-[16/10] animate-pulse rounded-md max-md:aspect-[4/5]" />
      <div class="view-option-text">
        <div class="bg-muted my-0.5 h-4 w-14 animate-pulse rounded" />
        <div v-if="lines > 1" class="bg-muted my-0.5 h-3 w-4/5 animate-pulse rounded" />
      </div>
    </div>
  </div>
</template>
