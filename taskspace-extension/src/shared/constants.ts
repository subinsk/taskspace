export const CONFIG = {
    API_BASE_URL: 'http://localhost:3000/api/v1',
    STORAGE_KEYS: {
        LOCAL_STATE: 'taskspace_local_state',
        AUTH_TOKEN: 'auth_token',
        MIGRATION_VERSION: 'taskspace_migration_version'
    },
    SYNC: {
        DEBOUNCE_MS: 500,
        RETRY_DELAY_MS: 1000,
        MAX_RETRIES: 3
    }
};
