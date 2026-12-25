import { intentQueue } from './intentQueue';
import { storageService } from '../../shared/storage';
import { type Intent, type DomainState, type Mutation } from '../../shared/models/types';
import { MessageType } from '../../shared/messages/types';
import { CONFIG } from '../../shared/constants';
import { ApiClient, ApiError } from '../api/client';
import { tabSession } from '../tabSession';
import { telemetry } from '../../shared/telemetry';

const SYNC_ALARM = 'taskspace_sync';

/** What to do with a change the server did not accept. */
type Outcome = 'retry-now' | 'retry-later' | 'drop';

export class SyncManager {
    static instance: SyncManager;

    private network: Promise<unknown> = Promise.resolve();
    private pushTimer: ReturnType<typeof setTimeout> | null = null;

    // FIX #10: Debounce broadcasts to reduce overhead
    private broadcastTimer: ReturnType<typeof setTimeout> | null = null;
    private readonly BROADCAST_DEBOUNCE_MS = 100;

    static getInstance(): SyncManager {
        if (!SyncManager.instance) {
            SyncManager.instance = new SyncManager();
        }
        return SyncManager.instance;
    }

    /**
     * Run every time the service worker starts. Timers die with the worker, so an alarm
     * makes sure changes queued just before it stopped still get sent.
     */
    start() {
        chrome.alarms.onAlarm.addListener((alarm) => {
            if (alarm.name === SYNC_ALARM) this.schedulePush(0);
        });
        chrome.alarms.create(SYNC_ALARM, { periodInMinutes: CONFIG.SYNC.ALARM_PERIOD_MINUTES });
        this.schedulePush(CONFIG.SYNC.DEBOUNCE_MS);
    }

    /** Send local changes, then load everything from the server. */
    async init() {
        await storageService.init();
        await this.push();
        await this.pull();
    }

    /** One server exchange at a time, so a pull can never miss a change that is mid-send. */
    private oneAtATime<T>(work: () => Promise<T>): Promise<T> {
        const run = this.network.then(work, work);
        this.network = run.catch(() => {});
        return run;
    }

    private schedulePush(delayMs: number) {
        if (this.pushTimer) clearTimeout(this.pushTimer);
        this.pushTimer = setTimeout(() => {
            this.pushTimer = null;
            this.push().catch((err) => console.error('[SYNC] Push failed:', err));
        }, delayMs);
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
                        title: p.title ?? 'New Tab',
                        url: p.url ?? '',
                        favIconUrl: p.favIconUrl ?? undefined,
                        groupId: p.groupId,
                        order: 1 + Math.max(-1, ...Object.values(state.tabs).filter((t) => t.groupId === p.groupId).map((t) => t.order)),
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

    /** Send queued changes in order. */
    async push(): Promise<void> {
        return this.oneAtATime(async () => {
            for (;;) {
                const [intent] = await intentQueue.getPending();
                if (!intent) return;

                await intentQueue.markSyncing(intent.id);
                try {
                    const { results } = await ApiClient.syncMutations([await this.withCurrentVersion(intent)]);
                    await this.confirm(intent, results?.[0]?.newVersion);
                    telemetry.track('sync_success', { intentId: intent.id, type: intent.mutation.type });
                } catch (err) {
                    const outcome = await this.handleFailure(intent, err);
                    if (outcome === 'retry-later') return;
                }
            }
        });
    }

    /** Edits are queued before earlier ones are confirmed, so the version is only known at send time. */
    private async withCurrentVersion({ mutation }: Intent): Promise<Mutation> {
        if (mutation.type !== 'UPDATE_TAB') return mutation;
        const version = (await storageService.getLocalState())?.serverState.tabs[mutation.entityId]?.version;
        return { ...mutation, version: version ?? mutation.version };
    }

    /** Move a change from the queue into the known server state. */
    private async confirm(intent: Intent, newVersion?: number): Promise<void> {
        const state = await storageService.getLocalState();
        if (!state) return;
        this.applyMutationToState(state.serverState, intent.mutation);
        const tab = state.serverState.tabs[intent.mutation.entityId];
        if (tab && newVersion != null) tab.version = newVersion;
        await storageService.saveLocalState({ ...state, pendingIntents: state.pendingIntents.filter((i) => i.id !== intent.id) }, { priority: true });
    }

    private async handleFailure(intent: Intent, err: unknown): Promise<Outcome> {
        const status = err instanceof ApiError ? err.status : 0;
        telemetry.track(status === 409 ? 'sync_conflict' : 'sync_failure', { intentId: intent.id, type: intent.mutation.type });
        console.warn(`[SYNC] ${intent.mutation.type} not accepted:`, err);

        const state = await storageService.getLocalState();
        if (!state) return 'retry-later';

        let outcome: Outcome;
        let retries = intent.retries;
        const serverVersion = err instanceof ApiError ? err.body.conflict?.version : undefined;
        if (status === 409 && serverVersion != null && retries < CONFIG.SYNC.MAX_RETRIES) {
            // Someone else changed the tab. What the browser shows now is the newest, so apply ours on top.
            const tab = state.serverState.tabs[intent.mutation.entityId];
            if (tab) tab.version = serverVersion;
            else intent.mutation.version = serverVersion;
            retries++;
            outcome = 'retry-now';
        } else if (status === 0 || status === 401 || status === 429 || status >= 500) {
            // Offline, signed out, rate limited or server down: nothing wrong with the change, so keep it
            outcome = 'retry-later';
        } else {
            outcome = 'drop'; // e.g. the tab or group no longer exists
        }

        if (outcome === 'drop') {
            console.warn(`[SYNC] Dropping ${intent.mutation.type} for ${intent.mutation.entityId}`);
            if (intent.mutation.type === 'ADD_TAB') await tabSession.unlinkSaved(intent.mutation.entityId);
        }
        await storageService.saveLocalState({
            ...state,
            pendingIntents: state.pendingIntents
                .filter((i) => outcome !== 'drop' || i.id !== intent.id)
                .map((i) => (i.id === intent.id ? { ...i, retries, mutation: { ...i.mutation, version: intent.mutation.version } } : i)),
        }, { priority: true });

        if (outcome === 'retry-later' && status !== 401) this.schedulePush(CONFIG.SYNC.RETRY_DELAY_MS);
        return outcome;
    }

    /** A change that `canWait` goes along with the next one that cannot, or by itself after a while. */
    async handleLocalMutation(mutation: Mutation, { canWait = false } = {}): Promise<void> {
        await intentQueue.add(mutation);
        if (!canWait) this.schedulePush(CONFIG.SYNC.DEBOUNCE_MS);
        else if (!this.pushTimer) this.schedulePush(CONFIG.SYNC.GATHER_MS);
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
     * Replace the local copy with everything on the server. A full copy rather than changes since last time,
     * because that is the only way to notice deletions. Returns false if the server could not be reached.
     */
    async pull(): Promise<boolean> {
        return this.oneAtATime(async () => {
            const response = await ApiClient.pullAll();
            if (!response) return false;

            // Read after the request: changes may have been queued while it ran
            const local = await storageService.getLocalState();
            if (!local) return false;

            const time = (value: string | null) => (value ? new Date(value).getTime() : Date.now());
            const serverState: DomainState = { workspaces: {}, groups: {}, tabs: {} };
            for (const ws of response.changes.workspaces) {
                serverState.workspaces[ws.id] = { id: ws.id, title: ws.title, order: ws.order_index, createdAt: time(ws.updated_at) };
            }
            for (const group of response.changes.groups) {
                serverState.groups[group.id] = {
                    id: group.id,
                    workspaceId: group.workspace_id,
                    title: group.title,
                    order: group.order_index,
                    createdAt: time(group.updated_at),
                };
            }
            for (const tab of response.changes.tabs) {
                serverState.tabs[tab.id] = {
                    id: tab.id,
                    title: tab.title,
                    url: tab.url,
                    favIconUrl: tab.favicon || undefined,
                    groupId: tab.group_id,
                    order: tab.order_index ?? 0,
                    createdAt: time(tab.updated_at),
                    version: tab.version ?? 1,
                };
            }
            await storageService.saveLocalState({ ...local, serverState, lastSyncTimestamp: response.timestamp }, { priority: true });
            return true;
        });
    }
}
