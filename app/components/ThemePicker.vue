<script setup lang="ts">
const colorMode = useColorMode()
const { setPref } = useHistory()
const { device } = useViewMode()
const id = useId()

const THEMES = [
  { icon: 'i-lucide-monitor', value: 'system' },
  { icon: 'i-lucide-sun', value: 'light' },
  { icon: 'i-lucide-moon', value: 'dark' },
] as const

function choose(value: string) {
  void setPref('theme', value)
}
</script>

<template>
  <div class="view-options" role="radiogroup" :aria-label="$t('settings.theme')">
    <label
      v-for="theme in THEMES"
      :key="theme.value"
      class="view-option"
      :class="{ 'view-option-active': colorMode.preference === theme.value }"
    >
      <input
        type="radio"
        class="sr-only"
        :name="id"
        :value="theme.value"
        :checked="colorMode.preference === theme.value"
        :aria-label="$t(`theme.${theme.value}`)"
        @change="choose(theme.value)"
      />
      <span class="theme-preview" :class="`theme-preview-${theme.value}`">
        <span v-if="theme.value !== 'dark'" class="theme-layer theme-layer-light">
          <ViewPreview view="lists" :device="device" />
        </span>
        <span v-if="theme.value !== 'light'" class="theme-layer theme-layer-dark">
          <ViewPreview view="lists" :device="device" />
        </span>
      </span>
      <span class="view-option-text">
        <span class="view-option-name">
          <span class="inline-flex items-center gap-1.5">
            <UIcon :name="theme.icon" class="text-muted size-3.5 max-md:hidden" aria-hidden="true" />
            {{ $t(`theme.${theme.value}`) }}
          </span>
          <UIcon name="i-lucide-circle-check" class="view-option-check" aria-hidden="true" />
        </span>
      </span>
    </label>
  </div>
</template>
