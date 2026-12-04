<template>
  <div class="space-y-5" aria-hidden="true">
    <div class="bg-muted h-10 w-48 animate-pulse rounded-md" />
    <div class="bg-muted h-11 animate-pulse rounded-lg" />
    <div class="space-y-1">
      <div v-for="n in 4" :key="n" class="bg-muted h-10 animate-pulse rounded-lg" />
    </div>
  </div>
</template>
