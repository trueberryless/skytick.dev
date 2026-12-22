<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { clearLocalData } from '~/utils/db'
import { HISTORY_KEY } from '~/utils/history'

const { t } = useI18n()
const toast = useToast()
const loggedIn = useIsLoggedIn()
const user = useAuthUser()
const { download } = useExport()
const importOpen = useImportDialog()
const { running: deletingAll, done: deletedCount, total: deleteTotal, deleteAll } = useDeleteAllData()
const { available: installAvailable, installed } = useInstallApp()

const account = computed(() => (user.value?.handle ? `@${user.value.handle}` : (user.value?.did ?? '')))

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
  <div class="settings-panel">
    <section class="settings-section" aria-labelledby="settings-account">
      <h2 id="settings-account" class="settings-heading">{{ $t('settings.account') }}</h2>
      <ClientOnly>
        <div v-if="loggedIn" class="settings-group">
          <SettingsRow :title="$t('settings.signedInAs', { handle: account })">
            <UButton
              color="neutral"
              variant="subtle"
              icon="i-lucide-log-out"
              :label="$t('common.signOut')"
              @click="signOut"
            />
          </SettingsRow>
        </div>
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
        <template #fallback>
          <div class="settings-group settings-group-skeleton" aria-hidden="true" />
        </template>
      </ClientOnly>
    </section>

    <ClientOnly>
      <section v-if="installAvailable && !installed" class="settings-section" aria-labelledby="settings-install">
        <h2 id="settings-install" class="settings-heading">{{ $t('install.section') }}</h2>
        <div class="settings-group">
          <SettingsRow :title="$t('install.title')" :description="$t('install.body')">
            <InstallAppButton />
          </SettingsRow>
        </div>
      </section>
    </ClientOnly>

    <section class="settings-section" aria-labelledby="settings-transfer">
      <h2 id="settings-transfer" class="settings-heading">{{ $t('settings.transfer') }}</h2>
      <div class="settings-group">
        <SettingsRow :title="$t('import.title')" :description="$t('import.description')">
          <UButton
            icon="i-lucide-import"
            color="neutral"
            variant="subtle"
            :label="$t('import.open')"
            @click="importOpen = true"
          />
        </SettingsRow>
        <SettingsRow :title="$t('settings.exportTitle')" :description="$t('settings.exportHint')">
          <UButton
            icon="i-lucide-download"
            color="neutral"
            variant="subtle"
            :label="$t('settings.export')"
            @click="download"
          />
        </SettingsRow>
      </div>
    </section>

    <section class="settings-section" aria-labelledby="settings-danger">
      <h2 id="settings-danger" class="settings-heading">{{ $t('settings.dangerZone') }}</h2>
      <ClientOnly>
        <div class="settings-group settings-group-danger" :data-working="deletingAll ? '' : undefined">
          <SettingsRow
            :title="$t('settings.deleteTitle')"
            :description="loggedIn ? $t('settings.deleteAllBody') : $t('settings.deleteLocalBody')"
          >
            <template v-if="deletingAll" #description>
              <p class="text-muted mt-1 text-sm" role="status">
                {{ $t('settings.deleting', { done: deletedCount, total: deleteTotal }) }}
              </p>
            </template>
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
          </SettingsRow>
        </div>
        <template #fallback>
          <div class="settings-group settings-group-skeleton" aria-hidden="true" />
        </template>
      </ClientOnly>
    </section>
  </div>
</template>
