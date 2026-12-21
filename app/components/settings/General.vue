<script setup lang="ts">
const { ready, todos, activeLists, clearDone } = useTodos()
const hideDone = useHideDone()
const shortcutsEnabled = useShortcutsEnabled()
const shortcutHelp = useShortcutHelp()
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
</script>

<template>
  <div class="settings-panel">
    <section class="settings-section" aria-labelledby="settings-language">
      <h2 id="settings-language" class="settings-heading">{{ $t('settings.language') }}</h2>
      <div class="settings-group">
        <SettingsRow>
          <template #description>
            <p class="text-muted text-sm text-pretty">
              {{ $t('settings.languageHint') }}
              <NuxtLink to="/translations" class="text-(--accent) underline underline-offset-4 hover:opacity-80">
                {{ $t('translations.settingsLink') }}
              </NuxtLink>
            </p>
          </template>
          <LocaleSwitcher />
        </SettingsRow>
      </div>
    </section>

    <section class="settings-section" aria-labelledby="settings-tasks">
      <h2 id="settings-tasks" class="settings-heading">{{ $t('todo.listLabel') }}</h2>
      <ClientOnly>
        <div v-if="ready" class="settings-group">
          <SettingsRow v-model="hideDoneModel" :title="$t('todo.hideDone')" />
          <SettingsRow :title="$t('settings.completedTitle')" :description="$t('settings.completedHint')">
            <UButton
              icon="i-lucide-eraser"
              color="neutral"
              variant="subtle"
              :label="$t('todo.clearDone', doneCount)"
              :disabled="doneCount === 0"
              @click="clearAllDone"
            />
          </SettingsRow>
        </div>
        <div v-else class="settings-group settings-group-skeleton" style="--rows: 2" aria-hidden="true" />
        <template #fallback>
          <div class="settings-group settings-group-skeleton" style="--rows: 2" aria-hidden="true" />
        </template>
      </ClientOnly>
    </section>

    <section class="settings-section settings-keyboard" aria-labelledby="settings-keyboard">
      <h2 id="settings-keyboard" class="settings-heading">{{ $t('settings.keyboard') }}<DeviceOnly /></h2>
      <div class="settings-group">
        <SettingsRow
          v-model="shortcutsModel"
          :title="$t('shortcuts.singleKey')"
          :description="$t('shortcuts.singleKeyHint')"
        />
        <SettingsRow :title="$t('shortcuts.title')" :description="$t('shortcuts.description')">
          <UButton
            icon="i-lucide-keyboard"
            color="neutral"
            variant="subtle"
            :label="$t('settings.showShortcuts')"
            @click="shortcutHelp = true"
          />
        </SettingsRow>
      </div>
    </section>
  </div>
</template>
