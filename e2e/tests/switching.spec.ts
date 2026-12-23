import { test, expect, WEB } from './fixtures';

test('SWITCH-1 switching group swaps the open tabs and keeps both saved', async ({ space }) => {
    await space.open('/a1');
    await space.open('/a2');
    await space.expectSaved('Alpha', ['/a1', '/a2']);

    await space.switchTo('Beta');
    await space.expectOpen([]);
    await space.open('/b1');
    await space.expectSaved('Beta', ['/b1']);
    expect(await space.saved('Alpha')).toEqual(['/a1', '/a2']);

    await space.switchTo('Alpha');
    await space.expectOpen(['/a1', '/a2']);
    await space.settle();
    await space.expectOpen(['/a1', '/a2']);
    expect(await space.saved('Alpha')).toEqual(['/a1', '/a2']);
    expect(await space.saved('Beta')).toEqual(['/b1']);
});

test('SWITCH-2 tabs opened right before a switch are not lost', async ({ space }) => {
    await space.open('/quick');
    await space.switchTo('Beta');
    await space.expectOpen([]);
    await space.expectSaved('Alpha', ['/quick']);
    expect(await space.saved('Beta')).toEqual([]);
});

test('SWITCH-3 rapid switching ends in the last group with no duplicates', async ({ space }) => {
    await space.open('/a1');
    await space.expectSaved('Alpha', ['/a1']);
    await space.switchTo('Beta');
    await space.expectOpen([]);
    await space.open('/b1');
    await space.expectSaved('Beta', ['/b1']);
    await space.app.bringToFront();
    for (const t of ['Alpha', 'Beta', 'Alpha', 'Beta', 'Alpha']) {
        await space.app.locator('aside a[href*="/groups/"]', { hasText: new RegExp(`^${t}$`) }).click();
    }
    await space.expectOpen(['/a1']);
    await space.settle(3000);
    await space.expectOpen(['/a1']);
    expect(await space.saved('Alpha')).toEqual(['/a1']);
    expect(await space.saved('Beta')).toEqual(['/b1']);
});

test('SWITCH-4 reloading the app does not duplicate tabs', async ({ space }) => {
    await space.open('/a1');
    await space.expectSaved('Alpha', ['/a1']);
    await space.app.reload();
    await space.settle(4000);
    await space.expectOpen(['/a1']);
    expect(await space.saved('Alpha')).toEqual(['/a1']);
});

test('SWITCH-5 a group created in the app works immediately', async ({ space }) => {
    await space.app.getByRole('button', { name: 'New group' }).last().click();
    await space.app.getByPlaceholder('Group name').fill('Gamma');
    await space.app.keyboard.press('Enter');
    await expect(space.app.getByRole('heading', { level: 1, name: 'Gamma' })).toBeVisible();
    await space.extensionHeard();
    await space.open('/g1');
    await space.expectSaved('Gamma', ['/g1']);
});

test('SWITCH-6 switching between spaces swaps tabs too', async ({ space }) => {
    const home = await space.createSpace('Home');
    await space.open('/work');
    await space.expectSaved('Alpha', ['/work']);
    await space.app.goto(`${WEB}/app/workspaces/${home.id}/groups/${home.groupId}`);
    await space.expectOpen([]);
    await space.open('/home');
    await space.expectSaved('Untitled', ['/home'], home.id);
    expect(await space.saved('Alpha')).toEqual(['/work']);
});

test('SWITCH-7 pinned tabs stay open across switches', async ({ space }) => {
    const w = await space.worker();
    await w.evaluate((url) => (globalThis as any).chrome.tabs.create({ url, pinned: true, active: false }), space.site + '/pinned');
    await space.open('/a1');
    await space.expectSaved('Alpha', ['/a1']);
    await space.switchTo('Beta');
    await space.expectOpen(['/pinned']);
});
