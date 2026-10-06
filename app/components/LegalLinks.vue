<template>
  <nav
    class="text-muted flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-sm"
    :aria-label="$t('footer.legal')"
  >
    <NuxtLink to="/terms" class="hover:text-accent">{{ $t('footer.terms') }}</NuxtLink>
    <NuxtLink to="/privacy" class="hover:text-accent">{{ $t('footer.privacy') }}</NuxtLink>
    <NuxtLink to="/translations" class="hover:text-accent">{{ $t('footer.translations') }}</NuxtLink>
    <a href="https://atproto.com" target="_blank" rel="noopener noreferrer" class="hover:text-accent">
      {{ $t('footer.builtOn') }}
    </a>
    <a href="https://www.netlify.com" target="_blank" rel="noopener noreferrer" class="hover:text-accent">
      {{ $t('footer.hostedOn') }}
    </a>
  </nav>
</template>
