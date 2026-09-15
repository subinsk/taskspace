import { type ExtensionMessage, MessageType } from '../shared/messages/types';
import { tabControl } from './tabControl';
import { SyncManager } from './sync/syncManager';
import { MigrationManager } from './migrations';
import { tabTracker } from './tabTracker';
import { ApiClient } from './api/client';
import { CONFIG } from '../shared/constants';

// Register tab tracker as soon as the service worker runs (including when it wakes from dormancy)
tabTracker.init();

chrome.runtime.onInstalled.addListener(async (details: chrome.runtime.InstalledDetails) => {
    console.log('Taskspace installed/updated.');

    // Run Migrations
    await MigrationManager.run(details.reason as string, details.previousVersion);

    await SyncManager.getInstance().init();
    tabTracker.init();
});

// On browser startup: ensure the pinned Taskspace tab is opened/focused, then open tabs from the last active group
chrome.runtime.onStartup.addListener(async () => {
    await SyncManager.getInstance().init();
    tabTracker.init();

    const websiteUrl = CONFIG.WEBSITE_LOGIN_URL;

    // 1. Focus or create the pinned Taskspace tab
    const allTabs = await chrome.tabs.query({});
    const existingTab = allTabs.find(tab => tab.url?.startsWith(websiteUrl) || tab.url?.startsWith(CONFIG.WEBSITE_APP_URL));

    if (existingTab && existingTab.id && existingTab.windowId) {
        await chrome.tabs.update(existingTab.id, { active: true, pinned: true });
        await chrome.windows.update(existingTab.windowId, { focused: true });
        console.log('Focused existing TaskSpace tab on startup');
    } else {
        await chrome.tabs.create({
            url: websiteUrl,
            pinned: true,
            index: 0,
            active: true
        });
        console.log('Created pinned TaskSpace tab on startup');
    }

    // 2. Fetch last active workspace/group and open that group's tabs
    try {
        const activeContext = await ApiClient.getActiveContext();
        if (!activeContext?.workspaceId || !activeContext?.groupId) return;

        const tree = await ApiClient.getWorkspaceTree(activeContext.workspaceId);
        if (!tree) return;

        const group = tree.groups.find(g => g.id === activeContext.groupId);
        if (!group?.tabs?.length) return;

        const urls = group.tabs
            .sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0))
            .map(t => t.url)
            .filter((url): url is string => !!url && url !== '#');

        if (urls.length === 0) return;

        // Set activeGroupId so any new tab the user opens goes to this group
        const { tabTrackerState } = await import('./tabTrackerState');
        tabTrackerState.setActiveGroupId(activeContext.groupId);

        // Start reopening phase BEFORE creating tabs so handleTabCreated does not
        // treat these as new user tabs and emit duplicate ADD_TAB mutations
        tabTracker.startReopeningPhase();
        try {
            for (let i = 0; i < urls.length; i++) {
                await chrome.tabs.create({
                    url: urls[i],
                    active: false,
                    index: 1 + i,
                });
            }
            console.log(`Opened ${urls.length} tab(s) from group "${group.title}" on startup`);
        } finally {
            tabTracker.endReopeningPhase();
        }
    } catch (e) {
        console.warn('Could not open group tabs on startup:', e);
    }
});

// Handle new window creation - disabled for web-based architecture
// Users will manually open the website when needed
/*
chrome.windows.onCreated.addListener(async (window) => {
    // Only handle normal browser windows
    if (window.type !== 'normal') return;

    // Check if Taskspace tab already exists in any window
    const existingTab = await findTaskspaceTab();

    if (!existingTab && window.id) {
        // Create new pinned Taskspace tab
        await createTaskspaceTab(window.id);
        console.log('Taskspace tab created for new window');
    }
});
*/

// Handle extension icon click - open website
chrome.action.onClicked.addListener(async () => {
    const websiteUrl = CONFIG.WEBSITE_LOGIN_URL;

    // Check if TaskSpace website is already open
    const tabs = await chrome.tabs.query({});
    const existingTab = tabs.find(tab => tab.url?.startsWith(websiteUrl));

    if (existingTab && existingTab.id && existingTab.windowId) {
        // Focus existing website tab
        await chrome.tabs.update(existingTab.id, { active: true, pinned: true });
        await chrome.windows.update(existingTab.windowId, { focused: true });
        console.log('Focused existing TaskSpace website tab');
    } else {
        // Open website in new pinned tab at index 0
        await chrome.tabs.create({
            url: websiteUrl,
            pinned: true,
            index: 0
        });
        console.log('Opened TaskSpace website');
    }
});

// Message Listener
chrome.runtime.onMessage.addListener((message: ExtensionMessage, _sender, sendResponse) => {
    (async () => {
        try {
            switch (message.type) {
                case MessageType.GET_INITIAL_STATE:
                    // Return derived state (Optimistic)
                    const state = await SyncManager.getInstance().getDerivedState();
                    sendResponse(state);
                    break;
                case MessageType.FOCUS_GROUP:
                    // Explicit focus: close other groups' tabs and reopen this group's tabs
                    if (message.payload && message.payload.groupId) {
                        await tabControl.focusGroup(message.payload.groupId);
                        sendResponse({ success: true });
                    }
                    break;
                case MessageType.SET_ACTIVE_GROUP: {
                    // Lightweight: only update activeGroupId for tab assignment — no tab close/reopen
                    const { tabTrackerState } = await import('./tabTrackerState');
                    const groupId = message.payload?.groupId ?? null;
                    tabTrackerState.setActiveGroupId(groupId);
                    console.log('[BG] SET_ACTIVE_GROUP:', groupId);
                    sendResponse({ success: true });
                    break;
                }
                case MessageType.OPEN_OR_FOCUS_TAB:
                    if (message.payload && message.payload.url) {
                        const url = message.payload.url as string;
                        const existing = await chrome.tabs.query({ url });
                        if (existing.length > 0 && existing[0].id != null && existing[0].windowId != null) {
                            await chrome.tabs.update(existing[0].id, { active: true });
                            await chrome.windows.update(existing[0].windowId, { focused: true });
                        } else {
                            await chrome.tabs.create({ url });
                        }
                        sendResponse({ success: true });
                    }
                    break;
                case MessageType.UI_INTENT:
                    if (message.payload) {
                        await SyncManager.getInstance().handleLocalMutation(message.payload);
                        sendResponse({ success: true });
                    }
                    break;
                case MessageType.GET_OPEN_TABS: {
                    const tabs = await chrome.tabs.query({});
                    sendResponse({
                        tabs: tabs.map((t) => ({
                            id: t.id,
                            title: t.title,
                            url: t.url,
                            favIconUrl: t.favIconUrl,
                            windowId: t.windowId,
                        })),
                    });
                    break;
                }
                case MessageType.GET_OPEN_TABS_BY_WINDOW: {
                    const allTabs = await chrome.tabs.query({});
                    const byWindow = new Map<number, Array<{ id: number; url: string; title: string }>>();
                    for (const t of allTabs) {
                        if (t.id == null || !t.url || t.url.startsWith('chrome://') || t.url.startsWith('chrome-extension://')) continue;
                        const w = t.windowId ?? 0;
                        if (!byWindow.has(w)) byWindow.set(w, []);
                        byWindow.get(w)!.push({ id: t.id, url: t.url, title: t.title || '' });
                    }
                    const windows = Array.from(byWindow.entries()).map(([windowId, windowTabs]) => ({ windowId, tabs: windowTabs }));
                    sendResponse({ windows });
                    break;
                }
                case MessageType.FOCUS_TAB_BY_ID: {
                    const tabId = message.payload?.tabId as number | undefined;
                    if (typeof tabId !== 'number') {
                        sendResponse({ success: false });
                        break;
                    }
                    await chrome.tabs.update(tabId, { active: true });
                    const tab = await chrome.tabs.get(tabId);
                    if (tab.windowId) await chrome.windows.update(tab.windowId, { focused: true });
                    sendResponse({ success: true });
                    break;
                }
                case MessageType.RELOAD_TABS: {
                    const reloadIds = (message.payload?.tabIds as number[])?.filter((id): id is number => typeof id === 'number') ?? [];
                    await Promise.all(reloadIds.map((id) => chrome.tabs.reload(id)));
                    sendResponse({ success: true });
                    break;
                }
                case MessageType.CLOSE_TABS: {
                    const closeIds = (message.payload?.tabIds as number[])?.filter((id): id is number => typeof id === 'number') ?? [];
                    await chrome.tabs.remove(closeIds);
                    sendResponse({ success: true });
                    break;
                }
                case MessageType.CLOSE_TABS_BY_ENTITY: {
                    // Look up Chrome tab ids from the entity→chromeTabId mapping the extension owns,
                    // since the website only knows entityIds reliably (URL-based matching is fragile).
                    const entityIds = (message.payload?.entityIds as string[])?.filter((id): id is string => typeof id === 'string') ?? [];
                    const stored = await chrome.storage.local.get('taskspace_chromeTabId_to_tabId');
                    const map = (stored['taskspace_chromeTabId_to_tabId'] ?? {}) as Record<string, string>;
                    const wantedSet = new Set(entityIds);
                    const chromeTabIds: number[] = [];
                    for (const [chromeIdStr, entityId] of Object.entries(map)) {
                        if (wantedSet.has(entityId)) {
                            const n = parseInt(chromeIdStr, 10);
                            if (Number.isFinite(n)) chromeTabIds.push(n);
                        }
                    }
                    if (chromeTabIds.length > 0) {
                        await chrome.tabs.remove(chromeTabIds).catch((err) => console.warn('[BG] CLOSE_TABS_BY_ENTITY remove failed:', err));
                    }
                    sendResponse({ success: true, closed: chromeTabIds.length });
                    break;
                }
                case MessageType.SUSPEND_TABS: {
                    const suspendIds = (message.payload?.tabIds as number[])?.filter((id): id is number => typeof id === 'number') ?? [];
                    await Promise.all(suspendIds.map((id) => chrome.tabs.discard(id).catch(() => {})));
                    sendResponse({ success: true });
                    break;
                }
                case MessageType.CLOSE_DUPLICATE_TABS: {
                    const urls = (message.payload?.urls as string[]) ?? [];
                    const allTabsForDup = await chrome.tabs.query({});
                    const seen = new Set<string>();
                    const toClose: number[] = [];
                    for (const t of allTabsForDup) {
                        if (t.id == null || !t.url) continue;
                        if (urls.includes(t.url)) {
                            if (seen.has(t.url)) toClose.push(t.id);
                            else seen.add(t.url);
                        }
                    }
                    if (toClose.length > 0) await chrome.tabs.remove(toClose);
                    sendResponse({ success: true });
                    break;
                }
                default:
                    console.warn('Unknown message:', message);
                    sendResponse({ error: 'Unknown message type' });
            }
        } catch (err) {
            console.error('Error handling message:', err);
            sendResponse({ error: (err as any).message });
        }
    })();
    return true; // Keep listener alive for async response
});

// External Message Listener - for website communication
chrome.runtime.onMessageExternal.addListener((message, sender, sendResponse) => {
    console.log('External message received from:', sender.url, message);

    (async () => {
        try {
            // Handle messages from the website
            switch (message.type) {
                case 'PING':
                    sendResponse({ success: true, message: 'Extension is installed' });
                    break;
                case 'GET_TABS':
                    const tabs = await chrome.tabs.query({ currentWindow: true });
                    sendResponse({ success: true, tabs });
                    break;
                case 'CLOSE_TAB':
                    if (message.tabId) {
                        await chrome.tabs.remove(message.tabId);
                        sendResponse({ success: true });
                    } else {
                        sendResponse({ success: false, error: 'No tabId provided' });
                    }
                    break;
                case 'GET_INITIAL_STATE':
                    const state = await SyncManager.getInstance().getDerivedState();
                    sendResponse({ success: true, state });
                    break;
                default:
                    sendResponse({ success: false, error: 'Unknown message type' });
            }
        } catch (error) {
            console.error('Error handling external message:', error);
            sendResponse({ success: false, error: (error as Error).message });
        }
    })();

    return true; // Keep listener alive for async response
});
