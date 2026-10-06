<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()
const { activeLists, activeListId, setActiveList, addList, renameList, removeList, todos } = useTodos()
const { flags } = useAdaptive()

const adding = ref(false)
const name = ref('')
const addInput = ref<HTMLInputElement | null>(null)
const renameInput = ref<HTMLInputElement[] | HTMLInputElement | null>(null)
const renaming = ref<string | null>(null)

async function startAdd() {
  adding.value = true
  name.value = ''
  await nextTick()
  addInput.value?.focus()
}

async function commitAdd() {
  if (!adding.value) return
  const value = name.value
  adding.value = false
  name.value = ''
  if (value.trim()) await addList(value)
}

function openCount(listId: string): number {
  return todos.value.filter((x) => x.value.list === listId && !x.value.done).length
}

const activeName = computed(() => activeLists.value.find((l) => l.rkey === activeListId.value)?.value.name ?? '')

async function commitRename(rkey: string) {
  if (renaming.value !== rkey) return
  const value = name.value
  renaming.value = null
  name.value = ''
  await renameList(rkey, value)
}

function startRename(rkey: string, current: string) {
  renaming.value = rkey
  name.value = current
  void nextTick(() => [renameInput.value].flat()[0]?.focus())
}

const menu = computed<DropdownMenuItem[] | DropdownMenuItem[][]>(() => [
  [
    {
      label: t('lists.rename'),
      icon: 'i-lucide-pencil',
      onSelect: () => startRename(activeListId.value, activeName.value),
    },
    {
      label: t('lists.delete'),
      icon: 'i-lucide-trash-2',
      color: 'error' as const,
      onSelect: () => void removeList(activeListId.value),
    },
  ],
])

function onKeydown(event: KeyboardEvent, index: number) {
  const last = activeLists.value.length - 1
  const next =
    event.key === 'ArrowRight' ? Math.min(index + 1, last) : event.key === 'ArrowLeft' ? Math.max(index - 1, 0) : index
  if (next === index) return
  event.preventDefault()
  const list = activeLists.value[next]
  if (list) setActiveList(list.rkey)
  void nextTick(() => document.querySelector<HTMLElement>(`[data-tab="${list?.rkey}"]`)?.focus())
}

defineExpose({ startAdd })
</script>

<template>
  <div class="flex items-center gap-1">
    <div
      v-if="flags.listSwitcher"
      role="tablist"
      :aria-label="$t('lists.label')"
      class="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto"
    >
      <template v-for="(list, index) in activeLists" :key="list.rkey">
        <input
          v-if="renaming === list.rkey"
          ref="renameInput"
          v-model="name"
          type="text"
          maxlength="100"
          class="border-default bg-default w-32 rounded-full border px-3 py-1 text-sm"
          :aria-label="$t('lists.rename')"
          @blur="commitRename(list.rkey)"
          @keydown.enter.prevent="commitRename(list.rkey)"
          @keydown.esc.prevent="renaming = null"
        />
        <button
          v-else
          type="button"
          role="tab"
          :data-tab="list.rkey"
          :aria-selected="list.rkey === activeListId"
          :tabindex="list.rkey === activeListId ? 0 : -1"
          class="inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-sm font-medium transition-colors"
          :class="list.rkey === activeListId ? 'bg-accent' : 'text-muted hover:bg-elevated'"
          @click="setActiveList(list.rkey)"
          @keydown="onKeydown($event, index)"
        >
          {{ list.value.name }}
          <span v-if="openCount(list.rkey) > 0" class="text-xs opacity-70">{{ openCount(list.rkey) }}</span>
        </button>
      </template>
    </div>
    <div v-else class="flex-1" />

    <input
      v-if="adding"
      ref="addInput"
      v-model="name"
      type="text"
      maxlength="100"
      class="border-default bg-default w-36 rounded-full border px-3 py-1 text-sm"
      :placeholder="$t('lists.namePlaceholder')"
      :aria-label="$t('lists.namePlaceholder')"
      @blur="commitAdd"
      @keydown.enter.prevent="commitAdd"
      @keydown.esc.prevent="adding = false"
    />
    <UButton
      v-else
      icon="i-lucide-plus"
      color="neutral"
      variant="ghost"
      size="sm"
      :aria-label="$t('lists.add')"
      :title="$t('lists.add')"
      @click="startAdd"
    />

    <UDropdownMenu v-if="flags.listSwitcher" :items="menu" :content="{ align: 'end' }">
      <UButton
        icon="i-lucide-ellipsis"
        color="neutral"
        variant="ghost"
        size="sm"
        :aria-label="$t('lists.options', { name: activeName })"
      />
    </UDropdownMenu>
  </div>
</template>
