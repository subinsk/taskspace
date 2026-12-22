import { vi } from 'vitest';

/** Stands in for the backend at the fetch level, with the same version checks. */
export function installFakeServer() {
    const db = { groups: ['A', 'B'], tabs: new Map<string, any>() };
    let failure: 'offline' | number | null = null;
    const calls = { mutate: 0 };
    const seen = new Map<string, number>();
    let loseReply = false;
    const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
        if (failure === 'offline') throw new TypeError('Failed to fetch');
        if (failure) return reply(failure, { error: 'nope' });

        if (url.includes('/sync/pull')) {
            return reply(200, {
                changes: {
                    workspaces: [{ id: 'W', title: 'Work', order_index: 0, updated_at: null }],
                    groups: db.groups.map((id, i) => ({ id, workspace_id: 'W', title: id, order_index: i, updated_at: null })),
                    tabs: [...db.tabs.values()],
                },
                timestamp: 1,
            });
        }

        calls.mutate++;
        const [m] = JSON.parse(init.body as string).mutations;
        const tab = db.tabs.get(m.entityId);
        if (seen.has(m.intentId)) return reply(200, { results: [{ success: true, entityId: m.entityId, newVersion: m.version }] });
        if (m.type === 'ADD_TAB') {
            if (!db.groups.includes(m.payload.groupId)) return reply(409, { error: 'Group not found' });
            db.tabs.set(m.entityId, { id: m.entityId, group_id: m.payload.groupId, title: m.payload.title, url: m.payload.url, favicon: null, order_index: db.tabs.size, version: 1, updated_at: null });
            seen.set(m.intentId, 1);
            if (loseReply) {
                loseReply = false;
                throw new TypeError('Failed to fetch');
            }
            return reply(200, { results: [{ success: true, entityId: m.entityId, newVersion: 1 }] });
        }
        if (m.type === 'REMOVE_TAB') {
            db.tabs.delete(m.entityId);
            return reply(200, { results: [{ success: true, entityId: m.entityId }] });
        }
        if (!tab) return reply(409, { error: 'Tab not found' });
        if (tab.version !== m.version) return reply(409, { error: 'Version conflict', conflict: { version: tab.version } });
        Object.assign(tab, m.payload.title && { title: m.payload.title }, m.payload.url && { url: m.payload.url }, { version: tab.version + 1 });
        return reply(200, { results: [{ success: true, entityId: m.entityId, newVersion: tab.version }] });
    }));

    return {
        db,
        calls,
        fail: (how: typeof failure) => { failure = how; },
        loseNextReply: () => { loseReply = true; },
        urls: (group: string) => [...db.tabs.values()].filter((t) => t.group_id === group).map((t) => t.url),
    };
}
