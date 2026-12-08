<script setup lang="ts">
defineProps<{ compact?: boolean }>()
</script>

<template>
  <div class="space-y-5" aria-hidden="true">
    <div class="bg-muted animate-pulse rounded-md" :class="compact ? 'h-9 w-32' : 'h-10 w-48'" />
    <div class="bg-muted h-11 animate-pulse rounded-lg" />
    <div class="space-y-1">
      <div v-for="n in 4" :key="n" class="bg-muted h-10 animate-pulse rounded-lg" />
    </div>
  </div>
</template>
