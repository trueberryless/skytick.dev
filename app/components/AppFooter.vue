<script setup lang="ts">
const year = new Date().getFullYear()
</script>

<template>
  <footer class="border-default mt-16 hidden border-t md:block">
    <div
      class="text-muted mx-auto flex max-w-5xl flex-col gap-3 px-4 py-6 text-sm sm:flex-row sm:items-center sm:justify-between"
    >
      <p>{{ $t('footer.copyright', { year }) }}</p>
      <LegalLinks class="justify-end" />
    </div>
  </footer>
</template>
