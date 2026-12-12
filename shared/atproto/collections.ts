import { defineCollections, defineSpace, scopesFor } from 'airspace'
import { lexicons } from './lexicons'

export const collections = defineCollections(lexicons)

const vault = defineSpace(lexicons.vault, {
  collections: {
    list: collections.list,
    todo: collections.todo,
    recurrence: collections.recurrence,
    preferences: collections.preferences,
  },
})

const { preferences: _preferences, ...repoCollections } = collections

export const spaces = { vault }

export const SHARED_SPACE_TYPE = lexicons.shared.nsid

export const sharedScopes = [
  `space:${SHARED_SPACE_TYPE}?manage=create&manage=update&manage=delete`,
  `space:${SHARED_SPACE_TYPE}?authority=*`,
]

export const scopes = [
  ...scopesFor({
    collections: repoCollections,
    spaces,
    manage: ['create', 'update', 'delete'],
  }),
  ...sharedScopes,
]

export const baseScopes = scopesFor({ collections: repoCollections })

export function hasSharedScopes(granted: string | undefined | null): boolean {
  if (!granted) return false
  const prefix = `space:${SHARED_SPACE_TYPE}`
  const manages = new Set<string>()
  const authorities = new Set<string>()
  for (const scope of granted.split(/\s+/)) {
    if (!scope) continue
    if (!scope.startsWith(`${prefix}?`)) continue
    const query = scope.slice(prefix.length + 1)
    for (const part of query.split('&')) {
      const eq = part.indexOf('=')
      if (eq === -1) continue
      const key = part.slice(0, eq)
      for (const value of part.slice(eq + 1).split(',')) {
        if (!value) continue
        if (key === 'manage') manages.add(value)
        else if (key === 'authority') authorities.add(value)
      }
    }
  }
  return ['create', 'update', 'delete'].every((manage) => manages.has(manage)) && authorities.has('*')
}
