import type { SharedRef } from '~/utils/shared-backend'

export type Visibility = 'private' | 'public' | 'shared'
export type SharedHome = `shared:${string}`
export type Home = 'private' | 'public' | SharedHome
export type StorageTarget = 'vault' | 'public' | SharedHome

const SHARED_PREFIX = 'shared:'

export function sharedHome({ authority, skey }: SharedRef): SharedHome {
  return `${SHARED_PREFIX}${authority}/${skey}`
}

export function isSharedHome(home: string | undefined): home is SharedHome {
  return Boolean(home?.startsWith(SHARED_PREFIX))
}

export function sharedRefOf(home: string | undefined): SharedRef | null {
  if (!isSharedHome(home)) return null
  const rest = home.slice(SHARED_PREFIX.length)
  const slash = rest.lastIndexOf('/')
  if (slash <= 0) return null
  return { authority: rest.slice(0, slash), skey: rest.slice(slash + 1) }
}

export function visibilityOf(home: Home | undefined): Visibility {
  if (isSharedHome(home)) return 'shared'
  return home === 'public' ? 'public' : 'private'
}

export function targetFor(home: Home | undefined): StorageTarget {
  if (isSharedHome(home)) return home
  return home === 'public' ? 'public' : 'vault'
}

export function isOwnHome(home: Home | undefined, did: string | undefined): boolean {
  const ref = sharedRefOf(home)
  return !ref || ref.authority === did
}
