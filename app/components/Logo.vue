<script setup lang="ts">
withDefaults(
  defineProps<{
    size?: number | string
    decorative?: boolean
  }>(),
  { size: 28 },
)
</script>

<template>
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 320 320"
    fill="none"
    :width="size"
    :height="size"
    :role="decorative ? undefined : 'img'"
    :aria-label="decorative ? undefined : 'Skytick'"
    :aria-hidden="decorative ? 'true' : undefined"
    focusable="false"
  >
    <rect x="24" y="24" width="272" height="272" rx="76" fill="var(--accent)" />
    <path d="M96 168l46 46 86-104" stroke="#fff" stroke-width="30" stroke-linecap="round" stroke-linejoin="round" />
  </svg>
</template>
