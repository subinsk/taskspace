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
    if (details.reason === 'install') await welcome();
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

/** First run: bring the user to sign-in. TaskSpace pages that were already open cannot reach us until they load again. */
async function welcome(): Promise<void> {
    for (const tab of await chrome.tabs.query({})) {
        if (tab.id == null || !tab.url || !isTaskSpaceUrl(tab.url)) continue;
        const { pathname, search } = new URL(tab.url);
        // People without the extension are sent to the home page; its address holds the page they wanted
        if (pathname === '/') await chrome.tabs.update(tab.id, { url: CONFIG.WEBSITE_LOGIN_URL + search });
        else await chrome.tabs.reload(tab.id);
    }
    await showTaskSpace();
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

// The website asks this to find out whether the extension is installed
chrome.runtime.onMessageExternal.addListener((message, _sender, sendResponse) => {
    if (message?.type === 'PING') sendResponse({ success: true, message: 'Extension is installed' });
});
