<script setup lang="ts">
import { useI18n } from 'vue-i18n'

const route = useRoute()
const centered = computed(() => route.meta.centered === true)
const layoutHint = useLayoutHint()
const { visited } = useVisited()
const width = computed(() => (route.path === '/' && visited.value ? layoutHint.value : 'page'))

const main = ref<HTMLElement | null>(null)

function skipToContent(event: MouseEvent) {
  event.preventDefault()
  main.value?.focus()
  main.value?.scrollIntoView({ block: 'start' })
}

const toast = useToast()
const { t } = useI18n()

onMounted(() => {
  try {
    if (sessionStorage.getItem(DATA_DELETED_KEY) !== '1') return
    sessionStorage.removeItem(DATA_DELETED_KEY)
  } catch {
    return
  }
  toast.add({
    title: t('settings.deleteAllDone'),
    description: t('settings.deleteAllDoneBody'),
    color: 'success',
    icon: 'i-lucide-circle-check',
    duration: 10000,
  })
})
</script>

<template>
  <div
    :data-width="width"
    class="bg-default isolate flex min-h-dvh flex-col pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)] text-neutral-900 dark:text-neutral-100"
  >
    <a href="#main-content" class="skip-link" @click="skipToContent">{{ $t('a11y.skipToContent') }}</a>
    <AppHeader />
    <InstallBanner />
    <TranslationBanner />

    <main
      id="main-content"
      ref="main"
      tabindex="-1"
      class="page-width flex flex-1 flex-col pt-6 pb-[calc(var(--bottom-nav-height)+1.5rem)] focus:outline-none md:pb-12"
    >
      <div :class="centered ? 'my-auto w-full' : 'w-full'">
        <slot />
      </div>
    </main>

    <AppFooter />
    <AppBottomNav />
    <ClientOnly>
      <KeyboardShortcuts />
    </ClientOnly>
  </div>
</template>
