<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { authReady } from '~/composables/useAirspace'

definePageMeta({ centered: true })

const { t } = useI18n()
useHead(() => ({ title: `${t('join.title')} · Skytick` }))

const route = useRoute()
const user = useAuthUser()
const loggedIn = useIsLoggedIn()
const connected = useConnected()
const sharing = useSharingAccess()
const { markVisited } = useVisited()
const { ready, joinShared } = useTodos()
const { load, profileOf } = useProfiles()
const { copy, copied } = useClipboard({ copiedDuring: 2000 })

type State = 'waiting' | 'signIn' | 'permission' | 'joining' | 'denied' | 'failed'
const state = ref<State>('waiting')

const authority = computed(() => String(route.params.authority ?? ''))
const skey = computed(() => String(route.params.skey ?? ''))
const owner = computed(() => profileOf(authority.value))
const ownerName = computed(
  () => owner.value?.displayName || (owner.value ? `@${owner.value.handle}` : t('join.someone')),
)
const myHandle = computed(() => (user.value?.handle ? `@${user.value.handle}` : (user.value?.did ?? '')))
const loginLink = computed(() => `/login?redirect=${encodeURIComponent(route.fullPath)}`)

onMounted(async () => {
  markVisited()
  void load([authority.value])
  await authReady
  watch([loggedIn, connected, sharing, ready], () => void attempt(), { immediate: true })
})

async function attempt() {
  if (state.value === 'joining' || state.value === 'denied') return
  if (!loggedIn.value) {
    state.value = 'signIn'
    return
  }
  if (!connected.value || !ready.value || sharing.value === 'unknown') {
    state.value = 'waiting'
    return
  }
  if (sharing.value === 'missing') {
    state.value = 'permission'
    return
  }
  state.value = 'joining'
  const result = await joinShared({ authority: authority.value, skey: skey.value })
  if (result === 'joined') {
    await navigateTo('/')
    return
  }
  state.value = result
}

function retry() {
  state.value = 'waiting'
  void attempt()
}
</script>

<template>
  <div class="mx-auto max-w-sm space-y-6 py-12 text-center">
    <div class="space-y-3">
      <UAvatar :src="owner?.avatar" :alt="owner?.handle ?? ''" size="3xl" icon="i-lucide-users" class="mx-auto" />
      <h1 class="text-2xl font-bold tracking-tight">{{ $t('join.title') }}</h1>
      <p class="text-muted text-sm">{{ $t('join.body', { name: ownerName }) }}</p>
    </div>

    <ClientOnly>
      <div v-if="state === 'signIn'" class="space-y-3">
        <UButton :to="loginLink" size="lg" icon="i-lucide-log-in" :label="$t('join.signIn')" />
        <p class="text-muted text-xs">{{ $t('join.signInBody') }}</p>
      </div>

      <div v-else-if="state === 'permission'" class="space-y-3">
        <UButton size="lg" icon="i-lucide-key-round" :label="$t('share.allow')" @click="requestSharingAccess()" />
        <p class="text-muted text-xs">{{ $t('share.allowBody') }}</p>
      </div>

      <div v-else-if="state === 'denied'" class="space-y-4" role="status">
        <UAlert
          color="warning"
          variant="subtle"
          icon="i-lucide-lock"
          :title="$t('join.denied')"
          :description="$t('join.deniedBody', { handle: myHandle })"
          class="text-start"
        />
        <div class="flex justify-center gap-2">
          <UButton
            :icon="copied ? 'i-lucide-check' : 'i-lucide-copy'"
            color="neutral"
            variant="subtle"
            :label="copied ? $t('share.copied') : $t('join.copyHandle')"
            @click="copy(myHandle)"
          />
          <UButton icon="i-lucide-refresh-cw" :label="$t('join.retry')" @click="retry" />
        </div>
      </div>

      <div v-else-if="state === 'failed'" class="space-y-3" role="status">
        <p class="text-sm">{{ $t('join.failed') }}</p>
        <UButton icon="i-lucide-refresh-cw" :label="$t('join.retry')" @click="retry" />
      </div>

      <p v-else class="text-muted flex items-center justify-center gap-2 text-sm" role="status">
        <UIcon name="i-lucide-loader-circle" class="size-4 animate-spin" aria-hidden="true" />
        {{ $t('join.opening') }}
      </p>
      <template #fallback>
        <div class="bg-muted mx-auto h-10 w-40 animate-pulse rounded-md" aria-hidden="true" />
      </template>
    </ClientOnly>

    <UButton to="/" color="neutral" variant="ghost" icon="i-lucide-arrow-left" :label="$t('join.back')" />
  </div>
</template>
