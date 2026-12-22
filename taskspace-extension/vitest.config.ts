/// <reference types="vitest" />
import { defineConfig } from 'vitest/config';
import { resolve } from 'path';
import { addresses } from './addresses';

const { websiteUrl, apiBaseUrl } = addresses({});

export default defineConfig({
    define: { __WEBSITE_URL__: JSON.stringify(websiteUrl), __API_BASE_URL__: JSON.stringify(apiBaseUrl) },
    test: {
        environment: 'node',
        globals: true,
        setupFiles: './tests/setup.ts',
        alias: {
            '@': resolve(__dirname, './src'),
        },
    },
});
