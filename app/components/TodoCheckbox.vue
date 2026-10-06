<script setup lang="ts">
const props = defineProps<{ checked: boolean; label: string }>()
const emit = defineEmits<{ toggle: [] }>()

const justChecked = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined

function toggle() {
  if (!props.checked) {
    justChecked.value = true
    clearTimeout(timer)
    timer = setTimeout(() => (justChecked.value = false), 700)
    try {
      navigator.vibrate?.(12)
    } catch {}
  }
  emit('toggle')
}

onBeforeUnmount(() => clearTimeout(timer))

const sparks = [0, 60, 120, 180, 240, 300]
</script>

<template>
  <button
    type="button"
    role="checkbox"
    class="tick"
    :aria-checked="checked"
    :aria-label="label"
    :data-just-checked="justChecked"
    @click="toggle"
  >
    <span class="tick-box" aria-hidden="true" />
    <svg class="tick-mark" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3.2 3.2L13 4.6" /></svg>
    <span class="tick-burst" aria-hidden="true" />
    <span
      v-for="angle in sparks"
      :key="angle"
      class="tick-spark"
      :style="{ '--a': `${angle}deg` }"
      aria-hidden="true"
    />
  </button>
</template>
