import { test, expect, WEB, groupId, seed, sidebarMenu, type Rig } from './fixtures';

const chromeTabs = async (r: Rig) => (await r.worker()).evaluate(async () => (globalThis as any).chrome.tabs.query({}));
const windows = async (r: Rig) => (await r.worker()).evaluate(async () => (await (globalThis as any).chrome.windows.getAll({ populate: true }))
    .map((w: any) => ({ id: w.id, state: w.state, urls: w.tabs.map((t: any) => t.url) })));
const activeUrls = async (r: Rig) => (await chromeTabs(r)).filter((t: any) => t.active).map((t: any) => t.url);
const heading = (r: Rig, name: string) => r.app.getByRole('heading', { level: 1, name });

test('HIDE-1 a page comes back exactly as it was left', async ({ space }) => {
    const page = await space.open('/form');
    let loads = 1;
    page.on('load', () => { loads++; });
    await page.evaluate(() => { document.body.innerHTML = '<input id="i"><p style="height:4000px">long</p>'; });
    await page.locator('#i').fill('half-written');
    await page.evaluate(() => window.scrollTo(0, 900));
    await space.expectSaved('Alpha', ['/form']);

    await space.switchTo('Beta');
    await space.expectOpen([]);
    await space.expectHidden(['/form']);
    await space.settle();
    expect(await space.saved('Alpha')).toEqual(['/form']);

    await space.switchTo('Alpha');
    await space.expectOpen(['/form']);
    await space.expectHidden([]);
    expect(page.isClosed()).toBe(false);
    expect(loads).toBe(1);
    expect(await page.locator('#i').inputValue()).toBe('half-written');
    expect(await page.evaluate(() => window.scrollY)).toBe(900);
    expect(await windows(space)).toHaveLength(1);
});

test('HIDE-2 closing the last window in sight closes the hidden one too, and nothing is lost', async ({ space }) => {
    await space.open('/a1');
    await space.expectSaved('Alpha', ['/a1']);
    await space.switchTo('Beta');
    await space.expectHidden(['/a1']);
    await space.open('/b1');
    await space.expectSaved('Beta', ['/b1']);
    const closed = space.ctx.waitForEvent('close').catch(() => {});
    const inSight = (await windows(space)).filter((w: any) => w.state !== 'minimized');
    await (await space.worker()).evaluate((ids) => { for (const id of ids) void (globalThis as any).chrome.windows.remove(id); }, inSight.map((w: any) => w.id)).catch(() => {});
    await Promise.race([closed, space.settle(6000)]);
    const left = await windows(space).catch(() => []);
    expect(left).toEqual([]);
    expect(await space.saved('Alpha')).toEqual(['/a1']);
    expect(await space.saved('Beta')).toEqual(['/b1']);
});

test('HIDE-3 a group can have its own window', async ({ space }) => {
    const beta = await groupId(space, 'Beta');
    await seed(space, ['/a1']);
    await space.switchTo('Beta');
    await space.open('/b1');
    await space.expectSaved('Beta', ['/b1']);
    await space.switchTo('Alpha');
    await space.expectOpen(['/a1']);

    await sidebarMenu(space, `/app/workspaces/${space.workspaceId}/groups/${beta}`);
    await space.app.getByRole('button', { name: 'Open in its own window' }).click();
    const own = async () => (await windows(space)).find((w: any) => w.urls.length === 1 && w.urls[0] === `${space.site}/b1`);
    await expect.poll(async () => (await own())?.state).toBe('normal');
    await space.expectHidden([]);

    // Each window saves to its own group
    const ownId = (await own()).id;
    await (await space.worker()).evaluate(([url, windowId]) => (globalThis as any).chrome.tabs.create({ url, windowId }), [`${space.site}/b2`, ownId] as const);
    await space.expectSaved('Beta', ['/b1', '/b2']);
    expect(await space.saved('Alpha')).toEqual(['/a1']);
    await expect(heading(space, 'Alpha')).toBeVisible();
});

test('KEYS-1 the shortcut for the previous group works from any page', async ({ space }) => {
    await seed(space, ['/a1', '/a2', '/a3']);
    await space.ctx.pages().find((p) => p.url().endsWith('/a2'))!.bringToFront();
    await space.settle(500);
    await space.switchTo('Beta');
    await space.expectOpen([]);
    const page = await space.open('/b1');
    await space.expectSaved('Beta', ['/b1']);
    await page.bringToFront();

    await space.shortcut('previous-group');
    await space.expectOpen(['/a1', '/a2', '/a3']);
    await space.expectHidden(['/b1']);
    await expect.poll(() => activeUrls(space)).toContain(`${space.site}/a2`); // the one used last
    await expect(heading(space, 'Alpha')).toBeVisible();

    await space.shortcut('previous-group');
    await space.expectOpen(['/b1']);
    await space.expectHidden(['/a1', '/a2', '/a3']);
    await space.settle();
    expect(await space.saved('Alpha')).toEqual(['/a1', '/a2', '/a3']);
    expect(await space.saved('Beta')).toEqual(['/b1']);
});

test('KEYS-2 the search shortcut offers the groups used last', async ({ space }) => {
    await seed(space, ['/a1']);
    await space.switchTo('Beta');
    const page = await space.open('/b1');
    await space.expectSaved('Beta', ['/b1']);
    await page.bringToFront();
    await space.shortcut('search');
    const box = space.app.getByRole('dialog', { name: 'Search' });
    await expect(box.getByRole('option').first()).toContainText('Alpha');
    await expect.poll(() => activeUrls(space)).toContain(space.app.url());
    await space.app.keyboard.press('Enter');
    await expect(heading(space, 'Alpha')).toBeVisible();
    await space.expectOpen(['/a1']);
});

test('KEYS-3 a group can be put away, and new tabs then go to Unsaved', async ({ space }) => {
    const page = await space.open('/a1');
    await space.expectSaved('Alpha', ['/a1']);
    await page.bringToFront();
    await space.shortcut('hide-group');
    await space.expectOpen([]);
    await space.expectHidden(['/a1']);
    await expect(heading(space, 'Unsaved')).toBeVisible();
    await space.settle(1500);
    await space.open('/loose');
    await space.settle();
    expect(await space.saved('Alpha')).toEqual(['/a1']);
    await space.shortcut('previous-group');
    await expect.poll(() => space.openPaths()).toContain('/a1');
});

test('KEYS-4 shortcuts open TaskSpace when it is not open', async ({ space }) => {
    await space.open('/a1');
    await space.expectSaved('Alpha', ['/a1']);
    await space.app.close();
    await space.shortcut('search');
    await expect.poll(() => space.ctx.pages().some((p) => p.url().startsWith(WEB))).toBe(true);
    space.app = space.ctx.pages().find((p) => p.url().startsWith(WEB))!;
    await expect(space.app.getByRole('dialog', { name: 'Search' })).toBeVisible();
    await space.app.keyboard.press('Escape');
    await space.shortcut('new-space');
    await expect(space.app.getByRole('dialog', { name: 'New space' }).getByLabel('Name')).toBeFocused();
});

test('KEYS-5 Chrome accepts the suggested keys', async ({ rig }) => {
    const keys = await (await rig.worker()).evaluate(async () => (await (globalThis as any).chrome.commands.getAll())
        .filter((c: any) => !c.name.startsWith('_')).map((c: any) => [c.name, c.shortcut]));
    expect(Object.fromEntries(keys)).toEqual({ search: 'Alt+S', 'previous-group': 'Alt+A', 'new-space': 'Alt+N', 'hide-group': 'Alt+W' });
});
