import type { Intent, LocalState, Mutation } from '../../shared/models/types';
import { storageService } from '../../shared/storage';
import { CONFIG } from '../../shared/constants';

const generateUUID = () => crypto.randomUUID();

// FIX #5: Intent queue limits and cleanup
const MAX_QUEUE_SIZE = 1000;
const MAX_INTENT_AGE_MS = 30 * 24 * 60 * 60 * 1000; // 30 days: being offline for a while must not lose tabs
const MAX_RETRIES = CONFIG.SYNC.MAX_RETRIES;

export const intentQueue = {
    // FIX #5: Cleanup stale and failed intents
    async cleanup(): Promise<void> {
        const state = await storageService.getLocalState();
        if (!state) return;

        const now = Date.now();
        const cleaned = state.pendingIntents.filter(intent => {
            // Remove old intents
            if (now - intent.createdAt > MAX_INTENT_AGE_MS) {
                console.warn(`[INTENT_QUEUE] Removing stale intent ${intent.id} (age: ${now - intent.createdAt}ms)`);
                return false;
            }
            // Remove intents that failed too many times
            if (intent.retries >= MAX_RETRIES) {
                console.error(`[INTENT_QUEUE] Removing failed intent ${intent.id} (retries: ${intent.retries})`);
                return false;
            }
            return true;
        });

        if (cleaned.length < state.pendingIntents.length) {
            console.log(`[INTENT_QUEUE] Cleaned ${state.pendingIntents.length - cleaned.length} intents from queue`);
            await storageService.saveLocalState({
                ...state,
                pendingIntents: cleaned
            });
        }
    },

    async add(mutation: Mutation): Promise<Intent> {
        // FIX #5: Cleanup before adding
        await this.cleanup();
        
        const state = await storageService.getLocalState();
        if (!state) throw new Error('State not initialized');

        // Merge edits to the same tab: a single page load produces separate address, title and icon changes
        if (mutation.type === 'UPDATE_TAB') {
            const earlier = state.pendingIntents.filter((i) =>
                i.mutation.entityId === mutation.entityId && (i.mutation.type === 'UPDATE_TAB' || i.mutation.type === 'ADD_TAB')).at(-1);
            // Once sent, even without an answer, the server may have it and would ignore a changed resend
            if (earlier?.status === 'PENDING') {
                const merged: Intent = { ...earlier, mutation: { ...earlier.mutation, payload: { ...earlier.mutation.payload, ...mutation.payload } } };
                const pendingIntents = state.pendingIntents.map((i) => (i.id === earlier.id ? merged : i));
                await storageService.saveLocalState({ ...state, pendingIntents }, { priority: true });
                return merged;
            }
        }

        // FIX #5: Check queue size limit
        if (state.pendingIntents.length >= MAX_QUEUE_SIZE) {
            throw new Error(`Intent queue full (${MAX_QUEUE_SIZE} items). Sync required before adding more changes.`);
        }

        const id = generateUUID();
        // Inject intentId into mutation for backend idempotency
        const mutationWithId = { ...mutation, intentId: id };

        const intent: Intent = {
            id,
            mutation: mutationWithId,
            status: 'PENDING',
            retries: 0,
            createdAt: Date.now(),
        };

        const newState: LocalState = {
            ...state,
            pendingIntents: [...state.pendingIntents, intent],
        };

        // FIX #7: Immediate persist for critical intent data (bypass debounce)
        await storageService.saveLocalState(newState, { priority: true });
        return intent;
    },

    async remove(intentId: string): Promise<void> {
        const state = await storageService.getLocalState();
        if (!state) return;

        const newState: LocalState = {
            ...state,
            pendingIntents: state.pendingIntents.filter(i => i.id !== intentId),
        };

        await storageService.saveLocalState(newState);
    },

    async getPending(): Promise<Intent[]> {
        const state = await storageService.getLocalState();
        return state ? state.pendingIntents : [];
    },

    /** Record that this intent is about to be sent. */
    async markSyncing(intentId: string): Promise<void> {
        const state = await storageService.getLocalState();
        if (!state) return;
        await storageService.saveLocalState({
            ...state,
            pendingIntents: state.pendingIntents.map((i) => (i.id === intentId ? { ...i, status: 'SYNCING' as const } : i)),
        }, { priority: true });
    },
};
