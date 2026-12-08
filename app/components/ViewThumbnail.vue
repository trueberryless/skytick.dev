<script setup lang="ts">
import type { ViewMode } from '~/utils/views'

const { compact, wide } = defineProps<{ compact: ViewMode; wide: ViewMode }>()

const TASKS = ['w-11/12', 'w-3/4', 'w-5/6', 'w-2/3', 'w-4/5', 'w-1/2', 'w-3/4']
const COLUMN_TASKS = ['w-5/6', 'w-2/3', 'w-3/4', 'w-1/2', 'w-4/5']
</script>

<template>
  <div class="view-thumb" aria-hidden="true">
    <div class="view-thumb-half view-thumb-wide">
      <div class="view-thumb-window">
        <div class="view-thumb-titlebar">
          <span />
          <span />
          <span />
        </div>
        <div class="view-thumb-body">
          <div v-if="wide === 'lists'" class="view-thumb-sidebar">
            <i class="view-thumb-bar view-thumb-strong" />
            <i class="view-thumb-bar w-4/5" />
            <i class="view-thumb-bar w-3/5" />
            <i class="view-thumb-bar w-2/3" />
            <i class="view-thumb-bar w-1/2" />
          </div>
          <template v-if="wide === 'board'">
            <div v-for="column in 3" :key="column" class="view-thumb-column">
              <i class="view-thumb-bar view-thumb-strong w-3/5" />
              <div v-for="(width, row) in COLUMN_TASKS" :key="row" class="view-thumb-task">
                <i class="view-thumb-bar" :class="width" />
              </div>
            </div>
          </template>
          <div v-else class="view-thumb-column" :class="{ 'view-thumb-focus': wide === 'focus' }">
            <i class="view-thumb-bar view-thumb-strong w-2/5" />
            <i class="view-thumb-field" />
            <div v-for="(width, row) in TASKS" :key="row" class="view-thumb-task">
              <i class="view-thumb-bar" :class="width" />
            </div>
          </div>
        </div>
      </div>
    </div>

    <div class="view-thumb-half view-thumb-compact">
      <div class="view-thumb-phone">
        <i class="view-thumb-notch" />
        <div v-if="compact === 'lists'" class="view-thumb-chips">
          <i class="view-thumb-chip view-thumb-strong" />
          <i class="view-thumb-chip" />
          <i class="view-thumb-chip" />
        </div>
        <div class="view-thumb-phone-body">
          <div
            v-for="column in compact === 'board' ? 2 : 1"
            :key="column"
            class="view-thumb-column"
            :class="{ 'view-thumb-peek': column === 2 }"
          >
            <i class="view-thumb-bar view-thumb-strong w-1/2" />
            <i v-if="compact !== 'board'" class="view-thumb-field" />
            <div v-for="(width, row) in TASKS" :key="row" class="view-thumb-task">
              <i class="view-thumb-bar" :class="width" />
            </div>
          </div>
        </div>
      </div>
    </div>

    <svg class="view-thumb-divider" viewBox="0 0 100 100" preserveAspectRatio="none">
      <line x1="58" y1="-2" x2="42" y2="102" vector-effect="non-scaling-stroke" />
    </svg>
  </div>
</template>
