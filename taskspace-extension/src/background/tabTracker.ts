import { MessageType } from '../shared/messages/types';
import { errorLogger } from '../shared/errorLogger';
import { validateUrl, sanitizeTitle } from '../shared/utils/sanitize';
import { tabTrackerState } from './tabTrackerState';
import { telemetry } from '../shared/telemetry';

const CHROME_TAB_MAP_KEY = 'taskspace_chromeTabId_to_tabId';
const TASKSPACE_ORIGINS = ['http://localhost:3000', 'https://taskspace.com'];

async function getChromeTabMap(): Promise<Record<number, string>> {
    const out = await chrome.storage.local.get(CHROME_TAB_MAP_KEY);
    return (out[CHROME_TAB_MAP_KEY] ?? {}) as Record<number, string>;
}

async function setChromeTabMapping(chromeTabId: number, tabId: string): Promise<void> {
    return tabTrackerState.enqueueMappingWrite(async () => {
        const map = await getChromeTabMap();
        map[chromeTabId] = tabId;
        await chrome.storage.local.set({ [CHROME_TAB_MAP_KEY]: map });
    });
}

async function removeChromeTabMapping(chromeTabId: number): Promise<void> {
    return tabTrackerState.enqueueMappingWrite(async () => {
        const map = await getChromeTabMap();
        delete map[chromeTabId];
        await chrome.storage.local.set({ [CHROME_TAB_MAP_KEY]: map });
    });
}

function isTaskSpaceTabUrl(url: string | undefined): boolean {
    if (!url) return false;
    try {
        const origin = new URL(url).origin;
        return TASKSPACE_ORIGINS.some((o) => origin === o || url.startsWith(o + '/'));
    } catch {
        return false;
    }
}

export const tabTracker = {
    reconciliationInterval: null as ReturnType<typeof setInterval> | null,
    _initialized: false,

    // Stable bound references used as listener handles (fixes #11: unbound methods)
    _onTabCreated: null as ((tab: chrome.tabs.Tab) => void) | null,
    _onTabUpdated: null as ((id: number, info: chrome.tabs.OnUpdatedInfo, tab: chrome.tabs.Tab) => void) | null,
    _onTabRemoved: null as ((id: number, info: chrome.tabs.OnRemovedInfo) => void) | null,

    init() {
        // Guard: only register listeners once (fixes #7: duplicate registrations)
        if (this._initialized) {
            console.log('[TAB_TRACKER] Already initialized, skipping duplicate init()');
            return;
        }
        this._initialized = true;

        // Bind handlers so `this` is correct and references are stable for deduplication
        this._onTabCreated = (tab) => this.handleTabCreated(tab);
        this._onTabUpdated = (id, info, tab) => this.handleTabUpdated(id, info, tab);
        this._onTabRemoved = (id) => this.handleTabRemoved(id);

        chrome.tabs.onCreated.addListener(this._onTabCreated);
        chrome.tabs.onUpdated.addListener(this._onTabUpdated);
        chrome.tabs.onRemoved.addListener(this._onTabRemoved);

        chrome.runtime.onMessage.addListener((message) => {
            // FOCUS_GROUP: full close/reopen — still update activeGroupId here so new tabs go to the right group
            // SET_ACTIVE_GROUP: lightweight navigation update — only update activeGroupId
            if (message.type === MessageType.FOCUS_GROUP || message.type === MessageType.SET_ACTIVE_GROUP) {
                const newGroupId = message.payload?.groupId ?? null;
                if (newGroupId !== tabTrackerState.lastLoggedGroupId) {
                    tabTrackerState.setActiveGroupId(newGroupId);
                    tabTrackerState.setLastLoggedGroupId(newGroupId);
                    console.log('Active Group set to:', tabTrackerState.activeGroupId);
                    if (newGroupId && message.type === MessageType.SET_ACTIVE_GROUP) {
                        this.adoptCurrentTab(newGroupId).catch(err =>
                            console.error('Failed to adopt current tab:', err)
                        );
                        this.adoptUnmappedTabsInWindow(newGroupId).catch(err =>
                            console.error('Failed to adopt unmapped tabs:', err)
                        );
                    }
                } else {
                    tabTrackerState.setActiveGroupId(newGroupId);
                }
            }
        });

        // Start periodic tab reconciliation (every 30 seconds)
        this.startReconciliation();
    },

    startReconciliation() {
        // Clear any existing interval
        if (this.reconciliationInterval) {
            clearInterval(this.reconciliationInterval);
        }

        // Run immediately on startup
        this.reconcileTabs().catch(err => console.error('Tab reconciliation failed:', err));

        // Then run every 30 seconds
        this.reconciliationInterval = setInterval(() => {
            this.reconcileTabs().catch(err => console.error('Tab reconciliation failed:', err));
        }, 30000);
    },

    async reconcileTabs() {
        try {
            // Get all current Chrome tabs
            const currentTabs = await chrome.tabs.query({});
            const currentTabIds = new Set(currentTabs.map(tab => tab.id).filter(id => id != null));

            // Get stored tab mappings
            const storedMap = await getChromeTabMap();
            const storedTabIds = Object.keys(storedMap).map(id => parseInt(id, 10));

            // Find tabs that are in storage but no longer exist in browser
            const orphanedTabIds = storedTabIds.filter(id => !currentTabIds.has(id));

            if (orphanedTabIds.length > 0) {
                console.log(`Reconciliation: Cleaning ${orphanedTabIds.length} orphaned mapping(s)`);
                
                // ONLY clean up orphaned mappings - DON'T delete from database!
                // In Workona-style architecture, tabs are intentionally closed and kept in DB
                for (const chromeTabId of orphanedTabIds) {
                    await removeChromeTabMapping(chromeTabId);
                    console.log(`[RECONCILIATION] Cleaned orphaned mapping: ${chromeTabId}`);
                }
            }
        } catch (error) {
            // FIX #17: Use error logger
            errorLogger.log(error as Error, { context: 'tab_reconciliation' });
        }
    },

    async handleTabCreated(tab: chrome.tabs.Tab, options: { skipOpenerCheck?: boolean } = {}) {
        console.log(`[TAB_TRACKER] handleTabCreated START - chromeTabId: ${tab.id}, url: ${tab.url}, title: "${tab.title}"`);
        console.log(`[TAB_TRACKER] State - activeGroupId: ${tabTrackerState.activeGroupId}, isReopeningInProgress: ${tabTrackerState.isReopeningInProgress}`);

        if (!tabTrackerState.activeGroupId || !tab.id) {
            console.log(`[TAB_TRACKER] SKIP - No active group or tab ID`);
            return;
        }

        // The TaskSpace UI tab itself must never be tracked into a group — it's the control surface.
        if (isTaskSpaceTabUrl(tab.url) || tab.pinned) {
            console.log(`[TAB_TRACKER] SKIP - TaskSpace tab or pinned tab: ${tab.id}`);
            return;
        }

        if (tabTrackerState.isReopeningInProgress) {
            console.log(`[TAB_TRACKER] ✅ SKIP - Tab created during reopening phase: ${tab.id}`);
            return;
        }

        if (tabTrackerState.isTabBeingReopened(tab.id)) {
            console.log(`[TAB_TRACKER] ✅ SKIP - Tab in reopening set: ${tab.id}`);
            tabTrackerState.removeFromReopening(tab.id);
            return;
        }

        // Check if already tracked
        const map = await getChromeTabMap();
        if (map[tab.id]) {
            console.log(`[TAB_TRACKER] ⚠️ Tab already tracked in storage: ${tab.id} -> ${map[tab.id]}`);
        }

        // Don't add tabs opened from TaskSpace when user clicked a saved tab link (new tab already has URL = duplicate).
        // Do add when user did Ctrl+T from TaskSpace then typed URL (tab starts as about:blank).
        // skipOpenerCheck=true: called from handleTabUpdated retry path — we already know the tab
        // started blank (else it would have been handled in the first handleTabCreated call), so
        // even if the opener is TaskSpace this is a Ctrl+T → typed-URL case, not a link-click.
        if (tab.openerTabId && !options.skipOpenerCheck) {
            try {
                const opener = await chrome.tabs.get(tab.openerTabId);
                if (isTaskSpaceTabUrl(opener.url)) {
                    const url = tab.url ?? '';
                    const isLinkOpen = url && url !== 'about:blank' && !url.startsWith('chrome://');
                    if (isLinkOpen) {
                        console.log(`[TAB_TRACKER] SKIP - Tab opened from TaskSpace (link): ${tab.id}`);
                        return;
                    }
                }
            } catch (error) {
                // FIX #17: Log error instead of silent failure
                errorLogger.log(error as Error, { context: 'tab_opener_check', chromeTabId: tab.id });
            }
        }

        const { SyncManager } = await import('./sync/syncManager');

        const state = await SyncManager.getInstance().getDerivedState();
        const activeGroupId = tabTrackerState.activeGroupId;
        if (!activeGroupId || !state.groups[activeGroupId]) {
            console.warn(`[TAB_TRACKER] SKIP - Group does not exist: ${activeGroupId}, clearing stale activeGroupId`);
            // Clear stale activeGroupId so subsequent tabs don't keep hitting this error
            tabTrackerState.setActiveGroupId(null);
            tabTrackerState.setLastLoggedGroupId(null);
            return;
        }

        // FIX #20 & #12: Sanitize and validate inputs
        const validatedUrl = validateUrl(tab.url);
        if (!validatedUrl) {
            console.log(`[TAB_TRACKER] SKIP - Invalid URL: ${tab.url}`);
            return;
        }

        console.log(`[TAB_TRACKER] ✅ ADDING NEW TAB - chromeTabId: ${tab.id}, groupId: ${activeGroupId}`);

        const entityId = crypto.randomUUID();

        const mutation = {
            type: 'ADD_TAB' as const,
            entityId,
            version: 0,
            timestamp: Date.now(),
            payload: {
                id: entityId,
                chromeTabId: tab.id,
                title: sanitizeTitle(tab.title),
                url: validatedUrl,
                groupId: activeGroupId,
                createdAt: Date.now()
            }
        };

        console.log(`[TAB_TRACKER] Creating ADD_TAB mutation - entityId: ${entityId}, chromeTabId: ${tab.id}`);
        await SyncManager.getInstance().handleLocalMutation(mutation);
        await setChromeTabMapping(tab.id, entityId);
        telemetry.track('tab_added', { groupId: activeGroupId });
        console.log(`[TAB_TRACKER] ✅ Tab mapping stored: ${tab.id} -> ${entityId}`);
    },

    async handleTabUpdated(chromeTabId: number, changeInfo: { title?: string; url?: string; favIconUrl?: string }, tab: chrome.tabs.Tab) {
        const hasRelevantChange = changeInfo.title != null || changeInfo.url != null || changeInfo.favIconUrl != null;
        if (!hasRelevantChange) return;
        console.log(`[TAB_TRACKER] handleTabUpdated - chromeTabId: ${chromeTabId}, changeInfo:`, changeInfo, `tab.url: ${tab.url}`);

        const map = await getChromeTabMap();
        const tabId = map[chromeTabId];
        if (!tabId) {
            // Tab was created without a valid URL (e.g. Ctrl+T → chrome://newtab/),
            // so handleTabCreated skipped it. Now that the URL is set, retry adding.
            const validated = validateUrl(tab.url);
            console.log(`[TAB_TRACKER] No mapping for ${chromeTabId}. changeInfo.url=${changeInfo.url}, activeGroupId=${tabTrackerState.activeGroupId}, validatedUrl=${validated}`);
            if (changeInfo.url && tabTrackerState.activeGroupId && validated) {
                console.log(`[TAB_TRACKER] Untracked tab got a valid URL, retrying handleTabCreated: ${chromeTabId}`);
                await this.handleTabCreated(tab, { skipOpenerCheck: true });
            }
            return;
        }

        const { SyncManager } = await import('./sync/syncManager');
        let title = tab.title;
        let url = tab.url;
        let favIconUrl = tab.favIconUrl;
        if (title === undefined || url === undefined) {
            try {
                const full = await chrome.tabs.get(chromeTabId);
                title = full.title ?? title;
                url = full.url ?? url;
                favIconUrl = full.favIconUrl ?? favIconUrl;
            } catch (error) {
                // FIX #17: Log error instead of silent failure
                errorLogger.log(error as Error, { context: 'tab_update_get_full', chromeTabId });
                return;
            }
        }

        // Read the current server version for this tab from local state
        const derivedState = await SyncManager.getInstance().getDerivedState();
        const currentVersion = derivedState.tabs[tabId]?.version ?? 1;

        // FIX #20 & #12: Sanitize inputs; use current server version (not hardcoded 1)
        const mutation = {
            type: 'UPDATE_TAB' as const,
            entityId: tabId,
            version: currentVersion,
            timestamp: Date.now(),
            payload: {
                title: sanitizeTitle(title),
                url: validateUrl(url) || url || '',
                favIconUrl: favIconUrl ?? null
            }
        };
        await SyncManager.getInstance().handleLocalMutation(mutation);
        telemetry.track('tab_updated', { entityId: tabId });
    },

    async handleTabRemoved(chromeTabId: number) {
        console.log(`[TAB_TRACKER] handleTabRemoved - chromeTabId: ${chromeTabId}`);

        const map = await getChromeTabMap();
        let tabId = map[chromeTabId];
        console.log(`[TAB_TRACKER] Tab mapping - chromeTabId: ${chromeTabId} -> entityId: ${tabId || 'NOT_FOUND'}`);

        // Fallback: if not in the map, find the entity by chromeTabId in local state
        // (tabs synced from server may not be in the chrome tab map)
        if (!tabId) {
            const { SyncManager } = await import('./sync/syncManager');
            const state = await SyncManager.getInstance().getDerivedState();
            const match = Object.values(state.tabs).find(t => t.chromeTabId === chromeTabId);
            if (match) {
                tabId = match.id;
                console.log(`[TAB_TRACKER] Found tab by chromeTabId in state: ${tabId}`);
            }
        }

        if (tabTrackerState.isIntentionallyClosed(chromeTabId)) {
            tabTrackerState.removeIntentionallyClosed(chromeTabId);
            console.log(`[TAB_TRACKER] ✅ Tab closed for group switch, KEEPING in database: ${chromeTabId}`);

            // CRITICAL: Clear chromeTabId in serverState to prevent stale reads!
            if (tabId) {
                const { SyncManager } = await import('./sync/syncManager');
                await SyncManager.getInstance().updateLocalTabField(tabId, 'chromeTabId', 0);
                console.log(`[TAB_TRACKER] Cleared chromeTabId in serverState: ${tabId}`);
            }

            // Clear the chromeTabId mapping since the Chrome tab no longer exists
            await removeChromeTabMapping(chromeTabId);
            console.log(`[TAB_TRACKER] Cleared chromeTabId mapping for: ${chromeTabId}`);
            // Don't send REMOVE_TAB to backend - we'll reopen it later
            return;
        }

        console.log(`[TAB_TRACKER] ❌ User closed tab, REMOVING from database: ${chromeTabId}`);
        await removeChromeTabMapping(chromeTabId);

        // Send REMOVE_TAB mutation to backend (user intentionally closed the tab)
        if (tabId) {
            const { SyncManager } = await import('./sync/syncManager');
            const state = await SyncManager.getInstance().getDerivedState();
            const currentVersion = state.tabs[tabId]?.version ?? 1;
            const mutation = {
                type: 'REMOVE_TAB' as const,
                entityId: tabId,
                version: currentVersion,
                timestamp: Date.now(),
                payload: { id: tabId }
            };
            console.log(`[TAB_TRACKER] Sending REMOVE_TAB mutation - entityId: ${tabId}`);
            await SyncManager.getInstance().handleLocalMutation(mutation);
            telemetry.track('tab_removed', { entityId: tabId });
        } else {
            console.warn(`[TAB_TRACKER] Could not find entityId for closed chromeTabId: ${chromeTabId} — tab not removed from DB`);
        }
    },

    /**
     * Adopt the currently active tab into the specified group if it's not already tracked.
     * This handles the case where a user opens a tab before selecting a group,
     * then later selects a group - the tab should be added to that group.
     */
    async adoptCurrentTab(groupId: string) {
        if (!groupId) return;

        try {
            // Get the currently active tab
            const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
            if (!activeTab || !activeTab.id) return;

            // Skip TaskSpace tabs
            if (isTaskSpaceTabUrl(activeTab.url)) {
                console.log('Skipping adoption of TaskSpace tab');
                return;
            }

            // Check if this tab is already tracked
            const map = await getChromeTabMap();
            if (map[activeTab.id]) {
                console.log('Tab already tracked, skipping adoption:', activeTab.id);
                return;
            }

            // Adopt the tab into the group
            console.log('Adopting current tab into group:', activeTab.id, groupId);
            
            const { SyncManager } = await import('./sync/syncManager');
            const entityId = crypto.randomUUID();
            // FIX #20 & #12: Sanitize inputs
            const validatedUrl = validateUrl(activeTab.url);
            if (!validatedUrl) {
                console.log('Cannot adopt tab with invalid URL:', activeTab.url);
                return;
            }
            
            const mutation = {
                type: 'ADD_TAB' as const,
                entityId,
                version: 0,
                timestamp: Date.now(),
                payload: {
                    id: entityId,
                    chromeTabId: activeTab.id,
                    title: sanitizeTitle(activeTab.title),
                    url: validatedUrl,
                    groupId: groupId,
                    createdAt: Date.now()
                }
            };

            await SyncManager.getInstance().handleLocalMutation(mutation);
            await setChromeTabMapping(activeTab.id, entityId);
            console.log('Successfully adopted tab:', activeTab.id, 'into group:', groupId);
        } catch (error) {
            // FIX #17: Use error logger
            errorLogger.log(error as Error, { context: 'adopt_current_tab', groupId });
        }
    },

    /**
     * Adopt every unmapped, non-TaskSpace http(s) tab in the current window into the given group.
     * Runs when a group becomes active so pre-existing tabs (opened before TaskSpace knew the group)
     * are tracked too — not just future tabs.
     */
    async adoptUnmappedTabsInWindow(groupId: string) {
        if (!groupId) return;
        try {
            const tabs = await chrome.tabs.query({ currentWindow: true });
            const map = await getChromeTabMap();
            const { SyncManager } = await import('./sync/syncManager');

            for (const tab of tabs) {
                if (!tab.id) continue;
                if (map[tab.id]) continue;
                if (isTaskSpaceTabUrl(tab.url)) continue;
                const validatedUrl = validateUrl(tab.url);
                if (!validatedUrl) continue;

                const entityId = crypto.randomUUID();
                const mutation = {
                    type: 'ADD_TAB' as const,
                    entityId,
                    version: 0,
                    timestamp: Date.now(),
                    payload: {
                        id: entityId,
                        chromeTabId: tab.id,
                        title: sanitizeTitle(tab.title),
                        url: validatedUrl,
                        groupId,
                        createdAt: Date.now()
                    }
                };
                await SyncManager.getInstance().handleLocalMutation(mutation);
                await setChromeTabMapping(tab.id, entityId);
                console.log(`[TAB_TRACKER] Adopted pre-existing tab ${tab.id} (${validatedUrl}) into group ${groupId}`);
            }
        } catch (error) {
            errorLogger.log(error as Error, { context: 'adopt_unmapped_tabs', groupId });
        }
    },

    markTabsForGroupSwitch(chromeTabIds: number[]) {
        tabTrackerState.markTabsForGroupSwitch(chromeTabIds);
    },

    markTabsAsReopening(chromeTabIds: number[]) {
        tabTrackerState.markTabsAsReopening(chromeTabIds);
        tabTrackerState.clearReopeningAfterTimeout(2000);
    },

    startReopeningPhase() {
        tabTrackerState.startReopeningPhase();
        console.log(`[TAB_TRACKER] 🔒 REOPENING PHASE STARTED`);
    },

    endReopeningPhase() {
        tabTrackerState.endReopeningPhase();
        console.log(`[TAB_TRACKER] 🔓 REOPENING PHASE ENDED`);
    }
};
