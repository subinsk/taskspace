import type { EntityId, TabItem } from '../shared/models/types';
import { CONFIG } from '../shared/constants';
import { errorLogger } from '../shared/errorLogger';
import { telemetry } from '../shared/telemetry';
import { buildTabsByGroupIndex } from '../shared/utils/domainIndex';
import { isTaskSpaceUrl } from '../shared/utils/taskspaceUrl';
import { SyncManager } from './sync/syncManager';
import { closeHiddenWindow, hideTabs, moveTabs } from './hiddenTabs';
import { exclusive, tabSession, type FocusRequest } from './tabSession';
import { adoptTab, removeSavedTab, savableUrl } from './tabTracker';

/**
 * Workona-style tab control: the browser shows only the focused group's tabs.
 * Switching hides the previous group's tabs and brings back the next group's, opening those that are not open.
 */

const CLOSE_TIMEOUT_MS = 1500;

let latestFocus = 0;

/** The window to show a group in: its own if it has one, otherwise the one the switch was asked from. */
async function pickWindow(tabs: chrome.tabs.Tab[], groupId: EntityId, windowId?: number): Promise<number | undefined> {
    const { ownWindows, hiddenWindowId } = await tabSession.read();
    if (tabs.some((t) => t.windowId === ownWindows[groupId])) return ownWindows[groupId];
    const taken = new Set([hiddenWindowId, ...Object.values(ownWindows)]);
    if (windowId != null && !taken.has(windowId) && (await chrome.windows.get(windowId).catch(() => null))) return windowId;
    const free = tabs.filter((t) => !taken.has(t.windowId));
    return (free.find((t) => isTaskSpaceUrl(t.url)) ?? free[0])?.windowId;
}

/**
 * Forget tabs that no longer exist, and close those whose saved entry was deleted, e.g. on another computer.
 * Tabs in `closing` were just closed by the user: their event is waiting for us to finish and still needs the link.
 */
async function dropStaleLinks(open: Set<number | undefined>, closing: Set<number | undefined>, saved: Record<EntityId, TabItem>): Promise<void> {
    const { tabs, setAside } = await tabSession.read();
    for (const id of [...Object.keys(tabs), ...Object.keys(setAside)].map(Number)) {
        if (!open.has(id) && !closing.has(id)) await tabSession.forget(id);
    }
    await closeTabs(Object.keys(tabs).map(Number).filter((id) => open.has(id) && !saved[tabs[id]]));
}

/** Close browser tabs without removing them from their group. */
async function closeTabs(chromeTabIds: number[]): Promise<void> {
    if (chromeTabIds.length === 0) return;
    await tabSession.setAside(chromeTabIds);
    const closing = chromeTabIds.map((id) => chrome.tabs.remove(id).catch((err) => errorLogger.log(err, { context: 'close_tab' })));
    // A page asking "Leave site?" must not hold up every other tab operation
    await Promise.race([Promise.all(closing), new Promise((resolve) => setTimeout(resolve, CLOSE_TIMEOUT_MS))]);
}

async function openSavedTab(tab: { id: EntityId; url: string }, windowId: number | undefined, active: boolean): Promise<number | undefined> {
    const created = await chrome.tabs.create({ url: tab.url, windowId, active });
    if (created.id != null) await tabSession.link(created.id, tab.id);
    return created.id;
}

async function showTab(chromeTabId: number, windowId?: number): Promise<void> {
    const { hiddenWindowId } = await tabSession.read();
    if (hiddenWindowId != null && (await chrome.tabs.get(chromeTabId)).windowId === hiddenWindowId) {
        await moveTabs([chromeTabId], await pickWindow(await chrome.tabs.query({}), '', windowId));
    }
    const tab = await chrome.tabs.update(chromeTabId, { active: true });
    if (tab?.windowId != null) await chrome.windows.update(tab.windowId, { focused: true });
}

/** The tab the user is looking at is about to be hidden: show the group's last used tab, or TaskSpace if it has none. */
async function stepAside(windowId: number | undefined, groupTabIds: number[]): Promise<void> {
    const inWindow = (await chrome.tabs.query({})).filter((t) => t.windowId === windowId);
    const { lastUsed: times } = await tabSession.read();
    const lastUsed = inWindow.filter((t) => groupTabIds.includes(t.id!)).sort((a, b) => (times[b.id!] ?? 0) - (times[a.id!] ?? 0))[0];
    const next = lastUsed ?? inWindow.find((t) => isTaskSpaceUrl(t.url));
    if (next?.id != null) await chrome.tabs.update(next.id, { active: true });
    else await chrome.tabs.create({ url: CONFIG.WEBSITE_URL + '/app', windowId, pinned: true, index: 0, active: true });
}

async function switchGroup(
    { groupId, windowId }: FocusRequest,
    isLatest: () => boolean,
    openWhenAsked: Promise<chrome.tabs.Tab[]>,
    /** Only gather this group's tabs in its window, and leave the group on screen as it is */
    besideOthers = false,
): Promise<{ success: boolean; error?: string }> {
    const sync = SyncManager.getInstance();
    await sync.push();
    const pulled = await sync.pull();
    if (!isLatest()) return { success: true };

    // Without the server we can only show what we last knew; do it again once signed in
    if (!besideOthers) await tabSession.setPendingFocus(pulled ? null : { groupId, windowId });

    let state = await sync.getDerivedState();
    if (!state.groups[groupId]) {
        return { success: false, error: 'Group not available' };
    }

    const browserTabs = await chrome.tabs.query({});
    const targetWindow = await pickWindow(browserTabs, groupId, windowId);
    const before = new Set((await openWhenAsked).map((t) => t.id));
    await dropStaleLinks(new Set(browserTabs.map((t) => t.id)), before, state.tabs);

    // Tabs we were not tracking belong to the group that was on screen; with none, this group takes them in.
    // Tabs opened after the switch was asked for are already meant for this group.
    const { focusedGroupId } = await tabSession.read();
    const owner = focusedGroupId && state.groups[focusedGroupId] ? focusedGroupId : groupId;
    const here = (tab: chrome.tabs.Tab) => tab.windowId === targetWindow;
    for (const tab of [...browserTabs.filter(here), ...browserTabs.filter((t) => !here(t))]) {
        // Leave unknown tabs in other windows alone
        await adoptTab(tab, before.has(tab.id) ? owner : groupId, { anyGroup: true, reconnectOnly: !here(tab) });
    }

    state = await sync.getDerivedState();
    const byId = new Map(browserTabs.map((t) => [t.id, t]));
    const { ownWindows, hiddenWindowId, ...session } = await tabSession.read();
    const links = { ...session.tabs }; // a copy: tabs opened below are added to the session's own

    const openByGroup = new Map<EntityId, number>();
    const toHide: number[] = [];
    for (const [id, savedId] of Object.entries(links)) {
        const tab = byId.get(Number(id));
        const itsGroup = state.tabs[savedId]?.groupId;
        if (itsGroup === groupId) openByGroup.set(savedId, Number(id));
        else if (tab && !tab.pinned && tab.windowId !== hiddenWindowId && !(itsGroup in ownWindows)) toHide.push(Number(id));
    }

    const groupTabs = [...(buildTabsByGroupIndex(state).get(groupId) ?? [])].sort((a, b) => a.order - b.order);
    for (const tab of groupTabs) {
        const open = byId.get(openByGroup.get(tab.id));
        if (open?.windowId === hiddenWindowId && savableUrl(open) && savableUrl(open) !== tab.url) {
            // Changed on another computer while it was hidden here
            await chrome.tabs.update(open.id!, { url: tab.url }).catch((err) => errorLogger.log(err as Error, { context: 'update_hidden_tab' }));
        }
        if (openByGroup.has(tab.id) || !/^https?:/.test(tab.url)) continue;
        try {
            const id = await openSavedTab(tab, targetWindow, false);
            if (id != null) openByGroup.set(tab.id, id);
        } catch (err) {
            errorLogger.log(err as Error, { context: 'reopen_tab', url: tab.url });
        }
    }

    // Match the tab strip to the saved order, after TaskSpace and pinned tabs. Links can outlive a tab closed just now.
    const shown = groupTabs.map((t) => openByGroup.get(t.id))
        .filter((id): id is number => id != null && !(id in links && !byId.has(id)) && !byId.get(id)?.pinned);
    await moveTabs(shown, targetWindow);
    if (besideOthers) return { success: true };

    // Only now, because a window closes when its last tab leaves
    const left = browserTabs.find((t) => t.active && here(t));
    if (left?.id != null && toHide.includes(left.id)) await stepAside(targetWindow, shown);
    await hideTabs(toHide);

    // Its own window comes to the front, but not when the app only asks again after a reload
    if (targetWindow != null && ownWindows[groupId] === targetWindow && focusedGroupId !== groupId) {
        await chrome.windows.update(targetWindow, { focused: true });
    }
    await tabSession.setFocusedGroup(groupId);
    telemetry.track('focus_group_complete', { groupId });
    return { success: true };
}

/** Call inside exclusive(), so tabs opened before the change still go to the previous group. */
async function setActive(groupId: EntityId | null): Promise<void> {
    await tabSession.setActiveGroup(groupId);
    if ((await tabSession.read()).pendingFocus?.groupId !== groupId) await tabSession.setPendingFocus(null);
}

export const tabControl = {
    /** Choose where new tabs are saved, without touching the open ones. */
    async setActiveGroup(groupId: EntityId | null): Promise<void> {
        await exclusive(() => setActive(groupId));
    },

    /** Show a group's tabs. If several switches are requested in a row, only the last one runs. */
    async focusGroup(request: FocusRequest): Promise<{ success: boolean; error?: string }> {
        const turn = ++latestFocus;
        const isLatest = () => turn === latestFocus;
        const openWhenAsked = chrome.tabs.query({});
        telemetry.track('focus_group_start', { groupId: request.groupId });
        return exclusive(async () => {
            await setActive(request.groupId);
            return isLatest() ? switchGroup(request, isLatest, openWhenAsked) : { success: true };
        });
    },

    /** Give a group a window to itself. It keeps that window until the window is closed. */
    async openInOwnWindow(groupId: EntityId): Promise<{ success: boolean; error?: string }> {
        const { ownWindows } = await tabSession.read();
        if (ownWindows[groupId] == null) {
            const created = await chrome.windows.create({ focused: true });
            if (created?.id == null) return { success: false, error: 'Could not open a window' };
            const blank = created.tabs?.[0]?.id;
            const openWhenAsked = chrome.tabs.query({});
            const result = await exclusive(async () => {
                await tabSession.setOwnWindow(groupId, created.id!);
                return switchGroup({ groupId }, () => true, openWhenAsked, true);
            });
            const others = (await chrome.tabs.query({ windowId: created.id })).filter((t) => t.id !== blank);
            if (blank != null && others.length > 0) await chrome.tabs.remove(blank).catch(() => {});
            return result;
        }
        await chrome.windows.update(ownWindows[groupId], { focused: true });
        return { success: true };
    },

    /** Hide the tabs of the group on screen without showing another one. */
    async hideGroup(): Promise<void> {
        latestFocus++; // a switch that is still waiting is no longer wanted
        await exclusive(async () => {
            const state = await SyncManager.getInstance().getDerivedState();
            const { tabs, ownWindows, hiddenWindowId } = await tabSession.read();
            const visible = (await chrome.tabs.query({})).filter((t) => t.id != null && tabs[t.id] && !t.pinned
                && t.windowId !== hiddenWindowId && !(state.tabs[tabs[t.id]]?.groupId in ownWindows));
            await hideTabs(visible.map((t) => t.id!));
            await tabSession.setFocusedGroup(null);
        });
    },

    /** Without another window in sight Chrome looks closed, so the hidden one must not stay behind. */
    async windowClosed(windowId: number): Promise<void> {
        await exclusive(async () => {
            await tabSession.forgetWindow(windowId);
            const { hiddenWindowId } = await tabSession.read();
            const windows = await chrome.windows.getAll({ windowTypes: ['normal'] });
            if (windows.length > 0 && windows.every((w) => w.id === hiddenWindowId)) await closeHiddenWindow();
        });
    },

    /** Focus a saved tab if it is open, otherwise open it. */
    async openOrFocus(url: string, savedId?: EntityId, windowId?: number): Promise<void> {
        await exclusive(async () => {
            const linked = savedId ? await tabSession.chromeIdFor(savedId) : undefined;
            if (linked != null) return showTab(linked, windowId);

            const { tabs: links } = await tabSession.read();
            const existing = (await chrome.tabs.query({})).find((t) => t.id != null && t.url === url && (!savedId || !links[t.id]));
            if (existing?.id != null) {
                if (savedId) await tabSession.link(existing.id, savedId);
                return showTab(existing.id, windowId);
            }
            if (savedId) await openSavedTab({ id: savedId, url }, windowId, true);
            else await chrome.tabs.create({ url, windowId, active: true });
        });
    },

    /** The user removed these saved tabs in TaskSpace: close them and forget them. */
    async closeSavedTabs(savedIds: EntityId[]): Promise<void> {
        await exclusive(async () => {
            for (const savedId of savedIds) {
                const chromeTabId = await tabSession.chromeIdFor(savedId);
                if (chromeTabId != null) await closeTabs([chromeTabId]);
                await removeSavedTab(savedId);
            }
        });
    },

    /** The user deleted a group in TaskSpace: close whatever it had open. */
    async closeGroupTabs(groupId: EntityId): Promise<void> {
        await exclusive(async () => {
            const state = await SyncManager.getInstance().getDerivedState();
            const session = await tabSession.read();
            const open = Object.entries(session.tabs).filter(([, savedId]) => state.tabs[savedId]?.groupId === groupId);
            await closeTabs(open.map(([id]) => Number(id)));
            if (session.activeGroupId === groupId) await tabSession.setActiveGroup(null);
            if (session.focusedGroupId === groupId) await tabSession.setFocusedGroup(null);
        });
    },

    /** TaskSpace changed saved tabs directly: reload them and hide any that moved out of the group on screen. */
    async refresh(): Promise<void> {
        await exclusive(async () => {
            const sync = SyncManager.getInstance();
            const before = await sync.getDerivedState();
            await sync.push();
            if (!(await sync.pull())) return;
            const after = await sync.getDerivedState();
            const { tabs, focusedGroupId } = await tabSession.read();
            const movedOut = Object.entries(tabs).filter(([, savedId]) =>
                before.tabs[savedId]?.groupId === focusedGroupId && after.tabs[savedId] && after.tabs[savedId].groupId !== focusedGroupId);
            await hideTabs(movedOut.map(([id]) => Number(id)));
        });
    },
};
