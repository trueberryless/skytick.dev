<script setup lang="ts">
const { activeLists, todos, addList, renameList, removeList } = useTodos()

const newName = ref('')
const renaming = ref<string | null>(null)
const draft = ref('')
const renameInput = ref<HTMLInputElement[] | HTMLInputElement | null>(null)

const rows = computed(() =>
  activeLists.value.map((list) => ({
    rkey: list.rkey,
    name: list.value.name,
    open: todos.value.filter((x) => x.value.list === list.rkey && !x.value.done).length,
  })),
)

async function submitAdd() {
  const value = newName.value
  newName.value = ''
  await addList(value)
}

function startRename(rkey: string, name: string) {
  renaming.value = rkey
  draft.value = name
  void nextTick(() => [renameInput.value].flat()[0]?.focus())
}

async function commitRename(rkey: string) {
  if (renaming.value !== rkey) return
  renaming.value = null
  await renameList(rkey, draft.value)
}
</script>

<template>
  <div class="space-y-2">
    <p id="settings-lists" class="text-sm font-medium">{{ $t('lists.label') }}</p>
    <div class="border-default divide-default divide-y rounded-lg border">
      <ul role="list" aria-labelledby="settings-lists" class="divide-default divide-y">
        <li v-for="row in rows" :key="row.rkey" class="flex min-h-14 items-center gap-2 px-4 py-2">
          <input
            v-if="renaming === row.rkey"
            ref="renameInput"
            v-model="draft"
            type="text"
            maxlength="100"
            class="border-default bg-default h-8 min-w-0 flex-1 rounded-md border px-[7px] text-base"
            :aria-label="$t('lists.rename')"
            @blur="commitRename(row.rkey)"
            @keydown.enter.prevent="commitRename(row.rkey)"
            @keydown.esc.prevent="renaming = null"
          />
          <template v-else>
            <span class="min-w-0 flex-1 truncate font-medium">{{ row.name }}</span>
            <span v-if="row.open > 0" class="text-muted text-sm tabular-nums">{{ row.open }}</span>
          </template>
          <UButton
            icon="i-lucide-pencil"
            color="neutral"
            variant="ghost"
            size="sm"
            :aria-label="`${$t('lists.rename')}: ${row.name}`"
            @mousedown.prevent
            @click="startRename(row.rkey, row.name)"
          />
          <ConfirmPopover
            v-if="rows.length > 1"
            :title="`${$t('lists.delete')}: ${row.name}`"
            :confirm-label="$t('lists.delete')"
            @confirm="removeList(row.rkey)"
          >
            <UButton
              icon="i-lucide-trash-2"
              color="neutral"
              variant="ghost"
              size="sm"
              :aria-label="`${$t('lists.delete')}: ${row.name}`"
            />
          </ConfirmPopover>
        </li>
      </ul>
      <form class="flex items-center gap-2 px-4 py-3" @submit.prevent="submitAdd">
        <UInput
          v-model="newName"
          class="min-w-0 flex-1"
          maxlength="100"
          :placeholder="$t('lists.namePlaceholder')"
          :aria-label="$t('lists.namePlaceholder')"
        />
        <UButton
          type="submit"
          icon="i-lucide-list-plus"
          color="neutral"
          variant="subtle"
          :label="$t('lists.add')"
          :disabled="!newName.trim()"
        />
      </form>
    </div>
  </div>
</template>
