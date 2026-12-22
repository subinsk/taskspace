const trimSlash = (url: string) => url.replace(/\/+$/, '')

/** Where the website and API live. Defaults suit local development. */
export function addresses(env: Record<string, string | undefined>) {
  return {
    websiteUrl: trimSlash(env.VITE_WEBSITE_URL || 'http://localhost:3000'),
    apiBaseUrl: trimSlash(env.VITE_API_BASE_URL || 'http://localhost:3001/api/v1'),
  }
}
