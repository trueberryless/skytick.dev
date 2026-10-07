<script setup lang="ts">
const { canUndo, canRedo, undo, redo } = useHistory()
</script>

<template>
  <div
    v-if="canUndo || canRedo"
    class="pointer-events-none fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-30 m-0 md:bottom-24"
  >
    <div class="mx-auto flex max-w-5xl justify-end px-4">
      <div
        class="border-accented bg-default pointer-events-auto inline-flex items-center gap-0.5 rounded-full border p-1 shadow-md"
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
    </div>
  </div>
</template>
