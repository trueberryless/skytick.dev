<script setup lang="ts">
const { markVisited } = useVisited()

const features = [
  { id: 'f1', icon: 'i-lucide-sparkles' },
  { id: 'f2', icon: 'i-lucide-repeat' },
  { id: 'f3', icon: 'i-lucide-lock' },
  { id: 'f4', icon: 'i-lucide-wifi-off' },
] as const

function open() {
  markVisited()
}
</script>

<template>
  <div class="mx-auto max-w-3xl space-y-14 py-6 sm:py-10">
    <section class="space-y-6 text-center">
      <Logo :size="64" class="mx-auto" decorative />
      <h1 class="text-4xl font-bold tracking-tight sm:text-5xl">{{ $t('welcome.tagline') }}</h1>
      <p class="text-muted mx-auto max-w-xl text-lg">{{ $t('welcome.subtitle') }}</p>
      <div class="flex flex-col items-center gap-3">
        <UButton size="xl" trailing-icon="i-lucide-arrow-right" :label="$t('welcome.open')" @click="open" />
        <p class="text-muted text-sm">{{ $t('welcome.noAccount') }}</p>
      </div>
    </section>

    <section :aria-label="$t('welcome.how')" class="grid gap-4 sm:grid-cols-2">
      <article v-for="feature in features" :key="feature.id" class="border-default rounded-xl border p-5">
        <UIcon :name="feature.icon" class="text-accent mb-3 size-6" aria-hidden="true" />
        <h2 class="mb-1 font-semibold">{{ $t(`welcome.${feature.id}Title`) }}</h2>
        <p class="text-muted text-sm leading-relaxed">{{ $t(`welcome.${feature.id}Body`) }}</p>
      </article>
    </section>

    <LegalLinks class="md:hidden" />
  </div>
</template>
