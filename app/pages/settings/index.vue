<script setup lang="ts">
import { useI18n } from 'vue-i18n'

const TABS = [
  { icon: 'i-lucide-sliders-horizontal', id: 'general', label: 'settings.general' },
  { icon: 'i-lucide-palette', id: 'appearance', label: 'settings.appearance' },
  { icon: 'i-lucide-database', id: 'data', label: 'settings.data' },
] as const

type TabId = (typeof TABS)[number]['id']

const { t } = useI18n()
useHead(() => ({ title: `${t('settings.title')} · Skytick` }))

const route = useRoute()
const router = useRouter()
const { dir } = useLocale()
const loggedIn = useIsLoggedIn()
const { supported: spacesSupported } = useSpacesSupport()
const syncsSettings = computed(() => loggedIn.value && spacesSupported.value !== false)

const tabs = useTemplateRef<HTMLButtonElement[]>('tabs')
const switched = ref(false)
const active = computed<TabId>(() => TABS.find((tab) => tab.id === route.query.tab)?.id ?? 'general')

function select(id: TabId) {
  if (id === active.value) return
  switched.value = true
  void router.replace({ query: { ...route.query, tab: id === 'general' ? undefined : id } })
}

function moveFocus(event: KeyboardEvent) {
  const index = TABS.findIndex((tab) => tab.id === active.value)
  const forward = dir.value === 'rtl' ? -1 : 1
  const targets: Record<string, number> = {
    ArrowDown: index + 1,
    ArrowLeft: index - forward,
    ArrowRight: index + forward,
    ArrowUp: index - 1,
    End: TABS.length - 1,
    Home: 0,
  }
  const target = targets[event.key]
  if (target === undefined) return
  event.preventDefault()
  const next = (target + TABS.length) % TABS.length
  select(TABS[next]!.id)
  tabs.value?.[next]?.focus()
}
</script>

<template>
  <div class="w-full space-y-10">
    <div class="space-y-1">
      <div class="brand-line">
        <span class="brand-slot">
          <UButton
            to="/"
            icon="i-lucide-arrow-left"
            color="neutral"
            variant="ghost"
            size="sm"
            class="-mx-px"
            :aria-label="$t('common.back')"
          />
        </span>
        <h1 class="text-2xl font-bold tracking-tight">{{ $t('settings.title') }}</h1>
      </div>
      <ClientOnly>
        <p class="brand-line text-muted text-sm">
          <span class="brand-slot">
            <UIcon
              :name="syncsSettings ? 'i-lucide-cloud-check' : 'i-lucide-hard-drive'"
              class="size-4"
              aria-hidden="true"
            />
          </span>
          {{ syncsSettings ? $t('settings.syncedNote') : $t('settings.localNote') }}
        </p>
        <template #fallback>
          <p class="h-5" aria-hidden="true" />
        </template>
      </ClientOnly>
    </div>

    <div class="settings-layout">
      <div class="settings-tabs" role="tablist" :aria-label="$t('settings.sections')" @keydown="moveFocus">
        <button
          v-for="tab in TABS"
          :id="`settings-tab-${tab.id}`"
          ref="tabs"
          :key="tab.id"
          type="button"
          role="tab"
          class="settings-tab"
          :aria-selected="active === tab.id"
          :aria-controls="`settings-panel-${tab.id}`"
          :tabindex="active === tab.id ? 0 : -1"
          @click="select(tab.id)"
        >
          <UIcon :name="tab.icon" class="settings-tab-icon" aria-hidden="true" />
          <span class="truncate">{{ $t(tab.label) }}</span>
        </button>
        <span class="settings-tab-indicator" aria-hidden="true" />
      </div>

      <div
        :id="`settings-panel-${active}`"
        :key="active"
        role="tabpanel"
        class="settings-tabpanel"
        :class="{ 'settings-tabpanel-switched': switched }"
        :aria-labelledby="`settings-tab-${active}`"
      >
        <SettingsGeneral v-if="active === 'general'" />
        <SettingsAppearance v-else-if="active === 'appearance'" />
        <SettingsData v-else />
      </div>
    </div>

    <ClientOnly>
      <ImportDialog />
    </ClientOnly>

    <div class="space-y-4 md:hidden">
      <WebringLinks />
      <LegalLinks />
    </div>
  </div>
</template>
