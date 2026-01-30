import type { Intent, LocalState, Mutation } from '../../shared/models/types';
import { storageService } from '../../shared/storage';

const generateUUID = () => crypto.randomUUID();

export const intentQueue = {
    async add(mutation: Mutation): Promise<Intent> {
        const state = await storageService.getLocalState();
        if (!state) throw new Error('State not initialized');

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

        await storageService.saveLocalState(newState);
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

    async markSyncing(intentId: string): Promise<void> {
        // Optimistic update status if needed
        console.log('Marking intent as syncing:', intentId);
    }
};
