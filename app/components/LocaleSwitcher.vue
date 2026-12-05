<script setup lang="ts">
const { current, locales } = useLocale()
const { setPref } = useHistory()

const items = computed(() =>
  locales.map((l) => ({
    label: l.name,
    type: 'checkbox' as const,
    checked: l.code === current.value,
    onSelect: () => void setPref('locale', l.code),
  })),
)

const activeName = computed(() => locales.find((l) => l.code === current.value)?.name ?? current.value)
</script>

<template>
  <UDropdownMenu :items="items" :content="{ align: 'start' }">
    <UButton
      color="neutral"
      variant="subtle"
      icon="i-lucide-languages"
      trailing-icon="i-lucide-chevron-down"
      :label="activeName"
      :aria-label="`${$t('language.change')}: ${activeName}`"
    />
  </UDropdownMenu>
</template>
