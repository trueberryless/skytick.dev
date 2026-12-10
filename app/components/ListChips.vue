<script setup lang="ts">
import { scrollBehavior } from '~/utils/motion'

const { activeListId, addList, items, setActiveList, starred } = useListNav()

const scroller = ref<HTMLElement | null>(null)
const adding = ref(false)
const name = ref('')
const input = ref<HTMLInputElement | null>(null)
const { arrivedState } = useScroll(scroller)

const all = computed(() => [starred.value, ...items.value])

watch(
  activeListId,
  async (id) => {
    await nextTick()
    scroller.value
      ?.querySelector<HTMLElement>(`[data-list="${id}"]`)
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: scrollBehavior() })
  },
  { flush: 'post' },
)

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
  <nav
    class="list-chips -mx-4"
    :class="{ 'fade-start': !arrivedState.left, 'fade-end': !arrivedState.right }"
    :aria-label="$t('lists.label')"
  >
    <div ref="scroller" class="list-chips-scroller flex [scrollbar-width:none] items-center gap-2 overflow-x-auto py-1">
      <button
        v-for="item in all"
        :key="item.id"
        type="button"
        class="list-chip"
        :class="{ 'list-chip-active': item.id === activeListId }"
        :aria-current="item.id === activeListId ? 'page' : undefined"
        :data-list="item.id"
        :aria-label="item.id === starred.id ? item.name : undefined"
        @click="setActiveList(item.id)"
      >
        <UIcon :name="item.icon" class="size-4 shrink-0" aria-hidden="true" />
        <span v-if="item.id !== starred.id" class="max-w-40 truncate">{{ item.name }}</span>
        <span v-if="item.count && item.id !== starred.id" class="text-xs tabular-nums opacity-70">{{
          item.count
        }}</span>
      </button>
      <form v-if="adding" class="shrink-0" @submit.prevent="commitAdd">
        <input
          ref="input"
          v-model="name"
          type="text"
          maxlength="100"
          class="border-default bg-default h-9 w-40 rounded-full border px-[13px] text-sm"
          :placeholder="$t('lists.namePlaceholder')"
          :aria-label="$t('lists.namePlaceholder')"
          @blur="commitAdd"
          @keydown.esc.prevent="adding = false"
        />
      </form>
      <button v-else type="button" class="list-chip text-muted" :aria-label="$t('lists.add')" @click="startAdd">
        <UIcon name="i-lucide-plus" class="size-4 shrink-0" aria-hidden="true" />
      </button>
    </div>
  </nav>
</template>
