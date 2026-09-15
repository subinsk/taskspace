export const CONFIG = {
    API_BASE_URL: 'http://localhost:3001/api/v1',
    WEBSITE_URL: 'http://localhost:3000',
    WEBSITE_LOGIN_URL: 'http://localhost:3000/login',
    WEBSITE_APP_URL: 'http://localhost:3000/app',
    STORAGE_KEYS: {
        LOCAL_STATE: 'taskspace_local_state',
        AUTH_TOKEN: 'auth_token',
        MIGRATION_VERSION: 'taskspace_migration_version'
    },
    SYNC: {
        DEBOUNCE_MS: 500,
        RETRY_DELAY_MS: 1000,
        MAX_RETRIES: 3,
        PERIODIC_SYNC_INTERVAL_MS: 5000 // Batch sync every 5 seconds
    }
};
