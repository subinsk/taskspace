/**
 * What this browser session knows about open tabs: which Chrome tab shows which saved tab,
 * and which group is active. This is the only place that link is stored.
 *
 * Kept in chrome.storage.session because Chrome tab ids are only valid until the browser closes,
 * and because the service worker is stopped after ~30s idle and loses its memory.
 */

const KEY = 'taskspace_tab_session';

export interface FocusRequest {
    groupId: string;
    windowId?: number;
}

interface TabSessionData {
    /** Chrome tab id -> saved tab id */
    tabs: Record<number, string>;
    /** New browser tabs are saved to this group */
    activeGroupId: string | null;
    /** The group whose tabs are currently shown in the browser */
    focusedGroupId: string | null;
    /** The group shown before that one */
    previousGroupId: string | null;
    /** Minimized window that holds the open tabs of groups that are not shown */
    hiddenWindowId: number | null;
    /** When a hidden tab was last looked at: Chrome tab id -> time. Moving tabs changes what Chrome itself says */
    lastUsed: Record<number, number>;
    /** Groups that have a window to themselves: group id -> Chrome window id */
    ownWindows: Record<string, number>;
    /**
     * Tabs we are done with but that may still be open: a page can refuse to close, or belong to a previous account.
     * Chrome tab id -> saved tab id, or '' if it must never be saved.
     */
    setAside: Record<number, string>;
    /** A switch that could not run yet (signed out or offline); replayed after sign-in */
    pendingFocus: FocusRequest | null;
}

const empty = (): TabSessionData => ({ tabs: {}, activeGroupId: null, focusedGroupId: null, previousGroupId: null, hiddenWindowId: null, lastUsed: {}, ownWindows: {}, setAside: {}, pendingFocus: null });

let loaded: Promise<TabSessionData> | null = null;

function load(): Promise<TabSessionData> {
    loaded ??= chrome.storage.session.get(KEY).then((r) => ({ ...empty(), ...(r[KEY] as Partial<TabSessionData> | undefined) }));
    return loaded;
}

async function update(change: (data: TabSessionData) => void): Promise<void> {
    const data = await load();
    change(data);
    await chrome.storage.session.set({ [KEY]: data });
}

export const tabSession = {
    read: load,

    async savedIdFor(chromeTabId: number): Promise<string | undefined> {
        return (await load()).tabs[chromeTabId];
    },

    async chromeIdFor(savedId: string): Promise<number | undefined> {
        const hit = Object.entries((await load()).tabs).find(([, id]) => id === savedId);
        return hit ? Number(hit[0]) : undefined;
    },

    link: (chromeTabId: number, savedId: string) => update((d) => { d.tabs[chromeTabId] = savedId; }),

    unlink: (chromeTabIds: number[]) => update((d) => { for (const id of chromeTabIds) delete d.tabs[id]; }),

    /** Stop tracking these tabs. Their closing will not count as the user removing them. */
    setAside: (chromeTabIds: number[], neverSave = false) => update((d) => {
        for (const id of chromeTabIds) {
            d.setAside[id] = neverSave ? '' : (d.tabs[id] ?? '');
            delete d.tabs[id];
        }
    }),

    /** The browser tab is gone. */
    forget: (chromeTabId: number) => update((d) => {
        delete d.tabs[chromeTabId];
        delete d.setAside[chromeTabId];
        delete d.lastUsed[chromeTabId];
    }),

    unlinkSaved: (savedId: string) => update((d) => {
        for (const [id, saved] of Object.entries(d.tabs)) if (saved === savedId) delete d.tabs[Number(id)];
    }),

    setActiveGroup: (groupId: string | null) => update((d) => { d.activeGroupId = groupId; }),
    setFocusedGroup: (groupId: string | null) => update((d) => {
        if (d.focusedGroupId && d.focusedGroupId !== groupId) d.previousGroupId = d.focusedGroupId;
        d.focusedGroupId = groupId;
    }),
    noteLastUsed: (times: Record<number, number>) => update((d) => { Object.assign(d.lastUsed, times); }),
    setHiddenWindow: (windowId: number | null) => update((d) => { d.hiddenWindowId = windowId; }),
    setOwnWindow: (groupId: string, windowId: number) => update((d) => { d.ownWindows[groupId] = windowId; }),
    /** From now on these are ordinary windows. */
    clearOwnWindows: () => update((d) => { d.ownWindows = {}; }),

    /** The window is gone. */
    forgetWindow: (windowId: number) => update((d) => {
        if (d.hiddenWindowId === windowId) d.hiddenWindowId = null;
        for (const [groupId, id] of Object.entries(d.ownWindows)) if (id === windowId) delete d.ownWindows[groupId];
    }),
    setPendingFocus: (request: FocusRequest | null) => update((d) => { d.pendingFocus = request; }),
};

let tail: Promise<unknown> = Promise.resolve();

/**
 * Run tab work one piece at a time. Chrome fires created/updated/removed events while a group switch is
 * still opening and closing tabs; running them in order means each one sees the finished result of the last.
 * Do not call this from inside another exclusive() callback: it would wait for itself.
 */
export function exclusive<T>(work: () => Promise<T>): Promise<T> {
    const run = tail.then(work, work);
    tail = run.catch(() => {});
    return run;
}
