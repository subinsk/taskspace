import { defineConfig, loadEnv } from 'vite'
import { crx } from '@crxjs/vite-plugin'
import manifest from './src/manifest.json'
import { addresses } from './addresses'

// https://vitejs.dev/config/
// Extension UI is the website. No popup/sidepanel/tab UI.
export default defineConfig(({ mode }) => {
  const { websiteUrl, apiBaseUrl } = addresses(loadEnv(mode, process.cwd(), 'VITE_'))
  const website = `${websiteUrl}/*`

  return {
    define: {
      __WEBSITE_URL__: JSON.stringify(websiteUrl),
      __API_BASE_URL__: JSON.stringify(apiBaseUrl),
    },
    plugins: [
      crx({
        manifest: {
          ...manifest,
          // Only the TaskSpace website may talk to the extension
          externally_connectable: { matches: [website] },
          content_scripts: [{ matches: [website], js: ['src/content/index.ts'], run_at: 'document_start' }],
          host_permissions: [`${new URL(apiBaseUrl).origin}/*`],
        },
      }),
    ],
    server: {
      port: 5173,
      strictPort: true,
      hmr: {
        port: 5173,
      },
    },
  }
})
