import type { ClientMetadataOptions } from 'airspace/oauth/metadata'
import { baseScopes, scopes, sharedScopes } from './collections'

const OAUTH_METADATA_PATH = '/oauth-client-metadata.json'
const OAUTH_REDIRECT_PATH = '/'
const OAUTH_CLIENT_NAME = 'Skytick'

export function clientMetadataOptions(baseUrl: string): ClientMetadataOptions {
  return {
    baseUrl,
    redirectPath: OAUTH_REDIRECT_PATH,
    name: OAUTH_CLIENT_NAME,
    scopes,
    metadataPath: OAUTH_METADATA_PATH,
  }
}

export const FALLBACK_SCOPES = [scopes.filter((scope) => !sharedScopes.includes(scope)), baseScopes]
