import { test, expect, groupId, person, row, seed, withSecondBrowser, WEB, type Rig } from './fixtures';

/** What the server really answered. The page itself never notices a 304: the browser gives it the answer it kept. */
async function answers(r: Rig) {
    const cdp = await r.ctx.newCDPSession(r.app);
    await cdp.send('Network.enable');
    const [asked, statuses] = [new Map<string, string>(), new Map<string, number>()];
    cdp.on('Network.requestWillBeSent', ({ requestId, request }) => {
        if (request.method === 'GET' && request.url.includes('/api/v1/')) asked.set(requestId, request.url.split('/api/v1')[1]);
    });
    cdp.on('Network.responseReceivedExtraInfo', ({ requestId, statusCode }) => { statuses.set(requestId, statusCode); });
    return () => [...asked].filter(([id]) => statuses.has(id)).map(([id, path]) => `${statuses.get(id)} ${path}`);
}

test('IDLE-1 an open page finds out that nothing changed without the database', async ({ space }) => {
    await seed(space, ['/a1']);
    await space.app.bringToFront();
    await space.settle(12_000); // look at everything once more after the last change
    const seen = await answers(space);
    await space.settle(22_000);
    expect(seen().length).toBeGreaterThanOrEqual(6); // tree, links and notes, twice
    expect(seen().filter((a) => !a.startsWith('304 '))).toEqual([]);
});

test('IDLE-2 an open page still shows what another computer and another person change', async ({ space }) => {
    await seed(space, ['/a1']);
    await space.app.bringToFront();
    await space.settle(12_000);
    await withSecondBrowser(space, 'same account', async (second) => {
        await second.openApp(`/app/workspaces/${space.workspaceId}/groups/${await groupId(space, 'Alpha')}`);
        await second.expectOpen(['/a1']);
        await second.open('/from-second');
        await expect(row(space, 'Page /from-second')).toBeVisible({ timeout: 15_000 });
    });
    const other = await person(space);
    await space.share(other);
    await other.api('POST', `/workspaces/${space.workspaceId}/links`, { links: [{ url: `${WEB}/privacy`, title: 'From someone else' }] });
    await expect(space.app.getByText('From someone else')).toBeVisible({ timeout: 15_000 });
});
