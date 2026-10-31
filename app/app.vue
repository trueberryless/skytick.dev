<script setup lang="ts">
const { restoreAccent } = useAccent()
onMounted(restoreAccent)

const { current, dir } = useLocale()

useHead({
  htmlAttrs: {
    lang: current,
    dir,
  },
})
</script>

<template>
  <UApp :toaster="{ ui: { viewport: 'max-md:bottom-[calc(var(--bottom-nav-height)+4.5rem)]' } }">
    <NuxtPwaManifest />
    <NuxtRouteAnnouncer />
    <NuxtLayout>
      <NuxtPage />
    </NuxtLayout>
  </UApp>
</template>
