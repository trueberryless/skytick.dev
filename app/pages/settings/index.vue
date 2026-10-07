<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { StorageTarget } from '~/utils/db'
import { clearLocalData } from '~/utils/db'
import { HISTORY_KEY } from '~/utils/history'

const { t } = useI18n()
useHead(() => ({ title: `${t('settings.title')} · Skytick` }))

const colorMode = useColorMode()
const { accent } = useAccent()
const loggedIn = useIsLoggedIn()
const toast = useToast()
const shortcutsEnabled = useShortcutsEnabled()
const shortcutHelp = useShortcutHelp()
const { supported, ensure } = useSpacesSupport()
const { target, setTarget, enqueueEverything, flush } = useSync()
const { download } = useExport()
const { running: deletingAll, done: deletedCount, total: deleteTotal, deleteAll } = useDeleteAllData()
const { available: installAvailable, installed } = useInstallApp()
const { ready, todos, activeLists, clearDone } = useTodos()
const hideDone = useHideDone()
const { setPref } = useHistory()

const hideDoneModel = computed({
  get: () => hideDone.value,
  set: (value: boolean) => void setPref('hideDone', value),
})
const shortcutsModel = computed({
  get: () => shortcutsEnabled.value,
  set: (value: boolean) => void setPref('singleKey', value),
})

const doneCount = computed(() => todos.value.filter((x) => x.value.done).length)

async function clearAllDone() {
  for (const list of activeLists.value) await clearDone(list.rkey)
}

onMounted(() => {
  if (loggedIn.value) void ensure()
})

const theme = computed({
  get: () => colorMode.preference,
  set: (value: string) => {
    void setPref('theme', value)
  },
})
const themeItems = computed(() => [
  { label: t('theme.system'), value: 'system', icon: 'i-lucide-monitor' },
  { label: t('theme.light'), value: 'light', icon: 'i-lucide-sun' },
  { label: t('theme.dark'), value: 'dark', icon: 'i-lucide-moon' },
])

const localAccent = ref(accent.value)
watch(accent, (v) => (localAccent.value = v))
watch(localAccent, (value) => void setPref('accent', value))

const storageItems = computed(() => [
  { value: 'vault', label: t('storage.private'), description: t('storage.privateBody') },
  { value: 'public', label: t('storage.public'), description: t('storage.publicBody') },
])
const storage = computed({
  get: () => target.value ?? 'vault',
  set: (value: StorageTarget) => void moveTo(value),
})

async function moveTo(next: StorageTarget) {
  const from = target.value
  if (!from || from === next) return
  try {
    await setTarget(next)
    await enqueueEverything(next, from)
    await flush()
    toast.add({ title: t('settings.storageMoved'), color: 'success', icon: 'i-lucide-circle-check' })
  } catch (err) {
    toast.add({ title: t('settings.saveError'), description: String(err), color: 'error' })
  }
}

async function deleteAllData() {
  try {
    await deleteAll()
  } catch (err) {
    toast.add({ title: t('settings.deleteAllError'), description: String(err), color: 'error' })
  }
}

async function deleteLocal() {
  await clearLocalData()
  try {
    localStorage.removeItem(HISTORY_KEY)
  } catch {}
  window.location.href = '/'
}
</script>

<template>
  <div class="w-full space-y-10">
    <div class="flex items-center gap-2">
      <UButton
        to="/"
        icon="i-lucide-arrow-left"
        color="neutral"
        variant="ghost"
        size="sm"
        :aria-label="$t('common.back')"
      />
      <h1 class="text-2xl font-bold tracking-tight">{{ $t('settings.title') }}</h1>
    </div>

    <section class="space-y-4">
      <h2 class="text-lg font-semibold">{{ $t('settings.appearance') }}</h2>
      <div class="space-y-2">
        <p id="settings-theme" class="text-sm font-medium">{{ $t('settings.theme') }}</p>
        <div class="flex flex-wrap gap-2" role="group" aria-labelledby="settings-theme">
          <UButton
            v-for="item in themeItems"
            :key="item.value"
            :aria-pressed="theme === item.value"
            :icon="item.icon"
            :label="item.label"
            :color="theme === item.value ? 'primary' : 'neutral'"
            :variant="theme === item.value ? 'solid' : 'subtle'"
            @click="theme = item.value"
          />
        </div>
      </div>
      <div class="space-y-2">
        <p class="text-sm font-medium">{{ $t('settings.language') }}</p>
        <LocaleSwitcher />
        <p class="text-muted text-xs">
          {{ $t('settings.languageHint') }}
          <NuxtLink to="/translations" class="text-(--accent) underline underline-offset-4 hover:opacity-80">
            {{ $t('translations.settingsLink') }}
          </NuxtLink>
        </p>
      </div>
      <div class="space-y-2">
        <p id="settings-accent" class="text-sm font-medium">{{ $t('settings.accentColor') }}</p>
        <AccentPicker v-model="localAccent" role="group" aria-labelledby="settings-accent" />
      </div>
    </section>

    <ClientOnly>
      <section v-if="ready" class="space-y-4">
        <h2 class="text-lg font-semibold">{{ $t('todo.listLabel') }}</h2>
        <div class="border-default divide-default divide-y rounded-lg border">
          <SettingsRow v-model="hideDoneModel" flush :title="$t('todo.hideDone')" />
          <div class="p-4">
            <UButton
              icon="i-lucide-eraser"
              color="neutral"
              variant="subtle"
              :label="$t('todo.clearDone', doneCount)"
              :disabled="doneCount === 0"
              @click="clearAllDone"
            />
          </div>
        </div>
        <ListManager />
      </section>
    </ClientOnly>

    <section class="space-y-4">
      <h2 class="text-lg font-semibold">{{ $t('settings.storage') }}</h2>
      <ClientOnly>
        <template v-if="loggedIn">
          <URadioGroup
            v-if="supported && target"
            v-model="storage"
            :items="storageItems"
            variant="card"
            :legend="$t('storage.choose')"
          />
          <UAlert
            v-else-if="target"
            color="warning"
            variant="subtle"
            icon="i-lucide-globe"
            :title="$t('storage.publicWarningTitle')"
            :description="$t('storage.unsupportedSettings')"
          />
        </template>
        <UAlert
          v-else
          color="neutral"
          variant="subtle"
          icon="i-lucide-hard-drive"
          :title="$t('settings.guestTitle')"
          :description="$t('settings.guestBody')"
        >
          <template #actions>
            <UButton to="/login" size="sm" :label="$t('common.signIn')" />
          </template>
        </UAlert>
      </ClientOnly>
    </section>

    <section class="space-y-4">
      <h2 class="text-lg font-semibold">{{ $t('settings.keyboard') }}</h2>
      <SettingsRow
        v-model="shortcutsModel"
        :title="$t('shortcuts.singleKey')"
        :description="$t('shortcuts.singleKeyHint')"
      />
      <UButton
        icon="i-lucide-keyboard"
        color="neutral"
        variant="subtle"
        :label="$t('shortcuts.open')"
        @click="shortcutHelp = true"
      />
    </section>

    <ClientOnly>
      <section v-if="installAvailable && !installed" class="space-y-4">
        <h2 class="text-lg font-semibold">{{ $t('install.title') }}</h2>
        <p class="text-muted text-sm">{{ $t('install.body') }}</p>
        <InstallAppButton />
      </section>
    </ClientOnly>

    <section class="space-y-4">
      <h2 class="text-lg font-semibold">{{ $t('settings.data') }}</h2>
      <UButton
        icon="i-lucide-download"
        color="neutral"
        variant="subtle"
        :label="$t('settings.export')"
        @click="download"
      />
      <ClientOnly>
        <div class="border-default space-y-3 rounded-lg border p-4">
          <p class="font-medium">{{ $t('settings.deleteTitle') }}</p>
          <p class="text-muted text-sm">
            {{ loggedIn ? $t('settings.deleteAllBody') : $t('settings.deleteLocalBody') }}
          </p>
          <p v-if="deletingAll" class="text-muted text-sm" role="status">
            {{ $t('settings.deleting', { done: deletedCount, total: deleteTotal }) }}
          </p>
          <ConfirmPopover
            v-if="loggedIn"
            :title="$t('settings.deleteAllConfirm')"
            :description="$t('settings.deleteAllConfirmBody')"
            :confirm-label="$t('settings.deleteAll')"
            :disabled="deletingAll"
            @confirm="deleteAllData"
          >
            <UButton
              color="error"
              variant="subtle"
              icon="i-lucide-trash-2"
              :label="$t('settings.deleteAll')"
              :loading="deletingAll"
            />
          </ConfirmPopover>
          <ConfirmPopover
            v-else
            :title="$t('settings.deleteLocalConfirm')"
            :confirm-label="$t('settings.deleteLocal')"
            @confirm="deleteLocal"
          >
            <UButton color="error" variant="subtle" icon="i-lucide-trash-2" :label="$t('settings.deleteLocal')" />
          </ConfirmPopover>
        </div>
      </ClientOnly>
      <UButton
        v-if="loggedIn"
        color="neutral"
        variant="ghost"
        icon="i-lucide-log-out"
        :label="$t('common.signOut')"
        @click="signOut"
      />
    </section>

    <LegalLinks class="md:hidden" />
  </div>
</template>
