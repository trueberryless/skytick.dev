<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { Visibility } from '~/utils/home'
import { sharedRefOf, visibilityOf } from '~/utils/home'
import type { Profile } from '~/utils/profiles'
import { isDid, normalizeHandle, resolveHandle, searchProfiles } from '~/utils/profiles'
import type { SharedMember } from '~/utils/shared-backend'
import { sharedBackend } from '~/utils/shared-backend'

const { t } = useI18n()
const toast = useToast()
const listId = useShareDialog()
const user = useAuthUser()
const loggedIn = useIsLoggedIn()
const sharing = useSharingAccess()
const resume = useShareResume()
const online = useOnline()
const { supported: vaultSupported } = useSpacesSupport()
const { activeLists, setVisibility, ready } = useTodos()
const { load, profileOf, remember } = useProfiles()
const { copy, copied } = useClipboard({ copiedDuring: 2000 })

const busy = ref(false)
const query = ref('')
const suggestions = ref<Profile[]>([])
const members = ref<SharedMember[]>([])
const membersLoading = ref(false)
const inviteError = ref('')

const list = computed(() => activeLists.value.find((l) => l.rkey === listId.value) ?? null)
const open = computed({
  get: () => Boolean(list.value),
  set: (value: boolean) => {
    if (!value) listId.value = null
  },
})
const visibility = computed(() => visibilityOf(list.value?.home))
const spaceRef = computed(() => sharedRefOf(list.value?.home))
const owner = computed(() => !spaceRef.value || spaceRef.value.authority === user.value?.did)
const origin = computed(() => (import.meta.client ? window.location.origin : 'https://skytick.dev'))
const joinLink = computed(() =>
  spaceRef.value ? `${origin.value}/join/${spaceRef.value.authority}/${spaceRef.value.skey}` : '',
)
const publicLink = computed(() =>
  user.value && list.value ? `${origin.value}/p/${user.value.handle ?? user.value.did}/${list.value.rkey}` : '',
)
const ownerProfile = computed(() => (spaceRef.value ? profileOf(spaceRef.value.authority) : undefined))

const options = computed(() =>
  (['private', 'shared', 'public'] as const).map((value) => ({
    value,
    icon: VISIBILITY_ICONS[value],
    label: t(`share.${value}`),
    description: t(`share.${value}Body`),
  })),
)

watch(
  () => [list.value?.rkey, visibility.value],
  () => {
    query.value = ''
    suggestions.value = []
    inviteError.value = ''
    void loadMembers()
  },
  { immediate: true },
)

watchDebounced(
  query,
  async (value) => {
    inviteError.value = ''
    suggestions.value = await searchProfiles(value).catch(() => [])
  },
  { debounce: 250 },
)

async function loadMembers() {
  members.value = []
  const backend = sharedBackend()
  if (!spaceRef.value || !backend) return
  if (spaceRef.value.authority !== user.value?.did) {
    void load([spaceRef.value.authority])
    return
  }
  membersLoading.value = true
  try {
    members.value = await backend.members(spaceRef.value)
    await load(members.value.map((m) => m.did))
  } catch (err) {
    console.error('[skytick] failed to load members', err)
  } finally {
    membersLoading.value = false
  }
}

async function choose(next: Visibility) {
  if (!list.value || busy.value || next === visibility.value) return
  if (next === 'shared' && sharing.value !== 'granted') {
    if (sharing.value !== 'missing') return
    try {
      await requestSharingAccess(list.value.rkey)
    } catch (err) {
      toast.add({ title: t('share.error'), description: String(err), color: 'error', icon: 'i-lucide-circle-alert' })
    }
    return
  }
  busy.value = true
  try {
    await setVisibility(list.value.rkey, next)
    toast.add({ title: t(`share.now.${next}`), icon: VISIBILITY_ICONS[next], color: 'success' })
  } catch (err) {
    toast.add({ title: t('share.error'), description: String(err), color: 'error', icon: 'i-lucide-circle-alert' })
  } finally {
    busy.value = false
  }
}

watch(
  [resume, ready],
  async ([pending, isReady]) => {
    if (!pending || !isReady) return
    resume.value = null
    listId.value = pending.rkey
    if (!list.value) return
    if (pending.granted) await choose('shared')
    else toast.add({ title: t('share.notAllowed'), icon: 'i-lucide-lock', color: 'warning' })
  },
  { immediate: true },
)

async function invite(profile?: Profile) {
  const backend = sharedBackend()
  if (!spaceRef.value || !backend) return
  inviteError.value = ''
  busy.value = true
  try {
    let did = profile?.did ?? null
    if (!did) {
      const raw = query.value.trim()
      if (isDid(raw)) did = raw
      else {
        const handle = normalizeHandle(raw)
        did = handle ? await resolveHandle(handle) : null
      }
    }
    if (!did) {
      inviteError.value = t('share.notFound')
      return
    }
    if (did === user.value?.did || members.value.some((m) => m.did === did)) {
      query.value = ''
      return
    }
    await backend.addMember(spaceRef.value, did)
    if (profile) remember(profile)
    query.value = ''
    suggestions.value = []
    await loadMembers()
    toast.add({
      title: t('share.added'),
      description: t('share.sendLink'),
      icon: 'i-lucide-user-plus',
      color: 'success',
    })
  } catch (err) {
    inviteError.value = String((err as Error)?.message ?? err)
  } finally {
    busy.value = false
  }
}

async function removeMember(did: string) {
  const backend = sharedBackend()
  if (!spaceRef.value || !backend) return
  try {
    await backend.removeMember(spaceRef.value, did)
    members.value = members.value.filter((m) => m.did !== did)
  } catch (err) {
    toast.add({ title: t('share.error'), description: String(err), color: 'error' })
  }
}

function nameOf(did: string): string {
  const profile = profileOf(did)
  return profile?.displayName || (profile ? `@${profile.handle}` : did)
}
</script>

<template>
  <UModal
    v-model:open="open"
    :title="$t('share.title', { name: list?.value.name ?? '' })"
    :description="$t('share.description')"
  >
    <template #body>
      <div v-if="list" class="space-y-6">
        <div v-if="!loggedIn" class="space-y-3">
          <p class="text-muted text-sm">{{ $t('share.signInFirst') }}</p>
          <UButton to="/login" icon="i-lucide-log-in" :label="$t('common.signIn')" @click="open = false" />
        </div>

        <div v-else-if="!owner" class="space-y-3">
          <div class="flex items-center gap-3">
            <UAvatar :src="ownerProfile?.avatar" :alt="ownerProfile?.handle ?? ''" size="md" icon="i-lucide-user" />
            <div class="min-w-0">
              <p class="truncate text-sm font-medium">{{ nameOf(spaceRef!.authority) }}</p>
              <p class="text-muted text-xs">{{ $t('share.ownerRole') }}</p>
            </div>
          </div>
          <p class="text-muted text-sm">{{ $t('share.memberBody') }}</p>
        </div>

        <template v-else>
          <fieldset class="space-y-2" :disabled="busy || !online">
            <legend class="sr-only">{{ $t('share.who') }}</legend>
            <label
              v-for="option in options"
              :key="option.value"
              class="share-option"
              :class="{ 'share-option-active': visibility === option.value }"
            >
              <input
                type="radio"
                name="visibility"
                class="sr-only"
                :value="option.value"
                :checked="visibility === option.value"
                :disabled="option.value === 'shared' && sharing === 'unknown' && visibility !== 'shared'"
                @change="choose(option.value)"
              />
              <UIcon :name="option.icon" class="mt-0.5 size-5 shrink-0" aria-hidden="true" />
              <span class="min-w-0 flex-1">
                <span class="block text-sm font-medium">{{ option.label }}</span>
                <span class="text-muted block text-sm">{{ option.description }}</span>
                <span
                  v-if="option.value === 'shared' && sharing === 'missing' && visibility !== 'shared'"
                  class="text-muted mt-1 block text-xs"
                >
                  {{ $t('share.allowBody') }}
                </span>
              </span>
              <UIcon
                v-if="visibility === option.value"
                name="i-lucide-check"
                class="text-accent size-4"
                aria-hidden="true"
              />
            </label>
          </fieldset>
          <p v-if="!online" class="text-warning text-xs" role="status">{{ $t('share.offline') }}</p>
          <p v-if="visibility === 'private' && vaultSupported === false" class="text-muted text-xs">
            {{ $t('share.deviceOnly') }}
          </p>
        </template>

        <div v-if="loggedIn && visibility === 'shared'" class="space-y-3">
          <form v-if="owner" class="relative" @submit.prevent="invite()">
            <label for="share-invite" class="text-sm font-medium">{{ $t('share.invite') }}</label>
            <div class="mt-1.5 flex gap-2">
              <UInput
                id="share-invite"
                v-model="query"
                class="flex-1"
                icon="i-lucide-at-sign"
                autocomplete="off"
                autocapitalize="none"
                spellcheck="false"
                :placeholder="$t('share.invitePlaceholder')"
                :aria-invalid="Boolean(inviteError)"
                :aria-describedby="inviteError ? 'share-invite-error' : undefined"
              />
              <UButton type="submit" :label="$t('share.add')" :loading="busy" :disabled="!query.trim()" />
            </div>
            <ul
              v-if="suggestions.length"
              class="border-default bg-default absolute inset-x-0 top-full z-10 mt-1 overflow-hidden rounded-md border shadow-lg"
              role="list"
            >
              <li v-for="profile in suggestions" :key="profile.did">
                <button
                  type="button"
                  class="hover:bg-elevated focus-visible:bg-elevated flex w-full items-center gap-3 px-3 py-2 text-start"
                  @click="invite(profile)"
                >
                  <UAvatar :src="profile.avatar" :alt="profile.handle" size="sm" icon="i-lucide-user" />
                  <span class="min-w-0">
                    <span class="block truncate text-sm">{{ profile.displayName || profile.handle }}</span>
                    <span class="text-muted block truncate text-xs">@{{ profile.handle }}</span>
                  </span>
                </button>
              </li>
            </ul>
            <p v-if="inviteError" id="share-invite-error" class="text-error mt-1 text-xs" role="alert">
              {{ inviteError }}
            </p>
          </form>

          <ul
            v-if="owner && (members.length || membersLoading)"
            class="space-y-1"
            role="list"
            :aria-label="$t('share.members')"
          >
            <li v-if="membersLoading && !members.length" class="bg-muted h-10 animate-pulse rounded-md" />
            <li v-for="member in members" :key="member.did" class="flex items-center gap-3 py-1">
              <UAvatar :src="profileOf(member.did)?.avatar" :alt="nameOf(member.did)" size="sm" icon="i-lucide-user" />
              <span class="min-w-0 flex-1">
                <span class="block truncate text-sm">{{ nameOf(member.did) }}</span>
                <span v-if="profileOf(member.did)" class="text-muted block truncate text-xs">
                  @{{ profileOf(member.did)?.handle }}
                </span>
              </span>
              <UButton
                icon="i-lucide-user-minus"
                color="neutral"
                variant="ghost"
                size="sm"
                square
                :aria-label="$t('share.remove', { name: nameOf(member.did) })"
                @click="removeMember(member.did)"
              />
            </li>
          </ul>

          <div class="flex items-center gap-2">
            <UInput :model-value="joinLink" readonly class="flex-1" :aria-label="$t('share.inviteLink')" />
            <UButton
              :icon="copied ? 'i-lucide-check' : 'i-lucide-copy'"
              color="neutral"
              variant="subtle"
              :label="copied ? $t('share.copied') : $t('share.copy')"
              @click="copy(joinLink)"
            />
          </div>
          <p class="text-muted text-xs">{{ $t('share.linkHint') }}</p>
        </div>

        <div v-if="loggedIn && owner && visibility === 'public'" class="space-y-2">
          <div class="flex items-center gap-2">
            <UInput :model-value="publicLink" readonly class="flex-1" :aria-label="$t('share.publicLink')" />
            <UButton
              :icon="copied ? 'i-lucide-check' : 'i-lucide-copy'"
              color="neutral"
              variant="subtle"
              :label="copied ? $t('share.copied') : $t('share.copy')"
              @click="copy(publicLink)"
            />
          </div>
          <p class="text-muted text-xs">{{ $t('share.publicHint') }}</p>
        </div>
      </div>
    </template>
  </UModal>
</template>
