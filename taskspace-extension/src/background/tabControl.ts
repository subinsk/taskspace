import type { EntityId } from '../shared/models/types';
import { SyncManager } from './sync/syncManager';
import { MessageType } from '../shared/messages/types';
import { errorLogger } from '../shared/errorLogger';
import { buildTabsByGroupIndex } from '../shared/utils/domainIndex';
import { telemetry } from '../shared/telemetry';

const TASKSPACE_ORIGINS = ['http://localhost:3000', 'https://taskspace.com'];

function isTaskSpaceTabUrl(url: string | undefined): boolean {
    if (!url) return false;
    try {
        const origin = new URL(url).origin;
        return TASKSPACE_ORIGINS.some((o) => origin === o || url.startsWith(o + '/'));
    } catch {
        return false;
    }
}

/**
 * Workona-style tab control: no native browser tab groups.
 * - Close tabs from other groups completely (not just suspend).
 * - Show only the active group's tabs.
 * - Reopen tabs when switching back to a group.
 */

let focusGroupInProgress = false;
let pendingFocusGroupId: EntityId | null = null;
let focusGroupDebounceTimer: ReturnType<typeof setTimeout> | null = null;

export const tabControl = {
    async focusGroup(groupId: EntityId): Promise<void> {
        console.log(`[FOCUS_GROUP] ═══════════════════════════════════════`);
        console.log(`[FOCUS_GROUP] REQUEST - groupId: ${groupId}`);
        
        // Debounce: if already focusing, queue the new request
        if (focusGroupInProgress) {
            pendingFocusGroupId = groupId;
            console.log(`[FOCUS_GROUP] ⏸️ Already in progress, QUEUING: ${groupId}`);
            return;
        }

        // Debounce: wait 300ms before executing to batch rapid clicks
        if (focusGroupDebounceTimer) {
            console.log(`[FOCUS_GROUP] ⏱️ Clearing existing debounce timer`);
            clearTimeout(focusGroupDebounceTimer);
        }

        console.log(`[FOCUS_GROUP] ⏱️ Starting 300ms debounce...`);
        await new Promise<void>((resolve) => {
            focusGroupDebounceTimer = setTimeout(() => {
                focusGroupDebounceTimer = null;
                console.log(`[FOCUS_GROUP] ✅ Debounce completed`);
                resolve();
            }, 300);
        });

        // Check if a newer request came in during debounce
        if (pendingFocusGroupId && pendingFocusGroupId !== groupId) {
            const nextGroupId = pendingFocusGroupId;
            pendingFocusGroupId = null;
            console.log(`[FOCUS_GROUP] 🔄 Newer request queued during debounce, switching to: ${nextGroupId}`);
            return this.focusGroup(nextGroupId);
        }

        focusGroupInProgress = true;
        telemetry.track('focus_group_start', { groupId });
        console.log(`[FOCUS_GROUP] 🔒 Set focusGroupInProgress = true`);
        
        try {
            await this._focusGroupInternal(groupId);
        } finally {
            focusGroupInProgress = false;
            console.log(`[FOCUS_GROUP] 🔓 Set focusGroupInProgress = false`);
            
            // Force immediate DB sync after group change (one of the 2 times we hit DB)
            console.log('[FOCUS_GROUP] 🔄 Forcing immediate DB sync after group change...');
            await SyncManager.getInstance().forceSyncNow().catch(err => {
                console.error('[FOCUS_GROUP] Force sync failed:', err);
            });
            
            // Broadcast fresh state to UI after group change completes
            console.log('[FOCUS_GROUP] 📡 Broadcasting fresh state to UI...');
            try {
                const freshState = await SyncManager.getInstance().getDerivedState();
                chrome.runtime.sendMessage({
                    type: MessageType.STATE_UPDATED,
                    payload: freshState
                }).catch(() => {
                    // Ignore if no listeners
                });
            } catch (e) {
                // FIX #17: Log broadcast failures
                errorLogger.log(e as Error, { context: 'broadcast_state_after_group_change', groupId });
            }
            
            // If another request came in while we were working, execute it
            if (pendingFocusGroupId) {
                const nextGroupId = pendingFocusGroupId;
                pendingFocusGroupId = null;
                console.log(`[FOCUS_GROUP] 🔄 Executing queued request: ${nextGroupId}`);
                setTimeout(() => this.focusGroup(nextGroupId), 0);
            } else {
                telemetry.track('focus_group_complete', { groupId });
                console.log(`[FOCUS_GROUP] ✅ COMPLETE - No pending requests`);
            }
        }
    },

    async _focusGroupInternal(groupId: EntityId): Promise<void> {
        console.log(`[FOCUS_INTERNAL] ━━━ START - groupId: ${groupId} ━━━`);
        
        const state = await SyncManager.getInstance().getDerivedState();
        // FIX #14: Use index instead of O(n) filter over all tabs
        const tabsByGroup = buildTabsByGroupIndex(state);
        const relevantTabs = tabsByGroup.get(groupId) ?? [];
        
        console.log(`[FOCUS_INTERNAL] State - ${Object.keys(state.tabs).length} total tabs in DB`);
        console.log(`[FOCUS_INTERNAL] Found ${relevantTabs.length} tabs for this group:`);
        relevantTabs.forEach(t => {
            console.log(`  - entityId: ${t.id}, chromeTabId: ${t.chromeTabId}, url: ${t.url}, title: "${t.title}"`);
        });

        const currentTabs = await chrome.tabs.query({});
        console.log(`[FOCUS_INTERNAL] Currently ${currentTabs.length} Chrome tabs open`);
        
        const currentTabMap = new Map(currentTabs.map(t => [t.id, t]));

        // 1. Close tabs from other groups (use index: iterate only other groups)
        // Defensive: never close pinned tabs or TaskSpace tabs, regardless of stale DB mappings.
        const otherGroupChromeTabIds: number[] = [];
        for (const [gid, tabs] of tabsByGroup) {
            if (gid === groupId) continue;
            for (const t of tabs) {
                if (typeof t.chromeTabId !== 'number' || t.chromeTabId <= 0) continue;
                const chromeTab = currentTabMap.get(t.chromeTabId);
                if (!chromeTab) continue;
                if (chromeTab.pinned) {
                    console.log(`[FOCUS_INTERNAL] Skip closing pinned tab ${t.chromeTabId} (url: ${chromeTab.url})`);
                    continue;
                }
                if (isTaskSpaceTabUrl(chromeTab.url)) {
                    console.log(`[FOCUS_INTERNAL] Skip closing TaskSpace tab ${t.chromeTabId}`);
                    continue;
                }
                otherGroupChromeTabIds.push(t.chromeTabId);
            }
        }
        
        if (otherGroupChromeTabIds.length > 0) {
            console.log(`[FOCUS_INTERNAL] 🗑️ Closing ${otherGroupChromeTabIds.length} tabs from other groups:`);
            otherGroupChromeTabIds.forEach(id => {
                const tab = currentTabMap.get(id);
                console.log(`  - Closing chromeTabId: ${id}, url: ${tab?.url}`);
            });
            
            // Mark these tabs as intentionally closed (not user deletion)
            const { tabTracker } = await import('./tabTracker');
            tabTracker.markTabsForGroupSwitch(otherGroupChromeTabIds);
            
            await chrome.tabs.remove(otherGroupChromeTabIds).catch((error) => {
                // FIX #17: Log critical tab close failures
                errorLogger.log(error, { context: 'close_other_group_tabs', count: otherGroupChromeTabIds.length });
            });
            console.log(`[FOCUS_INTERNAL] ✅ Tabs closed`);
        } else {
            console.log(`[FOCUS_INTERNAL] No tabs from other groups to close`);
        }

        // 2. Open tabs that should be in this group but aren't currently open
        const tabsToOpen: typeof relevantTabs = [];
        const existingChromeTabIds: number[] = [];

        console.log(`[FOCUS_INTERNAL] Categorizing tabs for group ${groupId}:`);
        for (const tab of relevantTabs) {
            if (tab.chromeTabId && currentTabMap.has(tab.chromeTabId)) {
                // Tab already exists
                console.log(`  ✅ Already open - entityId: ${tab.id}, chromeTabId: ${tab.chromeTabId}`);
                existingChromeTabIds.push(tab.chromeTabId);
            } else if (tab.url && tab.url !== '#') {
                // Tab needs to be reopened
                console.log(`  🔄 Needs reopen - entityId: ${tab.id}, url: ${tab.url}`);
                tabsToOpen.push(tab);
            } else {
                console.log(`  ⚠️ Skipping - entityId: ${tab.id}, invalid URL: ${tab.url}`);
            }
        }

        console.log(`[FOCUS_INTERNAL] Summary: ${existingChromeTabIds.length} already open, ${tabsToOpen.length} need reopening`);

        // Get the window to open tabs in
        const taskspaceTab = currentTabs.find(t => isTaskSpaceTabUrl(t.url));
        const windowId = taskspaceTab?.windowId ?? currentTabs[0]?.windowId;

        if (!windowId) {
            console.warn('[FOCUS_INTERNAL] ❌ No window found to open tabs in');
            return;
        }
        
        console.log(`[FOCUS_INTERNAL] Target windowId: ${windowId}`);

        // Reopen closed tabs
        if (tabsToOpen.length > 0) {
            console.log(`[FOCUS_INTERNAL] 🔄 Reopening ${tabsToOpen.length} tabs...`);
            
            // CRITICAL: Start reopening phase BEFORE creating any tabs
            const { tabTracker } = await import('./tabTracker');
            tabTracker.startReopeningPhase();
            
            try {
                // Sort by creation date or order if available
                const sortedTabs = tabsToOpen.sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));
                
                for (let i = 0; i < sortedTabs.length; i++) {
                    const tab = sortedTabs[i];
                    console.log(`[FOCUS_INTERNAL] Creating tab ${i + 1}/${sortedTabs.length} - entityId: ${tab.id}, url: ${tab.url}`);
                    
                    try {
                        const newTab = await chrome.tabs.create({
                            url: tab.url,
                            windowId,
                            active: false,
                        });
                        
                        if (newTab.id) {
                            console.log(`[FOCUS_INTERNAL] ✅ Tab created - chromeTabId: ${newTab.id}`);
                            existingChromeTabIds.push(newTab.id);
                            
                            // Update the chromeTabId mapping in storage IMMEDIATELY
                            console.log(`[FOCUS_INTERNAL] Updating storage mapping: ${newTab.id} -> ${tab.id}`);
                            await chrome.storage.local.get('taskspace_chromeTabId_to_tabId').then(async (result) => {
                                const map = (result['taskspace_chromeTabId_to_tabId'] ?? {}) as Record<number, string>;
                                map[newTab.id!] = tab.id;
                                await chrome.storage.local.set({ 'taskspace_chromeTabId_to_tabId': map });
                                console.log(`[FOCUS_INTERNAL] ✅ Storage mapping updated`);
                            });
                            
                            // CRITICAL: Update the chromeTabId in local state (no DB sync - it's runtime-only!)
                            console.log(`[FOCUS_INTERNAL] Updating chromeTabId in local state: ${tab.id} -> ${newTab.id}`);
                            await SyncManager.getInstance().updateLocalTabField(tab.id, 'chromeTabId', newTab.id);
                            console.log(`[FOCUS_INTERNAL] ✅ Local chromeTabId updated (no DB write)`);
                        }
                    } catch (error) {
                        // FIX #17: Log tab reopen failures
                        console.error(`[FOCUS_INTERNAL] ❌ Failed to reopen tab:`, tab.url, error);
                        errorLogger.log(error as Error, { context: 'reopen_tab', tabId: tab.id, url: tab.url });
                    }
                }
            } finally {
                // CRITICAL: End reopening phase AFTER all tabs are created
                tabTracker.endReopeningPhase();
            }
        } else {
            console.log(`[FOCUS_INTERNAL] No tabs need reopening`);
        }

        if (existingChromeTabIds.length === 0) {
            console.log('[FOCUS_INTERNAL] ⚠️ No tabs to focus for this group');
            return;
        }

        console.log(`[FOCUS_INTERNAL] Total tabs for this group: ${existingChromeTabIds.length}`);

        // 3. Bring this group's tabs to the front of the tab strip
        console.log(`[FOCUS_INTERNAL] 📍 Moving tabs to front...`);
        try {
            await chrome.tabs.move(existingChromeTabIds, { windowId, index: 0 });
            console.log(`[FOCUS_INTERNAL] ✅ Tabs moved to front`);
        } catch (e) {
            // FIX #17: Log tab move failures
            console.warn('[FOCUS_INTERNAL] ⚠️ Tab move failed:', e);
            errorLogger.log(e as Error, { context: 'move_tabs_to_front', count: existingChromeTabIds.length });
        }

        // 4. Focus tab (but skip if user is already on TaskSpace UI)
        const allTabs = await chrome.tabs.query({ windowId });
        const currentActiveTab = allTabs.find(t => t.active);
        
        if (currentActiveTab && isTaskSpaceTabUrl(currentActiveTab.url)) {
            console.log(`[FOCUS_INTERNAL] ⏸️ User is on TaskSpace UI - keeping focus here`);
        } else {
            // Find a non-TaskSpace tab to focus
            let tabToFocus = existingChromeTabIds[0];
            
            for (const chromeTabId of existingChromeTabIds) {
                const tab = await chrome.tabs.get(chromeTabId).catch(() => null);
                if (tab && !isTaskSpaceTabUrl(tab.url)) {
                    tabToFocus = chromeTabId;
                    break;
                }
            }
            
            console.log(`[FOCUS_INTERNAL] 🎯 Focusing tab: ${tabToFocus}`);
            await chrome.tabs.update(tabToFocus, { active: true });
        }
        
        console.log(`[FOCUS_INTERNAL] ━━━ COMPLETE - Focused group "${groupId}" with ${existingChromeTabIds.length} tabs ━━━`);
    }
};
