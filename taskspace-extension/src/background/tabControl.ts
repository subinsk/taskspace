import type { EntityId, TabItem } from '../shared/models/types';
import { errorLogger } from '../shared/errorLogger';
import { telemetry } from '../shared/telemetry';
import { buildTabsByGroupIndex } from '../shared/utils/domainIndex';
import { isTaskSpaceUrl } from '../shared/utils/taskspaceUrl';
import { SyncManager } from './sync/syncManager';
import { exclusive, tabSession, type FocusRequest } from './tabSession';
import { adoptTab, removeSavedTab } from './tabTracker';

/**
 * Workona-style tab control: the browser shows only the focused group's tabs.
 * Switching closes the previous group's tabs (they stay saved) and reopens the next group's.
 */

const CLOSE_TIMEOUT_MS = 1500;

let latestFocus = 0;

async function pickWindow(tabs: chrome.tabs.Tab[], windowId?: number): Promise<number | undefined> {
    if (windowId != null && tabs.some((t) => t.windowId === windowId)) return windowId;
    return (tabs.find((t) => isTaskSpaceUrl(t.url)) ?? tabs[0])?.windowId;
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
    await putAway(Object.keys(tabs).map(Number).filter((id) => open.has(id) && !saved[tabs[id]]));
}

/** Close browser tabs without removing them from their group. */
async function putAway(chromeTabIds: number[]): Promise<void> {
    if (chromeTabIds.length === 0) return;
    await tabSession.setAside(chromeTabIds);
    const closing = chromeTabIds.map((id) => chrome.tabs.remove(id).catch((err) => errorLogger.log(err, { context: 'put_away_tab' })));
    // A page asking "Leave site?" must not hold up every other tab operation
    await Promise.race([Promise.all(closing), new Promise((resolve) => setTimeout(resolve, CLOSE_TIMEOUT_MS))]);
}

async function openSavedTab(tab: { id: EntityId; url: string }, windowId: number | undefined, active: boolean): Promise<number | undefined> {
    const created = await chrome.tabs.create({ url: tab.url, windowId, active });
    if (created.id != null) await tabSession.link(created.id, tab.id);
    return created.id;
}

async function showTab(chromeTabId: number): Promise<void> {
    const tab = await chrome.tabs.update(chromeTabId, { active: true });
    if (tab?.windowId != null) await chrome.windows.update(tab.windowId, { focused: true });
}

async function switchGroup(
    { groupId, windowId }: FocusRequest,
    isLatest: () => boolean,
    openWhenAsked: Promise<chrome.tabs.Tab[]>,
): Promise<{ success: boolean; error?: string }> {
    const sync = SyncManager.getInstance();
    await sync.push();
    const pulled = await sync.pull();
    if (!isLatest()) return { success: true };

    // Without the server we can only show what we last knew; do it again once signed in
    await tabSession.setPendingFocus(pulled ? null : { groupId, windowId });

    let state = await sync.getDerivedState();
    if (!state.groups[groupId]) {
        return { success: false, error: 'Group not available' };
    }

    const browserTabs = await chrome.tabs.query({});
    const targetWindow = await pickWindow(browserTabs, windowId);
    const before = new Set((await openWhenAsked).map((t) => t.id));
    await dropStaleLinks(new Set(browserTabs.map((t) => t.id)), before, state.tabs);

    // Tabs we were not tracking belong to the group that was on screen; with none, this group takes them in.
    // Tabs opened after the switch was asked for are already meant for this group.
    const { focusedGroupId } = await tabSession.read();
    const owner = focusedGroupId && state.groups[focusedGroupId] ? focusedGroupId : groupId;
    for (const tab of browserTabs) {
        // Leave unknown tabs in other windows alone
        await adoptTab(tab, before.has(tab.id) ? owner : groupId, { anyGroup: true, reconnectOnly: tab.windowId !== targetWindow });
    }

    state = await sync.getDerivedState();
    const byId = new Map(browserTabs.map((t) => [t.id, t]));
    const links = Object.entries((await tabSession.read()).tabs).map(([id, savedId]) => ({ chromeTabId: Number(id), savedId }));

    const openByGroup = new Map<EntityId, number>();
    const toPutAway: number[] = [];
    for (const { chromeTabId, savedId } of links) {
        if (state.tabs[savedId]?.groupId === groupId) openByGroup.set(savedId, chromeTabId);
        else if (byId.has(chromeTabId) && !byId.get(chromeTabId)!.pinned) toPutAway.push(chromeTabId);
    }
    await putAway(toPutAway);

    const groupTabs = [...(buildTabsByGroupIndex(state).get(groupId) ?? [])].sort((a, b) => a.order - b.order);
    for (const tab of groupTabs) {
        if (openByGroup.has(tab.id) || !/^https?:/.test(tab.url)) continue;
        try {
            const id = await openSavedTab(tab, targetWindow, false);
            if (id != null) openByGroup.set(tab.id, id);
        } catch (err) {
            errorLogger.log(err as Error, { context: 'reopen_tab', url: tab.url });
        }
    }

    // Match the tab strip to the saved order, after TaskSpace and pinned tabs. One closed tab would fail the whole move.
    const closed = new Set(links.map((l) => l.chromeTabId).filter((id) => !byId.has(id)));
    const ordered = groupTabs.map((t) => openByGroup.get(t.id))
        .filter((id): id is number => id != null && !closed.has(id) && !byId.get(id)?.pinned);
    if (ordered.length > 0) {
        await chrome.tabs.move(ordered, { windowId: targetWindow, index: -1 })
            .catch((err) => errorLogger.log(err as Error, { context: 'order_tabs' }));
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

    /** Focus a saved tab if it is open, otherwise open it. */
    async openOrFocus(url: string, savedId?: EntityId, windowId?: number): Promise<void> {
        await exclusive(async () => {
            const linked = savedId ? await tabSession.chromeIdFor(savedId) : undefined;
            if (linked != null) return showTab(linked);

            const { tabs: links } = await tabSession.read();
            const existing = (await chrome.tabs.query({})).find((t) => t.id != null && t.url === url && (!savedId || !links[t.id]));
            if (existing?.id != null) {
                if (savedId) await tabSession.link(existing.id, savedId);
                return showTab(existing.id);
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
                if (chromeTabId != null) await putAway([chromeTabId]);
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
            await putAway(open.map(([id]) => Number(id)));
            if (session.activeGroupId === groupId) await tabSession.setActiveGroup(null);
            if (session.focusedGroupId === groupId) await tabSession.setFocusedGroup(null);
        });
    },

    /** TaskSpace changed saved tabs directly: reload them and put away any that moved out of the group on screen. */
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
            await putAway(movedOut.map(([id]) => Number(id)));
        });
    },
};
