<script setup lang="ts">
const { canUndo, canRedo, undo, redo } = useHistory()
</script>

<template>
  <div
    v-if="canUndo || canRedo"
    class="border-accented bg-default pointer-events-auto ms-auto inline-flex h-10 shrink-0 items-center gap-0.5 rounded-full border p-1 shadow-md"
    role="group"
    :aria-label="$t('history.label')"
  >
    <UButton
      icon="i-lucide-undo-2"
      color="neutral"
      variant="ghost"
      size="sm"
      class="rounded-full"
      :disabled="!canUndo"
      :aria-label="$t('history.undo')"
      :title="$t('history.undo')"
      @click="undo"
    />
    <UButton
      icon="i-lucide-redo-2"
      color="neutral"
      variant="ghost"
      size="sm"
      class="rounded-full"
      :disabled="!canRedo"
      :aria-label="$t('history.redo')"
      :title="$t('history.redo')"
      @click="redo"
    />
  </div>
</template>
