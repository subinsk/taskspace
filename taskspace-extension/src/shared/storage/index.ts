import type { LocalState, AppState } from '../models/types';
import { CURRENT_SCHEMA_VERSION } from '../models/types';
import { CONFIG } from '../constants';

const STORAGE_KEY = CONFIG.STORAGE_KEYS.LOCAL_STATE;

// Initial Empty State (always current schema version)
const INITIAL_STATE: LocalState = {
    version: CURRENT_SCHEMA_VERSION,
    serverState: {
        workspaces: {},
        groups: {},
        tabs: {},
    },
    pendingIntents: [],
    lastSyncTimestamp: 0,
};

class DebouncedStorage {
    private cache: LocalState | null = null;
    private writeTimer: ReturnType<typeof setTimeout> | null = null;
    private readonly DEBOUNCE_MS = CONFIG.SYNC.DEBOUNCE_MS;

    // FIX #4: Validate state structure on load
    private validateState(state: any): state is LocalState {
        try {
            return (
                state &&
                typeof state === 'object' &&
                'serverState' in state &&
                typeof state.serverState === 'object' &&
                'workspaces' in state.serverState &&
                'groups' in state.serverState &&
                'tabs' in state.serverState &&
                'pendingIntents' in state &&
                Array.isArray(state.pendingIntents) &&
                typeof state.lastSyncTimestamp === 'number'
            );
        } catch {
            return false;
        }
    }

    // FIX #13: Migrate old schema to current version
    private migrate(state: LocalState): LocalState {
        const version = state.version ?? 0;
        if (version >= CURRENT_SCHEMA_VERSION) return state;
        let migrated = { ...state };
        if (version < 1) {
            migrated.version = 1;
            if (!migrated.serverState) {
                migrated.serverState = { workspaces: {}, groups: {}, tabs: {} };
            }
            if (!migrated.pendingIntents) migrated.pendingIntents = [];
            if (typeof migrated.lastSyncTimestamp !== 'number') migrated.lastSyncTimestamp = 0;
        }
        return migrated as LocalState;
    }

    async init(): Promise<LocalState> {
        try {
            const result = await chrome.storage.local.get(STORAGE_KEY);
            const state = result[STORAGE_KEY];
            
            // FIX #4: Validate before using
            if (state && this.validateState(state)) {
                // FIX #13: Migrate if schema version is older
                const version = state.version ?? 0;
                if (version < CURRENT_SCHEMA_VERSION) {
                    console.log(`[STORAGE] Migrating schema from v${version} to v${CURRENT_SCHEMA_VERSION}`);
                    this.cache = this.migrate(state);
                    await this.persistState(this.cache);
                } else {
                    this.cache = state;
                }
                return this.cache;
            }
            
            // Corrupted or missing - reset
            console.warn('[STORAGE] Invalid state detected, initializing fresh state');
            this.cache = INITIAL_STATE;
            await this.persistState(this.cache);
            return this.cache;
        } catch (error) {
            console.error('[STORAGE] Failed to init, using INITIAL_STATE:', error);
            this.cache = INITIAL_STATE;
            return this.cache;
        }
    }

    private async persistState(state: LocalState): Promise<void> {
        try {
            await chrome.storage.local.set({ [STORAGE_KEY]: state });
        } catch (err) {
            console.error('[STORAGE] Failed to persist:', err);
        }
    }

    async getLocalState(): Promise<LocalState | null> {
        if (this.cache) return this.cache;
        return this.init();
    }

    /** FIX #7: priority = true bypasses debounce (for critical intents). */
    async saveLocalState(state: LocalState, options?: { priority?: boolean }): Promise<void> {
        const stateWithVersion: LocalState = { ...state, version: CURRENT_SCHEMA_VERSION };
        this.cache = stateWithVersion;

        if (options?.priority) {
            if (this.writeTimer) {
                clearTimeout(this.writeTimer);
                this.writeTimer = null;
            }
            await this.persistState(this.cache);
            return;
        }

        if (this.writeTimer) clearTimeout(this.writeTimer);
        this.writeTimer = setTimeout(() => {
            this.persist();
        }, this.DEBOUNCE_MS);
    }

    private async persist() {
        if (!this.cache) return;
        try {
            await this.persistState(this.cache);
            this.writeTimer = null;
        } catch (err) {
            console.error('Failed to persist state:', err);
        }
    }

    // Force flush (useful for critical intents if needed)
    async flush(): Promise<void> {
        if (this.writeTimer) {
            clearTimeout(this.writeTimer);
            this.writeTimer = null;
            if (this.cache) await this.persistState(this.cache);
        }
    }

    async clearState(): Promise<void> {
        this.cache = null;
        await chrome.storage.local.remove(STORAGE_KEY);
    }

    // UI/Legacy Helper
    async getState(): Promise<AppState | null> {
        const local = await this.getLocalState();
        return local ? local.serverState : null;
    }
}

export const storageService = new DebouncedStorage();
