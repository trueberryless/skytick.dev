<script setup lang="ts">
import type { ListIcon } from '~/utils/listIcons'
import { LIST_ICON_IDS, LIST_ICONS, isListIcon } from '~/utils/listIcons'

const props = defineProps<{ fallback: string; listId: string; name: string; value?: string }>()

const { setListIcon } = useTodos()

const open = ref(false)
const selected = computed(() => (isListIcon(props.value) ? props.value : undefined))
const current = computed(() => (selected.value ? LIST_ICONS[selected.value] : props.fallback))

const COLUMNS = 8
const STEPS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -COLUMNS, ArrowDown: COLUMNS }

async function choose(icon: ListIcon | undefined) {
  open.value = false
  await setListIcon(props.listId, icon)
}

function moveFocus(event: KeyboardEvent) {
  const step = STEPS[event.key]
  if (!step) return
  const grid = event.currentTarget as HTMLElement
  const buttons = [...grid.querySelectorAll<HTMLButtonElement>('button')]
  const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
  const next = buttons[Math.min(buttons.length - 1, Math.max(0, index + step))]
  event.preventDefault()
  next?.focus()
}
</script>

<template>
  <UPopover v-model:open="open" :content="{ align: 'start' }">
    <button
      type="button"
      class="list-icon list-icon-button"
      :aria-label="$t('lists.changeIcon', { name })"
      :title="$t('lists.changeIcon', { name })"
    >
      <UIcon :name="current" class="size-5" aria-hidden="true" />
    </button>

    <template #content>
      <div class="p-2">
        <div class="list-icon-grid" role="group" :aria-label="$t('lists.icon')" @keydown="moveFocus">
          <button
            v-for="id in LIST_ICON_IDS"
            :key="id"
            type="button"
            class="list-icon-option"
            :aria-pressed="id === selected"
            :aria-label="$t(`lists.icons.${id}`)"
            :title="$t(`lists.icons.${id}`)"
            @click="choose(id)"
          >
            <UIcon :name="LIST_ICONS[id]" class="size-5" aria-hidden="true" />
          </button>
        </div>
        <button type="button" class="list-icon-reset" :aria-pressed="!selected" @click="choose(undefined)">
          <UIcon :name="fallback" class="size-5 shrink-0" aria-hidden="true" />
          {{ $t('lists.defaultIcon') }}
        </button>
      </div>
    </template>
  </UPopover>
</template>
