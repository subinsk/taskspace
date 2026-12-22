import { test, expect, WEB, type Rig } from './fixtures';

const row = (r: Rig, title: string) => r.app.locator('main [draggable=true]', { hasText: title });
const menu = async (r: Rig, item: string) => {
    await r.app.bringToFront();
    await r.app.locator('main button[title=Options]').first().click();
    await r.app.getByRole('button', { name: item, exact: true }).click();
};
const seed = async (r: Rig, paths: string[]) => {
    for (const p of paths) await r.open(p);
    await r.expectSaved('Alpha', paths);
    await r.app.reload();
    for (const p of new Set(paths)) await expect(row(r, `Page ${p}`).first()).toBeVisible();
};

test('MANAGE-1 a saved link that is closed opens once, without a duplicate entry', async ({ space }) => {
    await space.app.getByRole('button', { name: 'Add tab' }).click();
    await space.app.getByPlaceholder('Tab title').fill('My link');
    await space.app.getByPlaceholder('https://...').fill(space.site + '/link');
    await space.app.locator('form').getByRole('button', { name: 'Add tab' }).click();
    await row(space, 'My link').locator('a').first().click();
    await space.expectOpen(['/link']);
    await space.settle(4000);
    await space.expectOpen(['/link']);
    expect(await space.saved('Alpha')).toEqual(['/link']);
});

test('MANAGE-2 removing a tab in the app closes it in the browser', async ({ space }) => {
    await seed(space, ['/a1', '/a2']);
    await row(space, 'Page /a1').hover();
    await row(space, 'Page /a1').locator('button[title=Actions]').click();
    await space.app.getByRole('button', { name: 'Remove tab' }).click();
    await space.expectOpen(['/a2']);
    await space.expectSaved('Alpha', ['/a2']);
});

test('MANAGE-3 sorting alphabetically is saved', async ({ space }) => {
    await seed(space, ['/c', '/a', '/b']);
    await menu(space, 'Sort alphabetically');
    await space.expectSaved('Alpha', ['/a', '/b', '/c']);
});

test('MANAGE-4 close duplicates keeps one of each, in app and browser', async ({ space }) => {
    await seed(space, ['/dup', '/dup', '/x']);
    await menu(space, 'Close duplicate tabs');
    await space.expectSaved('Alpha', ['/dup', '/x']);
    await space.expectOpen(['/dup', '/x']);
});

test('MANAGE-5 close all closes the browser tabs', async ({ space }) => {
    await seed(space, ['/a1', '/a2']);
    space.app.on('dialog', (d) => d.accept());
    await menu(space, 'Close all tabs');
    await space.expectSaved('Alpha', []);
    await space.expectOpen([]);
});

test('MANAGE-6 suspend all discards the browser tabs and keeps them tracked', async ({ space }) => {
    await seed(space, ['/a1', '/a2']);
    await space.settle(2500);
    await menu(space, 'Suspend all tabs');
    const w = await space.worker();
    await expect.poll(() => w.evaluate(async (s) => (await (globalThis as any).chrome.tabs.query({}))
        .filter((t: any) => t.url?.startsWith(s) && t.discarded).length, space.site)).toBe(2);
    expect(await space.saved('Alpha')).toEqual(['/a1', '/a2']);
});

test('MANAGE-7 reload all reloads the browser tabs', async ({ space }) => {
    await seed(space, ['/a1']);
    await space.settle(2500);
    const page = space.ctx.pages().find((p) => p.url().endsWith('/a1'))!;
    await page.evaluate(() => { (window as any).marker = 1; });
    await menu(space, 'Reload all tabs');
    await expect.poll(() => page.evaluate(() => (window as any).marker ?? null).catch(() => 'navigating')).toBeNull();
});

test('MANAGE-8 moving a tab to another group from the group page', async ({ space }) => {
    await seed(space, ['/a1', '/a2']);
    await row(space, 'Page /a1').hover();
    await row(space, 'Page /a1').locator('button[title=Actions]').click();
    await row(space, 'Page /a1').locator('select').selectOption({ label: 'Beta' });
    await space.expectSaved('Beta', ['/a1']);
    await space.expectSaved('Alpha', ['/a2']);
    await space.expectOpen(['/a2']);
});

test('MANAGE-9 deleting a group closes its tabs and leaves the page', async ({ space }) => {
    await seed(space, ['/a1']);
    await menu(space, 'Delete group');
    await space.app.getByRole('button', { name: 'Delete', exact: true }).click();
    await space.expectOpen([]);
    await expect(space.app).toHaveURL(new RegExp(`/workspaces/${space.workspaceId}$`));
    await expect(space.app.locator('aside a', { hasText: /^Alpha$/ })).toHaveCount(0);
});

test('MANAGE-10 the dashboard lists spaces and can create one', async ({ rig }) => {
    await rig.createSpace('Existing');
    await rig.openApp('/app');
    await expect(rig.app.getByRole('link', { name: 'Existing', exact: true })).toBeVisible();
    await rig.app.getByRole('button', { name: /New Workspace/ }).click();
    await rig.app.locator('#create-workspace-name').fill('Fresh');
    await rig.app.getByRole('button', { name: 'Create', exact: true }).click();
    await rig.app.waitForURL(/\/groups\//);
    expect((await rig.api('GET', '/workspaces')).map((w: any) => w.title)).toContain('Fresh');
});

test('MANAGE-11 new browser tabs show up in the app without a refresh', async ({ space }) => {
    await space.open('/live');
    await space.app.bringToFront();
    await expect(row(space, 'Page /live')).toBeVisible({ timeout: 7000 });
});

test('MANAGE-12 tabs can move to another space', async ({ space }) => {
    const other = await space.createSpace('Other');
    await seed(space, ['/a1', '/a2']);
    await menu(space, 'Move all tabs');
    await space.app.locator('select').first().selectOption({ label: 'Other' });
    await space.app.locator('select').last().selectOption({ label: 'Untitled' });
    await space.app.getByRole('button', { name: 'Move', exact: true }).click();
    await space.expectSaved('Untitled', ['/a1', '/a2'], other.id);
    await space.expectSaved('Alpha', []);
    await space.expectOpen([]);
});
