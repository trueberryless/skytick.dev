<script setup lang="ts">
const route = useRoute()
const isLoggedIn = useIsLoggedIn()
</script>

<template>
  <header class="border-default sticky top-0 z-40 border-b bg-(--ui-bg)/80 pt-[env(safe-area-inset-top)] backdrop-blur">
    <div class="mx-auto flex h-14 max-w-5xl items-center gap-2 px-4">
      <NuxtLink to="/" class="flex items-center gap-2 rounded-md font-semibold tracking-tight">
        <Logo :size="26" decorative />
        <span>Skytick</span>
      </NuxtLink>

      <div class="flex-1" />

      <ConnectionStatus />

      <nav class="flex items-center gap-1" :aria-label="$t('a11y.mainNav')">
        <UButton
          v-if="!isLoggedIn"
          to="/login"
          :label="$t('common.signIn')"
          icon="i-lucide-log-in"
          size="sm"
          color="neutral"
          :variant="route.path === '/login' ? 'soft' : 'ghost'"
          :aria-current="route.path === '/login' ? 'page' : undefined"
        />
        <UButton
          to="/settings"
          icon="i-lucide-settings"
          class="hidden md:inline-flex"
          size="sm"
          color="neutral"
          :variant="route.path.startsWith('/settings') ? 'soft' : 'ghost'"
          :aria-label="$t('nav.settings')"
          :aria-current="route.path.startsWith('/settings') ? 'page' : undefined"
        />
      </nav>

      <ThemeToggle />
    </div>
  </header>
</template>
