import { intentQueue } from './intentQueue';
import { storageService } from '../../shared/storage';
import { type Intent, type DomainState, type Mutation } from '../../shared/models/types';
import { MessageType } from '../../shared/messages/types';
import { ApiClient } from '../api/client';

export class SyncManager {
    static instance: SyncManager;

    private isSyncing = false;

    static getInstance(): SyncManager {
        if (!SyncManager.instance) {
            SyncManager.instance = new SyncManager();
        }
        return SyncManager.instance;
    }

    async init() {
        console.log('SyncManager initializing...');
        await storageService.init();

        // Setup listeners if needed (e.g. online/offline)
        // Service Worker might not have 'window', but navigator.onLine exists
        // We can check connection

        await this.processQueue();
    }

    // Returns Server State + Optimistic Intents applied
    async getDerivedState(): Promise<DomainState> {
        const local = await storageService.getLocalState();
        if (!local) return { workspaces: {}, groups: {}, subGroups: {}, tabs: {} };

        // Deep copy server state to start
        const derived = JSON.parse(JSON.stringify(local.serverState));

        // Apply pending intents
        for (const intent of local.pendingIntents) {
            this.applyMutationToState(derived, intent.mutation);
        }

        return derived;
    }

    // Helper to apply mutation to a state object (Reducer logic)
    private applyMutationToState(state: DomainState, mutation: Mutation) {
        // Simplified Reducer for key actions
        // correctness: handles basic creates/updates. 
        // In production, this would be a robust reducer shared with frontend/backend
        switch (mutation.type) {
            case 'CREATE_WORKSPACE':
                if (mutation.payload?.id) {
                    state.workspaces[mutation.payload.id] = mutation.payload;
                }
                break;
            // ... Implement other cases ...
        }
    }

    async processQueue() {
        if (this.isSyncing) return;
        this.isSyncing = true;

        try {
            const intents = await intentQueue.getPending();
            if (intents.length === 0) return;

            if (!navigator.onLine) {
                console.log('Offline. Pausing sync.');
                return;
            }

            console.log(`Processing ${intents.length} pending intents...`);

            // Process one by one (FIFO) to ensure order
            for (const intent of intents) {
                try {
                    await this.syncIntent(intent);
                    await intentQueue.remove(intent.id);
                } catch (err) {
                    console.error('Failed to sync intent:', intent.id, err);
                    // Stop processing on error to preserve order
                    break;
                }
            }
        } finally {
            this.isSyncing = false;
        }
    }

    async handleLocalMutation(mutation: Mutation): Promise<void> {
        console.log('Handling local mutation:', mutation);

        // 1. Add to Queue (Persists to storage and returns Intent)
        await intentQueue.add(mutation);

        // 2. Trigger Sync (Async)
        this.processQueue().catch(err => console.error('Sync failed:', err));

        // 3. Broadcast State Update
        try {
            const newState = await this.getDerivedState();
            chrome.runtime.sendMessage({
                type: MessageType.STATE_UPDATED,
                payload: newState
            }).catch(() => {
                // Ignore error if no listeners (popup closed)
            });
        } catch (e) {
            console.error('Failed to broadcast state update:', e);
        }
    }

    private async syncIntent(intent: Intent): Promise<void> {
        console.log('Syncing intent to backend:', intent.mutation.type);

        try {
            // Check if we need to wrap in array
            const result = await ApiClient.syncMutations([intent.mutation]);
            console.log('Sync success:', result);
        } catch (error) {
            console.error('Network error during sync:', error);
            throw error;
        }
    }
}
