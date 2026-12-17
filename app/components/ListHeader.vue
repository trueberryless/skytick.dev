<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'
import { useI18n } from 'vue-i18n'
import { STARRED_VIEW } from '~/composables/useTodos'
import { sharedRefOf, visibilityOf } from '~/utils/home'

const props = defineProps<{ compact?: boolean; listId: string; switcher?: boolean }>()
const emit = defineEmits<{ addList: [] }>()

const { t } = useI18n()
const toast = useToast()
const user = useAuthUser()
const { activeLists, todos, renameList, removeList, clearDone, isOwner } = useTodos()
const { canUndo, canRedo, undo, redo } = useHistory()
const { sortOf, setSort } = useSortModes()
const shareDialog = useShareDialog()
const { items: navItems, starred: navStarred, setActiveList } = useListNav()
const { focused, focusNear, focusTask, hrefFor } = useFocusedTask()

const renaming = ref(false)
const draft = ref('')
const input = ref<HTMLInputElement | null>(null)
const confirmOpen = ref(false)

const isStarred = computed(() => props.listId === STARRED_VIEW)
const list = computed(() => activeLists.value.find((l) => l.rkey === props.listId) ?? null)
const name = computed(() => (isStarred.value ? t('lists.starred') : (list.value?.value.name ?? '')))
const visibility = computed(() => visibilityOf(list.value?.home))
const owned = computed(() => isOwner(props.listId))
const sharedOwner = computed(() => {
  const ref = sharedRefOf(list.value?.home)
  return ref && ref.authority !== user.value?.did ? ref.authority : null
})
const doneCount = computed(() => todos.value.filter((x) => x.value.list === props.listId && x.value.done).length)
const canDelete = computed(() => activeLists.value.length > 1 || Boolean(sharedOwner.value))
const sort = computed(() => sortOf(props.listId))
const zoomed = computed(
  () =>
    !isStarred.value &&
    Boolean(focused.value) &&
    todos.value.some((x) => x.rkey === focused.value && x.value.list === props.listId),
)
const switchItems = computed<DropdownMenuItem[][]>(() => [
  [navStarred.value, ...navItems.value].map((item) => ({
    label: item.name,
    icon: item.icon,
    type: 'checkbox' as const,
    checked: item.id === props.listId,
    onSelect: () => setActiveList(item.id),
  })),
  [{ label: t('lists.add'), icon: 'i-lucide-plus', onSelect: () => emit('addList') }],
])

async function goHome(event: MouseEvent) {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return
  event.preventDefault()
  const from = focused.value
  await focusTask(null, false)
  focusNear(from)
}

async function startRename() {
  if (isStarred.value) return
  draft.value = name.value
  renaming.value = true
  await nextTick()
  input.value?.focus()
  input.value?.select()
}

async function commitRename() {
  if (!renaming.value) return
  renaming.value = false
  await renameList(props.listId, draft.value)
}

async function confirmRemove() {
  confirmOpen.value = false
  try {
    await removeList(props.listId)
  } catch (err) {
    toast.add({ title: t('share.error'), description: String(err), color: 'error', icon: 'i-lucide-circle-alert' })
  }
}

const wideHeader = useMediaQuery('(min-width: 40rem)')
const menu = computed<DropdownMenuItem[][]>(() => {
  const sortItems: DropdownMenuItem[] = [
    { label: t('lists.sortBy'), type: 'label' },
    {
      label: t('lists.sortManual'),
      icon: sort.value === 'manual' ? 'i-lucide-check' : 'i-lucide-grip-vertical',
      onSelect: () => setSort(props.listId, 'manual'),
    },
    {
      label: t('lists.sortDate'),
      icon: sort.value === 'date' ? 'i-lucide-check' : 'i-lucide-calendar',
      onSelect: () => setSort(props.listId, 'date'),
    },
  ]
  const historyItems: DropdownMenuItem[][] =
    props.switcher && !wideHeader.value
      ? [
          [
            {
              label: t('history.undo'),
              icon: 'i-lucide-undo-2',
              disabled: !canUndo.value,
              onSelect: () => void undo(),
            },
            {
              label: t('history.redo'),
              icon: 'i-lucide-redo-2',
              disabled: !canRedo.value,
              onSelect: () => void redo(),
            },
          ],
        ]
      : []
  if (isStarred.value) return [...historyItems, sortItems]
  return [
    ...historyItems,
    [
      { label: t('lists.rename'), icon: 'i-lucide-pencil', onSelect: () => void startRename() },
      { label: t('share.open'), icon: 'i-lucide-share-2', onSelect: () => (shareDialog.value = props.listId) },
    ],
    sortItems,
    [
      {
        label: t('todo.clearDone', doneCount.value),
        icon: 'i-lucide-eraser',
        disabled: doneCount.value === 0,
        onSelect: () => void clearDone(props.listId),
      },
      ...(canDelete.value
        ? [
            {
              label: t(sharedOwner.value ? 'share.leave' : 'lists.delete'),
              icon: sharedOwner.value ? 'i-lucide-log-out' : 'i-lucide-trash-2',
              color: 'error' as const,
              onSelect: () => (confirmOpen.value = true),
            },
          ]
        : []),
    ],
  ]
})

defineExpose({ startRename })
</script>

<template>
  <div class="flex items-center gap-2" :class="compact ? 'min-h-9' : 'min-h-10'">
    <div class="flex min-w-0 flex-1 items-center gap-2" :class="{ 'ps-7': !$slots.handle }">
      <slot name="handle" />
      <span v-if="isStarred" class="list-icon" aria-hidden="true">
        <UIcon :name="STAR_ICONS.on" class="size-5" />
      </span>
      <ListIconPicker
        v-else-if="list"
        :list-id="listId"
        :name="name"
        :value="list.value.icon"
        :fallback="VISIBILITY_ICONS[visibility]"
      />
      <input
        v-if="renaming"
        ref="input"
        v-model="draft"
        type="text"
        maxlength="100"
        class="border-default bg-default -ms-[9px] min-w-0 flex-1 rounded-md border px-2 font-semibold tracking-tight"
        :class="compact ? 'h-9 text-base' : 'h-10 text-2xl'"
        :aria-label="$t('lists.rename')"
        @blur="commitRename"
        @keydown.enter.prevent="commitRename"
        @keydown.esc.prevent="renaming = false"
      />
      <component
        :is="compact ? 'h2' : 'h1'"
        v-else
        class="min-w-0 font-semibold tracking-tight"
        :class="[compact ? 'text-base' : 'text-2xl', switcher ? 'wrap-anywhere sm:truncate' : 'truncate']"
        @dblclick="!zoomed && startRename()"
      >
        <a
          v-if="zoomed"
          :href="hrefFor(null)"
          class="list-home"
          :aria-label="$t('todo.trailRoot', { list: name })"
          @click="goHome"
        >
          {{ name }}
        </a>
        <template v-else>{{ name }}</template>
      </component>
      <UDropdownMenu v-if="switcher && !renaming" :items="switchItems">
        <UButton
          icon="i-lucide-chevrons-up-down"
          color="neutral"
          variant="ghost"
          size="sm"
          square
          class="-ms-1 shrink-0"
          :aria-label="$t('lists.switch')"
        />
      </UDropdownMenu>
      <button
        v-if="!isStarred && list && !renaming && !compact"
        type="button"
        class="visibility-pill"
        :data-visibility="visibility"
        :aria-label="`${$t(`share.${visibility}`)}. ${$t('share.open')}`"
        @click="shareDialog = listId"
      >
        <UIcon :name="VISIBILITY_ICONS[visibility]" class="size-3.5 shrink-0" aria-hidden="true" />
        <span class="hidden sm:inline">{{ $t(`share.${visibility}`) }}</span>
      </button>
    </div>

    <div class="flex shrink-0 items-center gap-0.5" :class="compact ? 'pe-1.5' : 'pe-1'">
      <slot name="meta" />
      <div
        v-if="!compact"
        class="flex items-center gap-0.5"
        :class="{ 'max-sm:hidden': switcher }"
        role="group"
        :aria-label="$t('history.label')"
      >
        <UButton
          icon="i-lucide-undo-2"
          color="neutral"
          variant="ghost"
          size="md"
          square
          :disabled="!canUndo"
          :aria-label="$t('history.undo')"
          :title="$t('history.undo')"
          @click="undo"
        />
        <UButton
          icon="i-lucide-redo-2"
          color="neutral"
          variant="ghost"
          size="md"
          square
          :disabled="!canRedo"
          :aria-label="$t('history.redo')"
          :title="$t('history.redo')"
          @click="redo"
        />
      </div>
      <UDropdownMenu :items="menu" :content="{ align: 'end' }">
        <UButton
          icon="i-lucide-ellipsis"
          color="neutral"
          variant="ghost"
          :size="compact ? 'sm' : 'md'"
          square
          :aria-label="$t('lists.options', { name })"
        />
      </UDropdownMenu>
    </div>

    <UModal
      v-model:open="confirmOpen"
      :title="$t(sharedOwner ? 'share.leaveConfirm' : 'lists.deleteConfirm', { name })"
      :description="
        $t(
          sharedOwner
            ? 'share.leaveConfirmBody'
            : visibility === 'shared' && owned
              ? 'share.deleteShared'
              : 'lists.deleteConfirmBody',
        )
      "
    >
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" :label="$t('common.cancel')" @click="confirmOpen = false" />
          <UButton color="error" :label="$t(sharedOwner ? 'share.leave' : 'lists.delete')" @click="confirmRemove" />
        </div>
      </template>
    </UModal>
  </div>
</template>
