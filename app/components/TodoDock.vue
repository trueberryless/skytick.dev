<script setup lang="ts">
const { flags } = useAdaptive()
const { canUndo, canRedo } = useHistory()

const visible = computed(() => flags.value.recurringSection || canUndo.value || canRedo.value)
</script>

<template>
  <div
    v-if="visible"
    data-dock
    class="pointer-events-none sticky bottom-(--bottom-nav-height) z-30 -mx-4 mt-4 bg-linear-to-t from-(--ui-bg) from-55% to-transparent px-4 pt-10 pb-3 md:pb-6"
  >
    <div class="flex items-center gap-2">
      <RecurringSection />
      <HistoryButtons />
    </div>
  </div>
</template>
