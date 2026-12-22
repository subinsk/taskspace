import { type ExtensionMessage, MessageType } from '../shared/messages/types';
import { isTaskSpaceUrl } from '../shared/utils/taskspaceUrl';
import { tabControl } from './tabControl';
import { SyncManager } from './sync/syncManager';
import { MigrationManager } from './migrations';
import { tabTracker } from './tabTracker';
import { tabSession } from './tabSession';
import { ApiClient } from './api/client';
import { setAuth } from './auth';
import { CONFIG } from '../shared/constants';

// Register listeners as soon as the service worker runs (including when it wakes from dormancy)
tabTracker.init();
SyncManager.getInstance().start();

chrome.runtime.onInstalled.addListener(async (details: chrome.runtime.InstalledDetails) => {
    console.log('Taskspace installed/updated.');
    await MigrationManager.run(details.reason as string, details.previousVersion);
    await SyncManager.getInstance().init();
});

/** Bring the pinned TaskSpace tab to the front, opening it if needed. Returns its window. */
async function showTaskSpace(): Promise<number | undefined> {
    const existing = (await chrome.tabs.query({})).find((tab) => isTaskSpaceUrl(tab.url || tab.pendingUrl));
    if (existing?.id != null) {
        await chrome.tabs.update(existing.id, { active: true, pinned: true });
        await chrome.windows.update(existing.windowId, { focused: true });
        return existing.windowId;
    }
    const created = await chrome.tabs.create({ url: CONFIG.WEBSITE_LOGIN_URL, pinned: true, index: 0, active: true });
    return created.windowId;
}

// On browser startup: show TaskSpace and bring back the last active group's tabs
chrome.runtime.onStartup.addListener(async () => {
    try {
        const windowId = await showTaskSpace();
        const context = await ApiClient.getActiveContext();
        if (!context?.groupId) return;
        await tabControl.focusGroup({ groupId: context.groupId, windowId });
    } catch (e) {
        console.warn('Could not restore the last group on startup:', e);
    }
});

chrome.action.onClicked.addListener(() => {
    showTaskSpace().catch((e) => console.warn('Could not open TaskSpace:', e));
});

// Message Listener
chrome.runtime.onMessage.addListener((message: ExtensionMessage, sender, sendResponse) => {
    (async () => {
        try {
            switch (message.type) {
                case MessageType.GET_INITIAL_STATE:
                    // Return derived state (Optimistic)
                    sendResponse(await SyncManager.getInstance().getDerivedState());
                    break;
                case MessageType.FOCUS_GROUP: {
                    // Explicit focus: put other groups' tabs away and reopen this group's tabs
                    const groupId = message.payload?.groupId;
                    if (!groupId) {
                        sendResponse({ success: false });
                        break;
                    }
                    sendResponse(await tabControl.focusGroup({ groupId, windowId: sender.tab?.windowId }));
                    break;
                }
                case MessageType.SET_ACTIVE_GROUP:
                    // Lightweight: only changes where new tabs are saved, no tab close/reopen
                    await tabControl.setActiveGroup(message.payload?.groupId ?? null);
                    sendResponse({ success: true });
                    break;
                case MessageType.SET_AUTH_TOKEN:
                    await setAuth(message.payload?.token, message.payload?.user);
                    sendResponse({ success: true });
                    break;
                case MessageType.OPEN_OR_FOCUS_TAB:
                    await tabControl.openOrFocus(message.payload.url, message.payload.entityId, sender.tab?.windowId);
                    sendResponse({ success: true });
                    break;
                case MessageType.CLOSE_GROUP_TABS:
                    await tabControl.closeGroupTabs(message.payload.groupId);
                    sendResponse({ success: true });
                    break;
                case MessageType.REFRESH:
                    await tabControl.refresh();
                    sendResponse({ success: true });
                    break;
                case MessageType.UI_INTENT:
                    await SyncManager.getInstance().handleLocalMutation(message.payload);
                    sendResponse({ success: true });
                    break;
                case MessageType.GET_OPEN_TABS: {
                    const tabs = await chrome.tabs.query({});
                    const { tabs: links } = await tabSession.read();
                    sendResponse({
                        tabs: tabs.map((t) => ({
                            id: t.id,
                            title: t.title,
                            url: t.url,
                            favIconUrl: t.favIconUrl,
                            windowId: t.windowId,
                            entityId: t.id != null ? links[t.id] : undefined,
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
                    // The website only knows saved tab ids; matching by address is fragile because addresses change
                    const entityIds = (message.payload?.entityIds as string[])?.filter((id): id is string => typeof id === 'string') ?? [];
                    await tabControl.closeSavedTabs(entityIds);
                    sendResponse({ success: true });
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
                    sendResponse({ success: true, tabs: await chrome.tabs.query({ currentWindow: true }) });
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
                    sendResponse({ success: true, state: await SyncManager.getInstance().getDerivedState() });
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
