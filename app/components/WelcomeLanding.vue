<script setup lang="ts">
const { markVisited } = useVisited()

const features = [
  { id: 'f1', icon: 'i-lucide-list-checks' },
  { id: 'f2', icon: 'i-lucide-users' },
  { id: 'f3', icon: 'i-lucide-lock' },
  { id: 'f4', icon: 'i-lucide-wifi-off' },
] as const
</script>

<template>
  <div class="mx-auto max-w-3xl space-y-16 py-6 sm:py-12">
    <section class="space-y-6 text-center">
      <Logo :size="64" class="mx-auto" decorative />
      <h1 class="text-4xl font-bold tracking-tight text-balance sm:text-5xl">{{ $t('welcome.tagline') }}</h1>
      <p class="text-muted mx-auto max-w-xl text-lg text-balance">{{ $t('welcome.subtitle') }}</p>
      <div class="flex flex-col items-center gap-3">
        <UButton size="xl" trailing-icon="i-lucide-arrow-right" :label="$t('welcome.open')" @click="markVisited" />
        <p class="text-muted text-sm">{{ $t('welcome.noAccount') }}</p>
      </div>
    </section>

    <section :aria-label="$t('welcome.how')">
      <ul class="divide-default border-default grid divide-y border-y sm:grid-cols-2 sm:divide-y-0" role="list">
        <li
          v-for="(feature, index) in features"
          :key="feature.id"
          class="flex gap-4 py-6 sm:px-6"
          :class="{
            'sm:border-default sm:border-e': index % 2 === 0,
            'sm:border-default sm:border-t': index > 1,
          }"
        >
          <UIcon :name="feature.icon" class="text-accent mt-0.5 size-5 shrink-0" aria-hidden="true" />
          <div class="space-y-1">
            <h2 class="font-semibold">{{ $t(`welcome.${feature.id}Title`) }}</h2>
            <p class="text-muted text-sm leading-relaxed">{{ $t(`welcome.${feature.id}Body`) }}</p>
          </div>
        </li>
      </ul>
    </section>

    <div class="space-y-4 md:hidden">
      <WebringLinks />
      <LegalLinks />
    </div>
  </div>
</template>
