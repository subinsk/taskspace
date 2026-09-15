import { intentQueue } from './intentQueue';
import { storageService } from '../../shared/storage';
import { type Intent, type DomainState, type Mutation } from '../../shared/models/types';
import { MessageType } from '../../shared/messages/types';
import { ApiClient } from '../api/client';
import { telemetry } from '../../shared/telemetry';

export class SyncManager {
    static instance: SyncManager;

    private isSyncing = false;
    private periodicSyncTimer: ReturnType<typeof setTimeout> | null = null;
    
    // FIX #10: Debounce broadcasts to reduce overhead
    private broadcastTimer: ReturnType<typeof setTimeout> | null = null;
    private readonly BROADCAST_DEBOUNCE_MS = 100;

    static getInstance(): SyncManager {
        if (!SyncManager.instance) {
            SyncManager.instance = new SyncManager();
        }
        return SyncManager.instance;
    }

    async init() {
        console.log('SyncManager initializing...');
        await storageService.init();

        // FIX #6-7: Pull changes from server first (multi-device sync)
        console.log('[SYNC] Pulling changes from server...');
        await this.pullChangesFromServer();

        // Then push local changes
        console.log('[SYNC] Initial sync on extension startup...');
        await this.processQueue();

        // Start adaptive periodic batch sync
        this.startPeriodicSync();
    }

    // FIX #9: Adaptive polling based on queue size
    private startPeriodicSync() {
        if (this.periodicSyncTimer) {
            clearTimeout(this.periodicSyncTimer);
        }

        console.log(`[SYNC] Starting adaptive periodic batch sync`);
        
        const adaptiveSync = async () => {
            try {
                const intents = await intentQueue.getPending();
                
                // Adjust interval based on queue size
                let interval: number;
                if (intents.length === 0) {
                    interval = 30000; // 30s if idle
                } else if (intents.length > 10) {
                    interval = 2000; // 2s if backlog
                } else {
                    interval = 5000; // 5s normal
                }
                
                if (intents.length > 0) {
                    await this.processQueue();
                }
                
                // Schedule next sync with adaptive interval
                this.periodicSyncTimer = setTimeout(adaptiveSync, interval);
            } catch (err) {
                console.error('[SYNC] Periodic sync failed:', err);
                // Retry after 10s on error
                this.periodicSyncTimer = setTimeout(adaptiveSync, 10000);
            }
        };
        
        adaptiveSync();
    }

    stopPeriodicSync() {
        if (this.periodicSyncTimer) {
            clearTimeout(this.periodicSyncTimer);
            this.periodicSyncTimer = null;
            console.log('[SYNC] Periodic sync stopped');
        }
    }

    // Returns Server State + Optimistic Intents applied
    async getDerivedState(): Promise<DomainState> {
        const local = await storageService.getLocalState();
        if (!local) return { workspaces: {}, groups: {}, tabs: {} };

        // FIX #2: Use structuredClone instead of JSON.parse/stringify
        // (faster, preserves undefined, handles more types)
        const derived = structuredClone(local.serverState);

        // Apply pending intents
        for (const intent of local.pendingIntents) {
            this.applyMutationToState(derived, intent.mutation);
        }

        return derived;
    }

    // Helper to apply mutation to a state object (Reducer logic)
    private applyMutationToState(state: DomainState, mutation: Mutation) {
        switch (mutation.type) {
            case 'CREATE_WORKSPACE':
                if (mutation.payload?.id) {
                    state.workspaces[mutation.payload.id] = {
                        id: mutation.payload.id,
                        title: mutation.payload.title ?? 'Untitled',
                        order: mutation.payload.order ?? 0,
                        createdAt: mutation.timestamp ?? Date.now(),
                        icon: mutation.payload.icon,
                    };
                }
                break;
            case 'CREATE_GROUP':
                if (mutation.payload?.id) {
                    state.groups[mutation.payload.id] = {
                        id: mutation.payload.id,
                        workspaceId: mutation.payload.workspaceId ?? '',
                        title: mutation.payload.title ?? 'New Group',
                        order: mutation.payload.order ?? 0,
                        createdAt: mutation.timestamp ?? Date.now(),
                        color: mutation.payload.color,
                    };
                }
                break;
            case 'ADD_TAB': {
                const p = mutation.payload;
                if (p?.id && typeof p.groupId === 'string') {
                    state.tabs[p.id] = {
                        id: p.id,
                        chromeTabId: typeof p.chromeTabId === 'number' ? p.chromeTabId : 0,
                        title: p.title ?? 'New Tab',
                        url: p.url ?? '',
                        favIconUrl: p.favIconUrl ?? undefined,
                        groupId: p.groupId,
                        createdAt: typeof p.createdAt === 'number' ? p.createdAt : Date.now(),
                        version: 1,
                    };
                }
                break;
            }
            case 'UPDATE_TAB': {
                const existing = state.tabs[mutation.entityId];
                if (existing && mutation.payload) {
                    const p = mutation.payload;
                    state.tabs[mutation.entityId] = {
                        ...existing,
                        ...(p.title != null && { title: p.title }),
                        ...(p.url != null && { url: p.url }),
                        ...(p.favIconUrl !== undefined && { favIconUrl: p.favIconUrl ?? undefined }),
                        // Note: chromeTabId removed - it's local-only, updated via updateLocalTabField()
                    };
                }
                break;
            }
            case 'REMOVE_TAB':
                delete state.tabs[mutation.entityId];
                break;
            default:
                break;
        }
    }

    async processQueue() {
        if (this.isSyncing) return;
        this.isSyncing = true;

        try {
            const intents = await intentQueue.getPending();
            if (intents.length === 0) {
                // No pending changes - skip this batch
                return;
            }

            if (!navigator.onLine) {
                console.log('[SYNC] Offline. Skipping batch sync.');
                return;
            }

            console.log(`[SYNC] 📦 Batch syncing ${intents.length} pending changes to DB...`);

            // Process one by one (FIFO) to ensure order
            for (const intent of intents) {
                try {
                    const syncResult = await this.syncIntent(intent);
                    telemetry.track('sync_success', { intentId: intent.id, type: intent.mutation.type });
                    // Apply mutation to serverState and remove intent in one write so tabs/groups persist locally
                    const state = await storageService.getLocalState();
                    if (state) {
                        this.applyMutationToState(state.serverState, intent.mutation);
                        // Update version in serverState using the confirmed server version
                        if (syncResult?.newVersion != null) {
                            const entityId = intent.mutation.entityId;
                            if (state.serverState.tabs[entityId]) {
                                state.serverState.tabs[entityId].version = syncResult.newVersion;
                            }
                        }
                        await storageService.saveLocalState({
                            ...state,
                            serverState: state.serverState,
                            pendingIntents: state.pendingIntents.filter((i) => i.id !== intent.id),
                        });
                    } else {
                        await intentQueue.remove(intent.id);
                    }
                } catch (err: any) {
                    const isConflict = err?.message?.includes('409') || err?.statusCode === 409;
                    telemetry.track(isConflict ? 'sync_conflict' : 'sync_failure', { intentId: intent.id, type: intent.mutation.type });
                    console.error('Failed to sync intent:', intent.id, err);

                    // 409 = version conflict / entity gone on server. Retrying with the same stale
                    // version will never succeed, so drop the intent immediately to stop the loop.
                    // Other errors: bump retry count and drop after MAX_RETRIES so we don't retry forever.
                    const state = await storageService.getLocalState();
                    if (state) {
                        const MAX_RETRIES = 3;
                        const updated = state.pendingIntents
                            .map((i) => (i.id === intent.id ? { ...i, retries: i.retries + 1 } : i))
                            .filter((i) => {
                                if (i.id !== intent.id) return true;
                                if (isConflict) {
                                    console.warn(`[SYNC] Dropping conflicted intent ${i.id} (409 — server state diverged)`);
                                    return false;
                                }
                                if (i.retries >= MAX_RETRIES) {
                                    console.warn(`[SYNC] Dropping intent ${i.id} after ${i.retries} retries`);
                                    return false;
                                }
                                return true;
                            });
                        await storageService.saveLocalState({ ...state, pendingIntents: updated });
                    }
                    break;
                }
            }
        } finally {
            this.isSyncing = false;
        }
    }

    async handleLocalMutation(mutation: Mutation): Promise<void> {
        console.log('[SYNC] Handling local mutation:', mutation.type, '(queued for next batch sync)');

        // 1. Add to Queue (Persists to storage locally)
        await intentQueue.add(mutation);

        // 2. NO IMMEDIATE SYNC - will be synced in next periodic batch (every 5s)
        // This dramatically reduces DB load!

        // 3. FIX #10: Schedule debounced broadcast (reduces overhead)
        this.scheduleBroadcast();
    }

    // FIX #10: Debounce state broadcasts to reduce CPU/memory overhead
    private scheduleBroadcast() {
        if (this.broadcastTimer) {
            clearTimeout(this.broadcastTimer);
        }
        
        this.broadcastTimer = setTimeout(() => {
            this.broadcast();
            this.broadcastTimer = null;
        }, this.BROADCAST_DEBOUNCE_MS);
    }

    private async broadcast() {
        try {
            const newState = await this.getDerivedState();
            chrome.runtime.sendMessage({
                type: MessageType.STATE_UPDATED,
                payload: newState
            }).catch(() => {
                // Ignore error if no listeners
            });
        } catch (e) {
            console.error('[SYNC] Failed to broadcast state update:', e);
        }
    }

    /**
     * Force immediate sync (use sparingly - only for critical operations like group changes)
     */
    async forceSyncNow(): Promise<void> {
        console.log('[SYNC] Force sync requested (critical operation)');
        await this.processQueue();
    }

    private async syncIntent(intent: Intent): Promise<{ entityId: string; newVersion?: number } | null> {
        console.log('Syncing intent to backend:', intent.mutation.type);

        try {
            const result = await ApiClient.syncMutations([intent.mutation]);
            console.log('Sync success:', result);
            return result.results?.[0] ?? null;
        } catch (error) {
            console.error('Network error during sync:', error);
            throw error;
        }
    }

    /**
     * Update local-only fields (like chromeTabId) without creating mutations.
     * These fields are not synced to the backend - they're runtime-only.
     * 
     * CRITICAL: This immediately flushes to storage to prevent stale reads!
     */
    async updateLocalTabField(tabId: string, field: 'chromeTabId', value: number): Promise<void> {
        const local = await storageService.getLocalState();
        if (!local || !local.serverState.tabs[tabId]) {
            console.warn(`Cannot update local field - tab ${tabId} not found`);
            return;
        }

        // Update in local state directly (no mutation, no sync)
        local.serverState.tabs[tabId][field] = value;
        await storageService.saveLocalState(local);
        
        // CRITICAL: Flush immediately to prevent stale reads causing duplicate tabs!
        await storageService.flush();
        
        console.log(`[LOCAL_UPDATE] Updated ${field} for tab ${tabId} to ${value} (flushed immediately)`);
    }

    // FIX #6-7: Pull changes from server for multi-device sync
    private async pullChangesFromServer(): Promise<void> {
        try {
            const local = await storageService.getLocalState();
            if (!local) return;

            const since = local.lastSyncTimestamp || 0;
            console.log(`[SYNC] Pulling server changes since ${new Date(since).toISOString()}`);

            const response = await ApiClient.pullDelta(since);
            if (!response) {
                console.log('[SYNC] No server changes to pull');
                return;
            }

            // Merge server changes into local state
            const newState = { ...local };
            
            // Merge workspaces
            response.changes.workspaces.forEach((ws: any) => {
                // workspaces/groups/tabs don't have created_at in schema; use updated_at as fallback
                const ts = ws.updated_at ? new Date(ws.updated_at).getTime() : Date.now();
                newState.serverState.workspaces[ws.id] = {
                    id: ws.id,
                    title: ws.title,
                    order: ws.order_index,
                    createdAt: ts,
                    icon: ws.icon || undefined,
                };
            });

            // Merge groups
            response.changes.groups.forEach((group: any) => {
                const ts = group.updated_at ? new Date(group.updated_at).getTime() : Date.now();
                newState.serverState.groups[group.id] = {
                    id: group.id,
                    workspaceId: group.workspace_id,
                    title: group.title,
                    order: group.order_index,
                    createdAt: ts,
                    color: group.color || undefined,
                };
            });

            // Merge tabs (set chromeTabId to 0 - will be assigned when reopened)
            response.changes.tabs.forEach((tab: any) => {
                const ts = tab.updated_at ? new Date(tab.updated_at).getTime() : Date.now();
                // Preserve existing chromeTabId if the tab is already open locally
                const existing = newState.serverState.tabs[tab.id];
                newState.serverState.tabs[tab.id] = {
                    id: tab.id,
                    chromeTabId: existing?.chromeTabId ?? 0,
                    title: tab.title,
                    url: tab.url,
                    favIconUrl: tab.favicon || undefined,
                    groupId: tab.group_id,
                    createdAt: ts,
                    version: tab.version ?? 1,
                };
            });

            newState.lastSyncTimestamp = response.timestamp;
            await storageService.saveLocalState(newState);
            
            console.log(`[SYNC] ✅ Pulled ${response.changes.tabs.length} tabs, ${response.changes.groups.length} groups, ${response.changes.workspaces.length} workspaces`);
        } catch (error) {
            console.error('[SYNC] Pull from server failed:', error);
            // Don't throw - continue with local state
        }
    }
}
