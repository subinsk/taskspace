import { test, expect } from './fixtures';

test('PERSIST-1 tracking survives Chrome stopping the service worker', async ({ space }) => {
    await space.open('/a1');
    await space.expectSaved('Alpha', ['/a1']);
    await space.app.goto('about:blank'); // no app tab polling the worker back to life
    await space.killWorker();
    await space.open('/after-sleep');
    await space.expectSaved('Alpha', ['/a1', '/after-sleep']);
});

test('PERSIST-2 closing a window keeps its tabs saved', async ({ space }) => {
    const w = await space.worker();
    await space.open('/a1');
    await space.expectSaved('Alpha', ['/a1']);
    const windowId = await w.evaluate(async (urls) => (await (globalThis as any).chrome.windows.create({ url: urls })).id,
        [space.site + '/w1', space.site + '/w2']);
    await expect.poll(async () => (await space.saved('Alpha')).sort()).toEqual(['/a1', '/w1', '/w2']);
    await w.evaluate((id) => (globalThis as any).chrome.windows.remove(id), windowId);
    await space.settle(7000);
    expect((await space.saved('Alpha')).sort()).toEqual(['/a1', '/w1', '/w2']);
});

for (const [id, title, args] of [
    ['PERSIST-3', 'restarting the browser restores the last group', []],
    ['PERSIST-4', 'tabs that Chrome reopens itself are not duplicated', ['--restore-last-session']],
] as const) {
    test(`${id} ${title}`, async ({ space }) => {
        await space.open('/a1');
        await space.open('/a2');
        await space.expectSaved('Alpha', ['/a1', '/a2']);
        await space.settle(1500); // Chrome writes its session file with a delay
        await space.ctx.close();
        await space.launch([...args]);
        if (args.length > 0) await expect.poll(async () => (await space.openPaths()).sort()).toEqual(['/a1', '/a2']);
        // Chrome does not send onStartup to extensions loaded from the command line, so send it here
        await (await space.worker()).evaluate(() => (globalThis as any).chrome.runtime.onStartup.dispatch());
        await expect.poll(async () => (await space.openPaths()).sort()).toEqual(['/a1', '/a2']);
        await space.settle(6000);
        expect((await space.openPaths()).sort()).toEqual(['/a1', '/a2']);
        expect((await space.saved('Alpha')).sort()).toEqual(['/a1', '/a2']);
        // Restored tabs must still be tracked
        await space.ctx.pages().find((p) => p.url().endsWith('/a1'))!.close();
        await space.expectSaved('Alpha', ['/a2']);
    });
}
