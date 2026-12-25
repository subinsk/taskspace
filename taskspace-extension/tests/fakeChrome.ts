import { vi } from 'vitest';

type Listener = (...args: any[]) => void;

function event() {
    const listeners: Listener[] = [];
    return { addListener: (l: Listener) => { listeners.push(l); }, fire: (...args: any[]) => listeners.forEach((l) => l(...args)) };
}

function storageArea() {
    let data: Record<string, any> = {};
    const pick = (keys: null | string | string[]) => (keys === null ? Object.keys(data) : [keys].flat());
    return {
        get: async (keys: null | string | string[]) => structuredClone(Object.fromEntries(pick(keys).filter((k) => k in data).map((k) => [k, data[k]]))),
        set: async (values: Record<string, any>) => { data = { ...data, ...structuredClone(values) }; },
        remove: async (keys: string | string[]) => { for (const k of [keys].flat()) delete data[k]; },
    };
}

/** A small working browser: tabs really open, close and fire events, and storage really stores. */
export function installFakeChrome() {
    let nextId = 100;
    let macFullScreen = false;
    const tabs = new Map<number, any>();
    const windows = new Map<number, any>([[1, { id: 1, state: 'normal', focused: true }], [2, { id: 2, state: 'normal' }]]);
    const windowRemoved = event();
    const events = { onCreated: event(), onUpdated: event(), onRemoved: event(), onReplaced: event() };

    const create = async (props: any) => {
        const tab = { lastAccessed: props.lastAccessed, id: nextId++, windowId: props.windowId ?? 1, index: tabs.size, pinned: !!props.pinned, active: !!props.active, title: props.url, url: props.url };
        tabs.set(tab.id, tab);
        events.onCreated.fire({ ...tab });
        return { ...tab };
    };
    const close = (id: number, isWindowClosing = false) => {
        if (!tabs.delete(id)) throw new Error(`No tab with id: ${id}`);
        events.onRemoved.fire(id, { isWindowClosing, windowId: 1 });
    };

    /** Chrome closes a window when its last tab leaves. Windows 1 and 2 stay: think of a TaskSpace tab in them. */
    const dropIfEmpty = (windowId: number) => {
        if (windowId <= 2 || [...tabs.values()].some((t) => t.windowId === windowId) || !windows.delete(windowId)) return;
        windowRemoved.fire(windowId);
    };
    const move = async (ids: number | number[], { windowId }: any) => {
        for (const id of [ids].flat()) {
            const tab = tabs.get(id);
            if (!tab) throw new Error(`No tab with id: ${id}`);
            if (windowId != null && !windows.has(windowId)) throw new Error(`No window with id: ${windowId}`);
            const from = tab.windowId;
            tabs.delete(id);
            tabs.set(id, { ...tab, windowId: windowId ?? from, lastAccessed: Date.now() - id }); // to the end, and Chrome counts it as looked at
            if (from !== tabs.get(id).windowId) dropIfEmpty(from);
        }
    };
    const needWindow = (id: number) => {
        if (!windows.has(id)) throw new Error(`No window with id: ${id}`);
        return windows.get(id);
    };

    const chrome = {
        runtime: { id: 'test' , sendMessage: vi.fn(async () => {}) },
        alarms: { create: vi.fn(), onAlarm: event() },
        storage: { local: storageArea(), session: storageArea() },
        windows: {
            onRemoved: windowRemoved,
            create: async ({ tabId, state = 'normal', focused }: any) => {
                // Chrome on a Mac in full screen shows a window that was asked for with focused: false, whatever its state
                const shown = macFullScreen && focused === false;
                const win = { id: nextId++, state: shown ? 'fullscreen' : state, shown };
                windows.set(win.id, win);
                if (tabId != null) await move(tabId, { windowId: win.id });
                else await create({ url: 'chrome://newtab/', windowId: win.id, active: true });
                return { ...win, tabs: [...tabs.values()].filter((t) => t.windowId === win.id) };
            },
            get: async (id: number) => ({ ...needWindow(id) }),
            getAll: async () => [...windows.values()].map((w) => ({ ...w })),
            update: vi.fn(async (id: number, props: any) => {
                // ...and while it is still opening, it cannot be minimized either
                if (needWindow(id).shown) return { ...Object.assign(needWindow(id), { state: 'normal', shown: false }) };
                return { ...Object.assign(needWindow(id), props) };
            }),
            remove: async (id: number) => {
                needWindow(id);
                for (const t of [...tabs.values()]) if (t.windowId === id) close(t.id, true);
                windows.delete(id);
                windowRemoved.fire(id);
            },
        },
        tabs: {
            ...events,
            create,
            query: async ({ windowId }: any = {}) => [...tabs.values()].filter((t) => windowId == null || t.windowId === windowId).map((t) => ({ ...t })),
            get: async (id: number) => {
                if (!tabs.has(id)) throw new Error(`No tab with id: ${id}`);
                return { ...tabs.get(id) };
            },
            remove: async (ids: number | number[]) => { for (const id of [ids].flat()) close(id); },
            move,
            update: async (id: number, props: any) => Object.assign(tabs.get(id), props),
        },
    };
    (globalThis as any).chrome = chrome;

    return {
        open: (url: string, props = {}) => create({ url, ...props }),
        close,
        navigate: (id: number, url: string, title = url) => {
            Object.assign(tabs.get(id), { url, title });
            events.onUpdated.fire(id, { url }, tabs.get(id));
            events.onUpdated.fire(id, { title }, tabs.get(id));
        },
        useMacFullScreen: () => { macFullScreen = true; },
        /** Tabs in sight, optionally of one window */
        urls: (windowId?: number) => [...tabs.values()]
            .filter((t) => windows.get(t.windowId)?.state !== 'minimized' && (windowId == null || t.windowId === windowId)).map((t) => t.url),
        hidden: () => [...tabs.values()].filter((t) => windows.get(t.windowId)?.state === 'minimized').map((t) => t.url),
        windows,
    };
}
