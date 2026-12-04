import { defineCollections, defineSpace, scopesFor } from 'airspace'
import { lexicons } from './lexicons'

export const collections = defineCollections(lexicons)

const vault = defineSpace(lexicons.vault, {
  collections: {
    list: collections.list,
    todo: collections.todo,
    recurrence: collections.recurrence,
  },
})

export const spaces = { vault }

export const SHARED_SPACE_TYPE = lexicons.shared.nsid

export const sharedScopes = [
  `space:${SHARED_SPACE_TYPE}?manage=create&manage=update&manage=delete`,
  `space:${SHARED_SPACE_TYPE}?authority=*`,
]

export const scopes = [
  ...scopesFor({
    collections,
    spaces,
    manage: ['create', 'update', 'delete'],
  }),
  ...sharedScopes,
]

export const baseScopes = scopesFor({ collections })

export function hasSharedScopes(granted: string | undefined | null): boolean {
  if (!granted) return false
  const parts = new Set(granted.split(/\s+/))
  return sharedScopes.every((scope) => parts.has(scope))
}
