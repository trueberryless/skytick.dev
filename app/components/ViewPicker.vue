<script setup lang="ts">
import type { ViewMode } from '~/utils/views'
import { VIEWS } from '~/utils/views'

const { setPref } = useHistory()
const { device, view } = useViewMode()
const id = useId()

function choose(next: ViewMode) {
  void setPref('view', next)
}
</script>

<template>
  <div class="view-options" role="radiogroup" :aria-label="$t('settings.view')">
    <label
      v-for="option in VIEWS"
      :key="option.id"
      class="view-option"
      :class="{ 'view-option-active': view === option.id }"
    >
      <input
        type="radio"
        class="sr-only"
        :name="id"
        :value="option.id"
        :checked="view === option.id"
        :aria-label="$t(`settings.views.${option.id}`)"
        :aria-describedby="`${id}-${option.id}`"
        @change="choose(option.id)"
      />
      <ViewPreview :view="option.id" :device="device" />
      <span class="view-option-text">
        <span class="view-option-name">
          {{ $t(`settings.views.${option.id}`) }}
          <UIcon name="i-lucide-circle-check" class="view-option-check" aria-hidden="true" />
        </span>
        <span :id="`${id}-${option.id}`" class="text-muted text-xs">{{ $t(`settings.viewHints.${option.id}`) }}</span>
      </span>
    </label>
  </div>
</template>
