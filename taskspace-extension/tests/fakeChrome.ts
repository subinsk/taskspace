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
    const tabs = new Map<number, any>();
    const events = { onCreated: event(), onUpdated: event(), onRemoved: event(), onReplaced: event() };

    const create = async (props: any) => {
        const tab = { id: nextId++, windowId: props.windowId ?? 1, index: tabs.size, pinned: !!props.pinned, active: !!props.active, title: props.url, url: props.url };
        tabs.set(tab.id, tab);
        events.onCreated.fire({ ...tab });
        return { ...tab };
    };
    const close = (id: number, isWindowClosing = false) => {
        if (!tabs.delete(id)) throw new Error(`No tab with id: ${id}`);
        events.onRemoved.fire(id, { isWindowClosing, windowId: 1 });
    };

    const chrome = {
        runtime: { id: 'test' , sendMessage: vi.fn(async () => {}) },
        alarms: { create: vi.fn(), onAlarm: event() },
        storage: { local: storageArea(), session: storageArea() },
        windows: { update: vi.fn(async () => {}) },
        tabs: {
            ...events,
            create,
            query: async () => [...tabs.values()].map((t) => ({ ...t })),
            get: async (id: number) => {
                if (!tabs.has(id)) throw new Error(`No tab with id: ${id}`);
                return { ...tabs.get(id) };
            },
            remove: async (ids: number | number[]) => { for (const id of [ids].flat()) close(id); },
            move: async () => {},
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
        urls: () => [...tabs.values()].map((t) => t.url),
    };
}
