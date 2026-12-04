const APPVIEW = 'https://public.api.bsky.app/xrpc'
const DID_RE = /^did:[a-z]+:[a-zA-Z0-9._:%-]+$/
const HANDLE_RE = /^@?([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]*$/i

export interface Profile {
  avatar?: string
  did: string
  displayName?: string
  handle: string
}

export function isDid(value: string): boolean {
  return DID_RE.test(value)
}

export function normalizeHandle(value: string): string | null {
  const trimmed = value.trim().replace(/^@/, '').toLowerCase()
  return HANDLE_RE.test(trimmed) ? trimmed : null
}

export async function fetchProfiles(dids: readonly string[], fetcher: Fetcher = fetch): Promise<Profile[]> {
  if (!dids.length) return []
  const url = new URL(`${APPVIEW}/app.bsky.actor.getProfiles`)
  for (const did of dids.slice(0, 25)) url.searchParams.append('actors', did)
  const res = await fetcher(url)
  if (!res.ok) return []
  const body = (await res.json()) as { profiles?: Profile[] }
  return (body.profiles ?? []).map(pickProfile)
}

export async function searchProfiles(query: string, fetcher: Fetcher = fetch): Promise<Profile[]> {
  const q = query.trim().replace(/^@/, '')
  if (q.length < 2) return []
  const url = new URL(`${APPVIEW}/app.bsky.actor.searchActorsTypeahead`)
  url.searchParams.set('q', q)
  url.searchParams.set('limit', '6')
  const res = await fetcher(url)
  if (!res.ok) return []
  const body = (await res.json()) as { actors?: Profile[] }
  return (body.actors ?? []).map(pickProfile)
}

export async function resolveHandle(handle: string, fetcher: Fetcher = fetch): Promise<string | null> {
  const url = new URL(`${APPVIEW}/com.atproto.identity.resolveHandle`)
  url.searchParams.set('handle', handle)
  const res = await fetcher(url)
  if (!res.ok) return null
  const body = (await res.json()) as { did?: string }
  return body.did && isDid(body.did) ? body.did : null
}

function pickProfile(profile: Profile): Profile {
  return {
    did: profile.did,
    handle: profile.handle,
    ...(profile.displayName ? { displayName: profile.displayName } : {}),
    ...(profile.avatar ? { avatar: profile.avatar } : {}),
  }
}

type Fetcher = (url: URL) => Promise<Response>
