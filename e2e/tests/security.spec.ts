import { test, expect } from './fixtures';

test('SEC-1 other websites cannot read or control the browser through the extension', async ({ space }) => {
    await space.open('/private');
    const evil = await space.open('/evil');
    await space.settle(1500); // give a content script time to load, if one is injected here
    const leaked = await evil.evaluate(() => new Promise((resolve) => {
        window.addEventListener('message', (e) => { if (e.data?.type === 'TASKSPACE_OPEN_TABS_RESULT') resolve(e.data.tabs.length); });
        window.postMessage({ type: 'TASKSPACE_GET_OPEN_TABS' }, '*');
        window.postMessage({ type: 'TASKSPACE_SET_AUTH_TOKEN', token: 'attacker' }, '*');
        setTimeout(() => resolve(0), 2000);
    }));
    expect(leaked).toBe(0);
    const w = await space.worker();
    expect(await w.evaluate(async () => (await (globalThis as any).chrome.storage.local.get('auth_token')).auth_token)).toBe(space.token);
});

test('SEC-2 the extension icon focuses the open app instead of opening another', async ({ space }) => {
    await space.open('/a1');
    const w = await space.worker();
    const count = () => space.ctx.pages().filter((p) => p.url().startsWith('http://localhost:3000')).length;
    expect(count()).toBe(1);
    await w.evaluate(() => (globalThis as any).chrome.action.onClicked.dispatch({}));
    await space.settle(2000);
    expect(count()).toBe(1);
});
