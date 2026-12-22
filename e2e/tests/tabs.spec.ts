import { test, expect, WEB } from './fixtures';

test('TAB-1 tabs opened in a group are saved to it once, in order', async ({ space }) => {
    await space.open('/a1');
    await space.open('/a2');
    await space.open('/a3');
    await space.expectSaved('Alpha', ['/a1', '/a2', '/a3']);
    await space.settle();
    expect(await space.saved('Alpha')).toEqual(['/a1', '/a2', '/a3']);
    expect(await space.saved('Beta')).toEqual([]);
});

test('TAB-2 navigating a tab updates its saved address and title', async ({ space }) => {
    const page = await space.open('/first');
    await space.expectSaved('Alpha', ['/first']);
    await page.goto(space.site + '/second');
    await page.goto(space.site + '/third');
    await space.expectSaved('Alpha', ['/third']);
    await expect.poll(async () => (await space.tree()).groups.find((g) => g.title === 'Alpha')!.tabs[0].title).toBe('Page /third');
});

test('TAB-3 closing a tab removes it from the group', async ({ space }) => {
    const page = await space.open('/a1');
    await space.open('/a2');
    await space.expectSaved('Alpha', ['/a1', '/a2']);
    await page.close();
    await space.expectSaved('Alpha', ['/a2']);
});

test('TAB-4 TaskSpace itself is never saved as a tab', async ({ space }) => {
    const second = await space.ctx.newPage();
    await second.goto(`${WEB}/privacy`);
    await space.open('/a1');
    await space.expectSaved('Alpha', ['/a1']);
});

test('TAB-5 the space overview sends new tabs to Unsaved', async ({ space }) => {
    await space.app.goto(`${WEB}/app/workspaces/${space.workspaceId}`);
    await expect(space.app.getByRole('heading', { level: 1, name: 'Work' })).toBeVisible();
    await space.settle(1500);
    await space.open('/loose');
    const { workspaceId } = await space.api('GET', '/users/me/ungrouped-context');
    await space.expectSaved('Untitled', ['/loose'], workspaceId);
});
