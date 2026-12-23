/**
 * Tab tracking, group switching and sync, run for real against a fake browser and a fake server.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { installFakeChrome } from '../fakeChrome';
import { installFakeServer } from '../fakeServer';

const url = (p: string) => `https://site.test/${p}`;

let browser: ReturnType<typeof installFakeChrome>;
let server: ReturnType<typeof installFakeServer>;
let ext: Awaited<ReturnType<typeof boot>>;

/** Load the background code fresh, as Chrome does when it starts the service worker. */
async function boot() {
    vi.resetModules();
    const { tabTracker } = await import('../../src/background/tabTracker');
    const { tabControl } = await import('../../src/background/tabControl');
    const { tabSession, exclusive } = await import('../../src/background/tabSession');
    const { SyncManager } = await import('../../src/background/sync/syncManager');
    const { setAuth } = await import('../../src/background/auth');
    tabTracker.init();
    const sync = SyncManager.getInstance();
    sync.start();
    return { tabControl, tabSession, sync, setAuth, idle: () => exclusive(async () => {}) };
}

/** Let queued tab events finish and send everything. */
async function settle() {
    await ext.idle();
    await ext.sync.push();
}

async function enter(groupId: string) {
    return ext.tabControl.focusGroup({ groupId });
}

beforeEach(async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    browser = installFakeChrome();
    server = installFakeServer();
    ext = await boot();
    await ext.setAuth('token', { id: 'user-1' });
});

afterEach(() => vi.restoreAllMocks());

describe('tracking', () => {
    it('saves a new tab once', async () => {
        await enter('A');
        await browser.open(url('1'));
        await settle();
        expect(server.urls('A')).toEqual([url('1')]);
    });

    it('sends one request for the several events of a page load', async () => {
        await enter('A');
        const tab = await browser.open(url('1'));
        await settle();
        const before = server.calls.mutate;
        browser.navigate(tab.id, url('2'), 'Two');
        await settle();
        expect(server.calls.mutate - before).toBe(1);
        expect(server.urls('A')).toEqual([url('2')]);
    });

    it('removes a tab the user closes, but keeps tabs of a closing window', async () => {
        await enter('A');
        const one = await browser.open(url('1'));
        const two = await browser.open(url('2'));
        await settle();
        browser.close(one.id);
        browser.close(two.id, true);
        await settle();
        expect(server.urls('A')).toEqual([url('2')]);
    });

    it('ignores TaskSpace, pinned and internal pages', async () => {
        await enter('A');
        await browser.open('http://localhost:3000/app');
        await browser.open(url('pinned'), { pinned: true });
        await browser.open('chrome://settings');
        await settle();
        expect(server.urls('A')).toEqual([]);
    });

    it('keeps the saved address when the tab goes to an internal page', async () => {
        await enter('A');
        const tab = await browser.open(url('1'));
        browser.navigate(tab.id, 'chrome://newtab/');
        await settle();
        expect(server.urls('A')).toEqual([url('1')]);
    });

    it('keeps tracking after the service worker restarts', async () => {
        await enter('A');
        const tab = await browser.open(url('1'));
        await settle();
        ext = await boot();
        browser.navigate(tab.id, url('1b'));
        await settle();
        expect(server.urls('A')).toEqual([url('1b')]);
    });
});

describe('tracking edge cases', () => {
    it('leaves the saved tab alone when its browser tab is used to open TaskSpace', async () => {
        await enter('A');
        const tab = await browser.open(url('a'));
        await settle();
        browser.navigate(tab.id, 'http://localhost:3000/app');
        await enter('B');
        await settle();
        expect(server.urls('A')).toEqual([url('a')]);
        expect(browser.urls()).toEqual(['http://localhost:3000/app']);
    });

    it('keeps tabs saved when they are closed or used while signed out', async () => {
        await enter('A');
        const one = await browser.open(url('1'));
        const two = await browser.open(url('2'));
        await settle();
        await ext.setAuth(undefined);
        browser.close(one.id);
        browser.navigate(two.id, url('elsewhere'));
        await ext.idle();
        await ext.setAuth('token', { id: 'user-1' });
        await settle();
        expect(server.urls('A')).toEqual([url('1'), url('2')]);
    });
});

describe('switching', () => {
    it('keeps a tab saved in its own group when the page refuses to close', async () => {
        await enter('A');
        const stubborn = await browser.open(url('a'));
        const { chrome } = globalThis as any;
        const remove = chrome.tabs.remove;
        chrome.tabs.remove = async () => {};
        await enter('B');
        browser.navigate(stubborn.id, url('a'), 'New title');
        await settle();
        expect(server.urls('B')).toEqual([]);
        chrome.tabs.remove = remove;
        await enter('A');
        await settle();
        expect(browser.urls()).toEqual([url('a')]);
        expect(server.urls('A')).toEqual([url('a')]);
    });

    it('does not open tabs again that are already open in another window', async () => {
        await enter('A');
        await browser.open(url('a'), { windowId: 1 });
        await browser.open(url('other-window'), { windowId: 2 });
        await settle();
        await (globalThis as any).chrome.storage.session.remove('taskspace_tab_session'); // browser restarted
        ext = await boot();
        await browser.open(url('unrelated'), { windowId: 2 });
        await ext.tabControl.focusGroup({ groupId: 'A', windowId: 1 });
        await settle();
        expect(browser.urls()).toEqual([url('a'), url('other-window'), url('unrelated')]);
        expect(server.urls('A')).toEqual([url('a'), url('other-window')]);
    });

    it('closes a tab that was deleted on another computer instead of saving it again', async () => {
        await enter('A');
        await browser.open(url('a'));
        await settle();
        server.db.tabs.clear();
        await enter('A');
        await settle();
        expect(browser.urls()).toEqual([]);
        expect(server.urls('A')).toEqual([]);
    });

    it('puts one group away and brings the other back', async () => {
        await enter('A');
        await browser.open(url('a'));
        await enter('B');
        expect(browser.urls()).toEqual([]);
        await browser.open(url('b'));
        await enter('A');
        await settle();
        expect(browser.urls()).toEqual([url('a')]);
        expect(server.urls('A')).toEqual([url('a')]);
        expect(server.urls('B')).toEqual([url('b')]);
    });

    it('saves a tab opened while the switch is still running to the new group, and keeps it open', async () => {
        await enter('A');
        browser.open(url('before')); // its event has not been handled yet when the switch is asked for
        const switching = enter('B');
        const late = await browser.open(url('late'));
        await switching;
        await settle();
        expect(server.urls('A')).toEqual([url('before')]);
        expect(server.urls('B')).toEqual([url('late')]);
        expect(await chrome.tabs.get(late.id)).toMatchObject({ url: url('late') });
    });

    it('removes a tab closed while its group is being shown, instead of opening it again', async () => {
        await enter('A');
        const one = await browser.open(url('1'));
        await browser.open(url('2'));
        await settle();
        const showing = enter('A'); // as after reloading the app
        browser.close(one.id);
        await showing;
        await settle();
        expect(server.urls('A')).toEqual([url('2')]);
        expect((await chrome.tabs.query({})).filter((t) => t.url === url('1'))).toEqual([]);
    });

    it('runs only the last of several quick switches', async () => {
        await enter('A');
        await browser.open(url('a'));
        await settle();
        await Promise.all([enter('B'), enter('A'), enter('B'), enter('A')]);
        await settle();
        expect(browser.urls()).toEqual([url('a')]);
        expect(server.urls('A')).toEqual([url('a')]);
        expect(server.urls('B')).toEqual([]);
    });

    it('reconnects restored tabs instead of saving them again', async () => {
        await enter('A');
        await browser.open(url('a'));
        await settle();
        await (globalThis as any).chrome.storage.session.remove('taskspace_tab_session'); // browser restarted
        ext = await boot();
        await enter('A');
        await settle();
        expect(browser.urls()).toEqual([url('a')]);
        expect(server.urls('A')).toEqual([url('a')]);
    });

    it('switches using the local copy when the server is unreachable', async () => {
        await enter('A');
        await browser.open(url('a'));
        await settle();
        server.fail('offline');
        await enter('B');
        expect(browser.urls()).toEqual([]);
        await enter('A');
        expect(browser.urls()).toEqual([url('a')]);
    });
});

describe('sync', () => {
    it.each(['offline', 401, 429, 500, 503] as const)('keeps changes through %s and sends them later', async (how) => {
        await enter('A');
        server.fail(how);
        await browser.open(url('1'));
        for (let i = 0; i < 20; i++) await settle();
        server.fail(null);
        await settle();
        expect(server.urls('A')).toEqual([url('1')]);
    });

    it('applies its change on top when the server copy is newer', async () => {
        await enter('A');
        const tab = await browser.open(url('1'));
        await settle();
        [...server.db.tabs.values()][0].version = 7;
        browser.navigate(tab.id, url('2'));
        await settle();
        expect(server.urls('A')).toEqual([url('2')]);
    });

    it('does not lose an edit made after a send whose answer never arrived', async () => {
        await enter('A');
        server.loseNextReply();
        const tab = await browser.open(url('1'));
        await settle();
        browser.navigate(tab.id, url('2'));
        await settle();
        expect(server.urls('A')).toEqual([url('2')]);
    });

    it('is not blocked by a change the server refuses', async () => {
        await enter('A');
        const gone = await browser.open(url('gone'));
        await settle();
        server.db.tabs.clear();
        browser.navigate(gone.id, url('gone2'));
        await browser.open(url('next'));
        await settle();
        expect(server.urls('A')).toEqual([url('next')]);
    });

    it('does not lose a change queued while a pull is running', async () => {
        await enter('A');
        const pulling = ext.sync.pull();
        await browser.open(url('1'));
        await pulling;
        await settle();
        expect(server.urls('A')).toEqual([url('1')]);
    });
});

describe('accounts', () => {
    it('stops saving after sign-out', async () => {
        await enter('A');
        await ext.setAuth(undefined);
        await browser.open(url('private'));
        await ext.setAuth('token', { id: 'user-1' });
        await settle();
        expect(server.urls('A')).toEqual([]);
    });

    it('does not send one account\'s changes to another', async () => {
        await enter('A');
        server.fail('offline');
        await browser.open(url('first-user'));
        await settle();
        await ext.setAuth(undefined);
        server.fail(null);
        await ext.setAuth('other', { id: 'user-2' });
        await settle();
        expect(server.urls('A')).toEqual([]);
    });

    it('does not save tabs left open by one account into another', async () => {
        await enter('A');
        const left = await browser.open(url('first-user'));
        await settle();
        server.db.tabs.clear(); // the second account has nothing saved
        await ext.setAuth(undefined);
        await ext.setAuth('other', { id: 'user-2' });
        await enter('A');
        browser.navigate(left.id, url('first-user-2'));
        await settle();
        expect(server.urls('A')).toEqual([]);
    });

    it('replays a switch that was asked for before sign-in', async () => {
        server.db.tabs.set('t', { id: 't', group_id: 'A', title: 'T', url: url('t'), favicon: null, order_index: 0, version: 1, updated_at: null });
        await ext.setAuth(undefined);
        await enter('A');
        expect(browser.urls()).toEqual([]);
        await ext.setAuth('token', { id: 'user-1' });
        expect(browser.urls()).toEqual([url('t')]);
    });
});
