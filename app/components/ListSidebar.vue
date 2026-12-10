<script setup lang="ts">
const { activeListId, addList, items, setActiveList, starred } = useListNav()

const adding = ref(false)
const name = ref('')
const input = ref<HTMLInputElement | null>(null)

async function startAdd() {
  adding.value = true
  name.value = ''
  await nextTick()
  input.value?.focus()
}

async function commitAdd() {
  if (!adding.value) return
  const value = name.value
  adding.value = false
  name.value = ''
  if (value.trim()) await addList(value)
}

defineExpose({ startAdd })
</script>

<template>
  <nav class="space-y-1" :aria-label="$t('lists.label')">
    <ul class="space-y-0.5" role="list">
      <li v-for="item in [starred, ...items]" :key="item.id">
        <button
          type="button"
          class="list-nav-item"
          :class="{ 'list-nav-item-active': item.id === activeListId }"
          :aria-current="item.id === activeListId ? 'page' : undefined"
          :data-list="item.id"
          @click="setActiveList(item.id)"
        >
          <UIcon :name="item.icon" class="list-nav-icon size-4 shrink-0" aria-hidden="true" />
          <span class="min-w-0 flex-1 truncate text-start">{{ item.name }}</span>
          <span v-if="item.count" class="text-muted text-xs tabular-nums">{{ item.count }}</span>
        </button>
        <div v-if="item.id === starred.id" class="border-default my-2 border-t" role="presentation" />
      </li>
    </ul>

    <form v-if="adding" class="px-0.5" @submit.prevent="commitAdd">
      <input
        ref="input"
        v-model="name"
        type="text"
        maxlength="100"
        class="list-nav-input border-default bg-default h-9 w-full rounded-md border text-sm"
        :placeholder="$t('lists.namePlaceholder')"
        :aria-label="$t('lists.namePlaceholder')"
        @blur="commitAdd"
        @keydown.esc.prevent="adding = false"
      />
    </form>
    <button v-else type="button" class="list-nav-item text-muted" @click="startAdd">
      <UIcon name="i-lucide-plus" class="size-4 shrink-0" aria-hidden="true" />
      <span>{{ $t('lists.add') }}</span>
    </button>
  </nav>
</template>
