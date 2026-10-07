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
  <UDropdownMenu :items="items" :content="{ align: 'end' }">
    <UButton
      color="neutral"
      variant="ghost"
      icon="i-lucide-languages"
      :label="activeName"
      size="sm"
      :aria-label="`${$t('language.change')}: ${activeName}`"
    />
  </UDropdownMenu>
</template>
