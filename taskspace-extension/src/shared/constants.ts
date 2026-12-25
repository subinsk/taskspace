/** Set at build time by vite.config.ts from VITE_WEBSITE_URL / VITE_API_BASE_URL */
declare const __WEBSITE_URL__: string;
declare const __API_BASE_URL__: string;

export const CONFIG = {
    API_BASE_URL: __API_BASE_URL__,
    WEBSITE_URL: __WEBSITE_URL__,
    WEBSITE_LOGIN_URL: `${__WEBSITE_URL__}/login`,
    STORAGE_KEYS: {
        LOCAL_STATE: 'taskspace_local_state',
        AUTH_TOKEN: 'auth_token',
        MIGRATION_VERSION: 'taskspace_migration_version',
        LAST_USER_ID: 'taskspace_last_user_id'
    },
    SYNC: {
        /** How long to gather changes before sending; a page load alone causes several */
        DEBOUNCE_MS: 500,
        /** Some pages change their title or icon all day. Shorter than the 30 idle seconds after which Chrome stops us */
        GATHER_MS: 20_000,
        /** Title and icon changes this soon after opening an address are the page loading, and are sent at once */
        LOADING_MS: 10_000,
        RETRY_DELAY_MS: 10000,
        MAX_RETRIES: 10,
        /** Safety net for changes left unsent when the service worker was stopped */
        ALARM_PERIOD_MINUTES: 1
    }
};
