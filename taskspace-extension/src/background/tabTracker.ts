import type { DomainState, TabItem } from '../shared/models/types';
import { CONFIG } from '../shared/constants';
import { errorLogger } from '../shared/errorLogger';
import { telemetry } from '../shared/telemetry';
import { validateUrl, sanitizeTitle } from '../shared/utils/sanitize';
import { isTaskSpaceUrl } from '../shared/utils/taskspaceUrl';
import { ApiClient } from './api/client';
import { SyncManager } from './sync/syncManager';
import { exclusive, tabSession } from './tabSession';

/** Favicons can be huge inline images; only keep ones small enough to sync. */
const MAX_FAVICON_LENGTH = 8192;

/** Saved tab id -> when it last got a new address. Forgetting this when Chrome stops us only means a title is sent a bit later. */
const addressSince = new Map<string, number>();

const usableFavicon = (url: string | undefined) => (url && url.length <= MAX_FAVICON_LENGTH ? url : undefined);

/** The address to save for a tab, or null if the tab is not something we save. */
export function savableUrl(tab: chrome.tabs.Tab): string | null {
    const url = tab.url || tab.pendingUrl;
    return tab.pinned || isTaskSpaceUrl(url) ? null : validateUrl(url);
}

/** A saved tab with this address that is not open right now, preferring the given group. */
async function findClosedSavedTab(state: DomainState, url: string, groupId: string, anyGroup: boolean): Promise<TabItem | undefined> {
    const open = new Set(Object.values((await tabSession.read()).tabs));
    const matches = Object.values(state.tabs).filter((t) => t.url === url && !open.has(t.id));
    return matches.find((t) => t.groupId === groupId) ?? (anyGroup ? matches[0] : undefined);
}

/**
 * Start tracking an open browser tab: reconnect it to its saved entry if it has one, otherwise save it to the group.
 * Call inside exclusive().
 */
export async function adoptTab(
    tab: chrome.tabs.Tab,
    groupId: string,
    { anyGroup = false, reconnectOnly = false }: { anyGroup?: boolean; reconnectOnly?: boolean } = {},
): Promise<void> {
    const url = savableUrl(tab);
    if (tab.id == null || !url || (await tabSession.savedIdFor(tab.id))) return;

    const sync = SyncManager.getInstance();
    const state = await sync.getDerivedState();
    const { setAside } = await tabSession.read();
    if (tab.id in setAside) {
        if (state.tabs[setAside[tab.id]]) await tabSession.link(tab.id, setAside[tab.id]);
        return;
    }

    const saved = await findClosedSavedTab(state, url, groupId, anyGroup);
    if (saved) {
        await tabSession.link(tab.id, saved.id);
        return;
    }
    if (reconnectOnly) return;

    const id = crypto.randomUUID();
    await tabSession.link(tab.id, id);
    addressSince.set(id, Date.now());
    await sync.handleLocalMutation({
        type: 'ADD_TAB',
        entityId: id,
        version: 0,
        timestamp: Date.now(),
        payload: { id, groupId, url, title: sanitizeTitle(tab.title), favIconUrl: usableFavicon(tab.favIconUrl), createdAt: Date.now() },
    });
    telemetry.track('tab_added', { groupId });
}

async function trackNewTab(tab: chrome.tabs.Tab): Promise<void> {
    const { activeGroupId, ownWindows } = await tabSession.read();
    const ofWindow = Object.keys(ownWindows).find((id) => ownWindows[id] === tab.windowId);
    const groupId = ofWindow ?? activeGroupId;
    if (!groupId || !savableUrl(tab)) return;

    const sync = SyncManager.getInstance();
    if (!(await sync.getDerivedState()).groups[groupId]) {
        // Groups are created on the website, so the first we hear of a new one may be here.
        const pulled = await sync.pull();
        if (!(await sync.getDerivedState()).groups[groupId]) {
            if (pulled && !ofWindow) await tabSession.setActiveGroup(null); // deleted, not just unreachable
            return;
        }
    }

    // A tab opened from a link inside TaskSpace may belong to a group other than the active one.
    const opener = tab.openerTabId ? await chrome.tabs.get(tab.openerTabId).catch(() => null) : null;
    await adoptTab(tab, groupId, { anyGroup: isTaskSpaceUrl(opener?.url) });
}

async function updateSavedTab(tab: chrome.tabs.Tab, savedId: string): Promise<void> {
    const sync = SyncManager.getInstance();
    const saved = (await sync.getDerivedState()).tabs[savedId];
    if (!saved) return;

    const url = validateUrl(tab.url);
    if (!url) return; // e.g. chrome://newtab: keep the last real address
    const title = sanitizeTitle(tab.title);
    const favIconUrl = usableFavicon(tab.favIconUrl);

    const payload: { url?: string; title?: string; favIconUrl?: string } = {};
    if (url !== saved.url) payload.url = url;
    if (title !== saved.title) payload.title = title;
    if (favIconUrl && favIconUrl !== saved.favIconUrl) payload.favIconUrl = favIconUrl;
    if (Object.keys(payload).length === 0) return;

    if (payload.url) addressSince.set(savedId, Date.now());
    const canWait = Date.now() - (addressSince.get(savedId) ?? 0) > CONFIG.SYNC.LOADING_MS;
    await sync.handleLocalMutation({ type: 'UPDATE_TAB', entityId: savedId, version: saved.version, timestamp: Date.now(), payload }, { canWait });
    telemetry.track('tab_updated', { entityId: savedId });
}

async function refreshTab(chromeTabId: number): Promise<void> {
    const tab = await chrome.tabs.get(chromeTabId).catch(() => null);
    if (!tab) return; // already closed
    const { tabs, setAside } = await tabSession.read();
    const savedId = tabs[chromeTabId];
    if (savedId && isTaskSpaceUrl(tab.url)) {
        await tabSession.unlink([chromeTabId]); // it now shows TaskSpace itself; the saved tab stays as it was
    } else if (savedId) {
        if (await ApiClient.isSignedIn()) await updateSavedTab(tab, savedId);
    } else if (!(chromeTabId in setAside)) {
        await trackNewTab(tab);
    }
}

async function handleRemoved(chromeTabId: number, windowClosing: boolean): Promise<void> {
    const { tabs, setAside } = await tabSession.read();
    const savedId = tabs[chromeTabId];
    const closedByUs = chromeTabId in setAside;
    await tabSession.forget(chromeTabId);
    if (!savedId || closedByUs) return;
    // Closing a window (or quitting) puts the group away; only closing a single tab removes it.
    // Signed out, the browser no longer speaks for the account.
    if (windowClosing || !(await ApiClient.isSignedIn())) return;
    await removeSavedTab(savedId);
}

export async function removeSavedTab(savedId: string): Promise<void> {
    addressSince.delete(savedId);
    const sync = SyncManager.getInstance();
    const version = (await sync.getDerivedState()).tabs[savedId]?.version ?? 1;
    await sync.handleLocalMutation({ type: 'REMOVE_TAB', entityId: savedId, version, timestamp: Date.now(), payload: { id: savedId } });
    telemetry.track('tab_removed', { entityId: savedId });
}

const inOrder = (context: string, work: () => Promise<void>) => {
    exclusive(work).catch((err) => errorLogger.log(err as Error, { context }));
};

export const tabTracker = {
    /** Must run synchronously when the service worker starts, or Chrome will not deliver the waking event. */
    init() {
        chrome.tabs.onCreated.addListener((tab) => {
            if (tab.id != null) inOrder('tab_created', () => refreshTab(tab.id!));
        });
        chrome.tabs.onUpdated.addListener((id, info) => {
            if (info.url != null || info.title != null || info.favIconUrl != null) inOrder('tab_updated', () => refreshTab(id));
        });
        chrome.tabs.onRemoved.addListener((id, info) => inOrder('tab_removed', () => handleRemoved(id, info.isWindowClosing)));
        // Suspending or prerendering can give the same tab a new id
        chrome.tabs.onReplaced.addListener((addedId, removedId) => inOrder('tab_replaced', async () => {
            const savedId = await tabSession.savedIdFor(removedId);
            if (!savedId) return;
            await tabSession.unlink([removedId]);
            await tabSession.link(addedId, savedId);
        }));
    },
};
