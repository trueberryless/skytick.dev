<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { StorageTarget } from '~/utils/db'

const { t } = useI18n()
const loggedIn = useIsLoggedIn()
const connected = useConnected()
const { target, loadTarget, setTarget, enqueueEverything, flush, pull } = useSync()
const { supported, ensure } = useSpacesSupport()
const { refresh } = useTodos()

const loaded = ref(false)
const choice = ref<StorageTarget>('vault')
const busy = ref(false)

const needed = computed(
  () => loggedIn.value && connected.value && loaded.value && target.value === null && supported.value !== null,
)
const open = computed({ get: () => needed.value, set: () => {} })

watchEffect(async () => {
  if (!loggedIn.value || !connected.value || loaded.value) return
  await loadTarget()
  await ensure()
  loaded.value = true
})

async function confirm() {
  busy.value = true
  const chosen: StorageTarget = supported.value ? choice.value : 'public'
  try {
    await setTarget(chosen)
    await pull()
    await refresh()
    await enqueueEverything(chosen)
    await flush()
  } finally {
    busy.value = false
  }
}

const options = computed(() => [
  { value: 'vault', label: t('storage.private'), description: t('storage.privateBody') },
  { value: 'public', label: t('storage.public'), description: t('storage.publicBody') },
])
</script>

<template>
  <UModal
    v-model:open="open"
    :dismissible="false"
    :title="$t('storage.title')"
    :description="supported ? $t('storage.supportedBody') : $t('storage.unsupportedBody')"
  >
    <template #body>
      <div class="space-y-4">
        <URadioGroup v-if="supported" v-model="choice" :items="options" variant="card" :legend="$t('storage.choose')" />
        <UAlert
          v-else
          color="warning"
          variant="subtle"
          icon="i-lucide-globe"
          :title="$t('storage.publicWarningTitle')"
          :description="$t('storage.publicWarning')"
        />
        <p class="text-muted text-xs">{{ $t('storage.footnote') }}</p>
      </div>
    </template>
    <template #footer>
      <div class="flex w-full justify-end">
        <UButton
          :label="supported ? $t('common.continue') : $t('storage.understood')"
          :loading="busy"
          @click="confirm"
        />
      </div>
    </template>
  </UModal>
</template>
