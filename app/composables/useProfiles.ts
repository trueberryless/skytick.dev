import type { Profile } from '~/utils/profiles'
import { fetchProfiles } from '~/utils/profiles'

export function useProfiles() {
  const cache = useState<Record<string, Profile>>('skytick-profiles', () => ({}))

  async function load(dids: readonly string[]) {
    const missing = [...new Set(dids)].filter((did) => !cache.value[did])
    if (!missing.length) return
    try {
      const profiles = await fetchProfiles(missing)
      cache.value = { ...cache.value, ...Object.fromEntries(profiles.map((p) => [p.did, p])) }
    } catch {}
  }

  function remember(profile: Profile) {
    cache.value = { ...cache.value, [profile.did]: profile }
  }

  function profileOf(did: string): Profile | undefined {
    return cache.value[did]
  }

  return { load, profileOf, remember }
}
