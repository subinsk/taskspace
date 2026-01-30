import type { LocalState, AppState } from '../models/types';
import { CONFIG } from '../constants';

const STORAGE_KEY = CONFIG.STORAGE_KEYS.LOCAL_STATE;

// Initial Empty State
const INITIAL_STATE: LocalState = {
    serverState: {
        workspaces: {},
        groups: {},
        subGroups: {},
        tabs: {},
    },
    pendingIntents: [],
    lastSyncTimestamp: 0,
};

class DebouncedStorage {
    private cache: LocalState | null = null;
    private writeTimer: ReturnType<typeof setTimeout> | null = null;
    private readonly DEBOUNCE_MS = CONFIG.SYNC.DEBOUNCE_MS;

    async init(): Promise<LocalState> {
        const result = await chrome.storage.local.get(STORAGE_KEY);
        this.cache = (result[STORAGE_KEY] as LocalState) || INITIAL_STATE;

        // If it was null, ensure we persist the initial state eventually
        if (!result[STORAGE_KEY]) {
            this.saveLocalState(INITIAL_STATE);
        }

        return this.cache;
    }

    async getLocalState(): Promise<LocalState | null> {
        if (this.cache) return this.cache;
        return this.init();
    }

    async saveLocalState(state: LocalState): Promise<void> {
        // Update cache immediately (Write-Through)
        this.cache = state;

        // Debounce persistence
        if (this.writeTimer) {
            clearTimeout(this.writeTimer);
        }

        this.writeTimer = setTimeout(() => {
            this.persist();
        }, this.DEBOUNCE_MS);
    }

    private async persist() {
        if (!this.cache) return;
        try {
            await chrome.storage.local.set({ [STORAGE_KEY]: this.cache });
            this.writeTimer = null;
            // console.debug('State persisted to storage');
        } catch (err) {
            console.error('Failed to persist state:', err);
        }
    }

    // Force flush (useful for critical intents if needed)
    async flush(): Promise<void> {
        if (this.writeTimer) {
            clearTimeout(this.writeTimer);
            await this.persist();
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
