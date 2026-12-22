/**
 * FIX #27: Integration tests - intent queue flow with mocked storage
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { LocalState, Mutation } from '../../src/shared/models/types';

// Mock storage before importing intentQueue
const mockState: LocalState = {
    version: 1,
    serverState: { workspaces: {}, groups: {}, tabs: {} },
    pendingIntents: [],
    lastSyncTimestamp: 0,
};

const mockStorage = {
    getLocalState: vi.fn().mockImplementation(() =>
        Promise.resolve({
            ...mockState,
            pendingIntents: [...mockState.pendingIntents],
            serverState: { ...mockState.serverState },
        })
    ),
    saveLocalState: vi.fn().mockImplementation((state: LocalState) => {
        mockState.serverState = state.serverState;
        mockState.pendingIntents = state.pendingIntents;
        mockState.lastSyncTimestamp = state.lastSyncTimestamp;
        return Promise.resolve();
    }),
};

vi.mock('../../src/shared/storage', () => ({
    storageService: mockStorage,
}));

describe('Intent queue flow (integration)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockState.pendingIntents = [];
        mockState.serverState = { workspaces: {}, groups: {}, tabs: {} };
        mockState.lastSyncTimestamp = 0;
    });

    it('add then getPending returns the mutation', async () => {
        const { intentQueue } = await import('../../src/background/sync/intentQueue');
        const mutation: Mutation = {
            type: 'ADD_TAB',
            entityId: 'tab-1',
            version: 0,
            timestamp: Date.now(),
            payload: { id: 'tab-1', groupId: 'g1', title: 'Test', url: 'https://example.com', chromeTabId: 1, createdAt: Date.now() },
        };
        const intent = await intentQueue.add(mutation);
        expect(intent.id).toBeDefined();
        expect(intent.mutation).toEqual(expect.objectContaining({ type: 'ADD_TAB', entityId: 'tab-1' }));

        const pending = await intentQueue.getPending();
        expect(pending.length).toBe(1);
        expect(pending[0].mutation.entityId).toBe('tab-1');
        expect(mockStorage.saveLocalState).toHaveBeenCalled();
    });

    it('cleanup removes stale intents', async () => {
        const { intentQueue } = await import('../../src/background/sync/intentQueue');
        const oldMutation: Mutation = {
            type: 'ADD_TAB',
            entityId: 'old',
            version: 0,
            timestamp: Date.now() - 31 * 24 * 60 * 60 * 1000,
            payload: { id: 'old', groupId: 'g1', title: 'Old', url: 'https://old.com', chromeTabId: 1, createdAt: Date.now() - 31 * 24 * 60 * 60 * 1000 },
        };
        await intentQueue.add(oldMutation);
        if (mockState.pendingIntents[0]) {
            mockState.pendingIntents[0].createdAt = Date.now() - 31 * 24 * 60 * 60 * 1000;
        }

        await intentQueue.cleanup();
        const pending = await intentQueue.getPending();
        expect(pending.length).toBe(0);
    });
});
