<script setup lang="ts">
const { flags, dismiss } = useAdaptive()
</script>

<template>
  <aside
    v-if="flags.signInPrompt"
    class="sign-in-prompt border-default bg-muted flex items-start gap-3 rounded-xl border py-4 pe-4"
    :aria-label="$t('signInPrompt.title')"
  >
    <UIcon name="i-lucide-cloud" class="mt-0.5 size-5 shrink-0" aria-hidden="true" />
    <div class="min-w-0 flex-1">
      <p class="text-sm font-medium">{{ $t('signInPrompt.title') }}</p>
      <p class="text-muted mt-0.5 text-sm">{{ $t('signInPrompt.body') }}</p>
      <div class="mt-3 flex gap-2">
        <UButton to="/login" size="sm" :label="$t('common.signIn')" />
        <UButton color="neutral" variant="ghost" size="sm" :label="$t('hints.dismiss')" @click="dismiss('signin')" />
      </div>
    </div>
  </aside>
</template>
