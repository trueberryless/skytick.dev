<script setup lang="ts">
import type { DeviceKind, ViewMode } from '~/utils/views'

const { device, view } = defineProps<{ device: DeviceKind; view: ViewMode }>()

const TASKS = ['68%', '82%', '52%', '74%']
const CARDS = ['80%', '58%', '70%']
const LISTS = ['64%', '78%', '52%']

const compact = computed(() => device === 'compact')
</script>

<template>
  <span class="vp" :class="`vp-${device}`" aria-hidden="true">
    <span class="vp-frame">
      <span class="vp-header">
        <i class="vp-logo" />
        <i v-if="!compact" class="vp-bar vp-name" />
        <i v-if="!compact" class="vp-icon vp-push" />
        <i v-if="!compact" class="vp-icon" />
      </span>

      <span v-if="view === 'board'" class="vp-body vp-board">
        <span v-for="column in 3" :key="column" class="vp-column">
          <i class="vp-bar vp-title" :style="{ width: column === 1 ? '48%' : '36%' }" />
          <span
            v-for="(width, row) in CARDS.slice(0, 4 - column)"
            :key="row"
            class="vp-task"
            :class="{ 'vp-task-done': column === 1 && row === 0 }"
          >
            <i class="vp-check" />
            <i class="vp-bar" :style="{ width }" />
          </span>
        </span>
      </span>

      <span v-else class="vp-body" :class="`vp-${view}`">
        <span v-if="view === 'lists'" class="vp-side">
          <span v-for="(width, index) in LISTS" :key="index" class="vp-list" :class="{ 'vp-list-active': index === 0 }">
            <i class="vp-dot" />
            <i class="vp-bar" :style="{ width: compact ? '100%' : width }" />
          </span>
        </span>
        <span class="vp-main">
          <span class="vp-heading">
            <i class="vp-bar vp-title" />
            <i v-if="view === 'focus'" class="vp-chevron" />
          </span>
          <i class="vp-field" />
          <span v-for="(width, row) in TASKS" :key="row" class="vp-task" :class="{ 'vp-task-done': row === 0 }">
            <i class="vp-check" />
            <i class="vp-bar" :style="{ width }" />
          </span>
        </span>
      </span>

      <span v-if="compact" class="vp-tabs">
        <i class="vp-icon vp-tab-active" />
        <i class="vp-icon" />
      </span>
    </span>
  </span>
</template>
