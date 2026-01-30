import { MessageType } from '../shared/messages/types';
// import { storageService } from '../shared/storage';
// import { intentQueue } from './sync/intentQueue';

let activeSubGroupId: string | null = null;

export const tabTracker = {
    init() {
        chrome.tabs.onCreated.addListener(this.handleTabCreated);

        // Listen for internal focus events to track "Active Context"
        chrome.runtime.onMessage.addListener((message) => {
            if (message.type === MessageType.FOCUS_SUBGROUP) {
                activeSubGroupId = message.payload.subGroupId;
                console.log('Active SubGroup set to:', activeSubGroupId);
            }
        });
    },

    async handleTabCreated(tab: chrome.tabs.Tab) {
        if (!activeSubGroupId || !tab.id) return;

        console.log('New tab created in active context:', tab.id, activeSubGroupId);

        // Dispatch ADD_TAB mutation
        // We create the mutation directly here. 
        // ideally SyncManager handleLocalMutation is used, but we are in background.
        // We can use SyncManager singleton.

        // Import dynamically to avoid circular dep if needed, or use SyncManager instance
        const { SyncManager } = await import('./sync/syncManager');

        if (tab.id) {
            const mutation = {
                type: 'ADD_TAB' as const,
                entityId: crypto.randomUUID(),
                version: 0,
                timestamp: Date.now(),
                payload: {
                    id: crypto.randomUUID(),
                    chromeTabId: tab.id,
                    title: tab.title || 'New Tab',
                    url: tab.url || '',
                    subGroupId: activeSubGroupId,
                    createdAt: Date.now()
                }
            };

            await SyncManager.getInstance().handleLocalMutation(mutation);
        }
    }
};
