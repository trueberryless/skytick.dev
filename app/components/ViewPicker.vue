<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { isGreenish } from '~/utils/contrast'
import type { ViewChoice } from '~/utils/views'
import { presetIndex, VIEW_PRESETS } from '~/utils/views'

const GREEN = '#10b981'
const BLUE = '#3b82f6'

const { t } = useI18n()
const { setPref } = useHistory()
const { accent } = useAccent()
const { choice } = useViewMode()

const selected = computed(() => presetIndex(choice.value))
const phoneTint = computed(() => (isGreenish(accent.value) ? BLUE : GREEN))

function choose(preset: ViewChoice) {
  void setPref('views', { ...preset })
}

function phoneLabel({ compact, wide }: ViewChoice): string {
  if (compact === wide) return t('settings.viewEverywhere')
  return t('settings.viewOnPhones', { view: t(`settings.views.${compact}`) })
}

function pairLabel({ compact, wide }: ViewChoice): string {
  return t('settings.viewPair', { wide: t(`settings.views.${wide}`), compact: t(`settings.views.${compact}`) })
}
</script>

<template>
  <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" role="radiogroup" :aria-label="$t('settings.view')">
    <label
      v-for="(preset, index) in VIEW_PRESETS"
      :key="index"
      class="view-option"
      :class="{ 'view-option-active': selected === index }"
      :style="{ '--phone-tint': phoneTint }"
    >
      <input
        type="radio"
        class="sr-only"
        name="view-preset"
        :checked="selected === index"
        :aria-label="pairLabel(preset)"
        @change="choose(preset)"
      />
      <ViewThumbnail :wide="preset.wide" :compact="preset.compact" />
      <span class="flex items-start justify-between gap-3 px-1 pb-0.5">
        <span class="min-w-0">
          <span class="flex items-center gap-2 text-sm font-medium">
            <span class="view-dot bg-(--accent)" aria-hidden="true" />
            {{ $t(`settings.views.${preset.wide}`) }}
          </span>
          <span class="text-muted mt-0.5 flex items-center gap-2 text-xs">
            <span class="view-dot" :style="{ backgroundColor: phoneTint }" aria-hidden="true" />
            {{ phoneLabel(preset) }}
          </span>
        </span>
        <UIcon
          v-if="selected === index"
          name="i-lucide-circle-check"
          class="size-4 shrink-0 text-(--accent)"
          aria-hidden="true"
        />
      </span>
    </label>
  </div>
</template>
