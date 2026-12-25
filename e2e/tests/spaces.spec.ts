import type { Locator } from '@playwright/test';
import { test, expect, groupId, menu, seed, sidebarMenu, spaceMenu, spaceOption, switcher, switchSpace, withSecondBrowser, WEB } from './fixtures';

const spaceHref = (id: string) => `/app/workspaces/${id}`;

test('SPACE-1 renaming a space shows everywhere at once and keeps its tabs', async ({ space }) => {
    await seed(space, ['/a1']);
    await spaceMenu(space);
    await space.app.getByRole('button', { name: 'Rename', exact: true }).click();
    await space.app.getByRole('dialog').getByLabel('Name').fill('Client work');
    await space.app.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click();
    await expect(space.app.getByRole('dialog')).toHaveCount(0);
    await expect(switcher(space)).toContainText('Client work', { timeout: 3000 });
    await expect(space.app.locator(`main a[href="${spaceHref(space.workspaceId)}"]`)).toContainText('Client work', { timeout: 3000 });
    expect((await space.tree()).workspace.title).toBe('Client work');
    await space.expectOpen(['/a1']);
});

test('SPACE-2 a group can be renamed from the page and the sidebar, and keeps recording', async ({ space }) => {
    await seed(space, ['/a1']);
    const save = async (name: string) => {
        await space.app.getByRole('dialog').getByLabel('Name').fill(name);
        await space.app.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click();
        await expect(space.app.getByRole('heading', { level: 1, name })).toBeVisible({ timeout: 3000 });
        await expect(space.app.locator('aside a', { hasText: new RegExp(`^${name}$`) })).toBeVisible();
    };
    await menu(space, 'Rename group');
    await save('Gamma');
    await sidebarMenu(space, `${spaceHref(space.workspaceId)}/groups/${await groupId(space, 'Gamma')}`);
    await space.app.getByRole('button', { name: 'Rename', exact: true }).click();
    await save('Delta');
    await space.open('/a2');
    await space.expectSaved('Delta', ['/a1', '/a2']);
});

test('SPACE-3 deleting a space closes its tabs and leaves it for good', async ({ space }) => {
    const other = await space.createSpace('Other');
    await seed(space, ['/a1', '/a2']);
    await spaceMenu(space);
    await space.app.getByRole('button', { name: 'Delete space', exact: true }).click();
    await space.app.getByRole('button', { name: 'Delete', exact: true }).click();
    await space.expectOpen([]);
    await space.expectLeft(space.workspaceId);
    await switcher(space).click();
    await expect(spaceOption(space, other.id)).toBeVisible();
    await expect(spaceOption(space, space.workspaceId)).toHaveCount(0);

    const left = (await space.api('GET', '/workspaces')).map((w: { id: string }) => w.id);
    expect(left).toContain(other.id);
    expect(left).not.toContain(space.workspaceId);
    await space.app.goto(`${WEB}/app`); // must not go looking for the last used group
    await space.expectLeft(space.workspaceId);
});

test('SPACE-4 a space deleted on another computer does not leave the app jumping between pages', async ({ space }) => {
    const alpha = await groupId(space, 'Alpha');
    await withSecondBrowser(space, 'same account', async (second) => {
        await second.openApp(`${spaceHref(space.workspaceId)}/groups/${alpha}`);
        await expect(second.app.getByRole('heading', { level: 1, name: 'Alpha' })).toBeVisible();
        await second.settle(1500);
        await space.api('DELETE', `/workspaces/${space.workspaceId}`);
        await second.app.bringToFront();
        await second.expectLeft(space.workspaceId);
    });
});

test('SPACE-5 a group can be deleted from the sidebar', async ({ space }) => {
    const alpha = await groupId(space, 'Alpha');
    await seed(space, ['/a1']);
    await sidebarMenu(space, `${spaceHref(space.workspaceId)}/groups/${alpha}`);
    await space.app.getByRole('button', { name: 'Delete group', exact: true }).click();
    await space.app.getByRole('button', { name: 'Delete', exact: true }).click();
    await space.expectOpen([]);
    await space.expectLeft(alpha);
    expect((await space.tree()).groups.map((g) => g.title)).not.toContain('Alpha');
});

test('SPACE-6 each space has its own colour, and the page takes it', async ({ space }) => {
    const other = await space.createSpace('Other');
    await space.app.reload();
    const colour = (of: Locator) => of.evaluate((e) => getComputedStyle(e).getPropertyValue('--space'));
    const page = space.app.locator('main');
    await switcher(space).click();
    await expect(spaceOption(space, other.id)).toBeVisible();
    const [first, second] = [await colour(spaceOption(space, space.workspaceId)), await colour(spaceOption(space, other.id))];
    expect(first).not.toBe(second);

    await expect.poll(() => colour(page)).toBe(first);
    await spaceOption(space, other.id).click();
    await expect.poll(() => colour(page)).toBe(second);
    await expect.poll(() => colour(switcher(space))).toBe(second);
});

test('SPACE-7 the sidebar shows one space, and the switcher goes to another', async ({ space }) => {
    const other = await space.createSpace('Other');
    await space.app.reload();
    const groups = space.app.getByRole('navigation', { name: 'Groups' }).getByRole('link');
    await expect(groups).toHaveText(['All groups', 'Untitled', 'Alpha', 'Beta']);

    await switchSpace(space, other.id);
    await expect(switcher(space)).toContainText('Other');
    await expect(space.app.getByRole('group', { name: 'Spaces' })).toHaveCount(0);
    await expect(groups).toHaveText(['All groups', 'Untitled']);

    // With the keyboard alone. The list starts at the space on screen
    await switcher(space).press('Enter');
    await expect(spaceOption(space, other.id)).toBeFocused();
    await space.app.keyboard.press('Escape');
    await expect(switcher(space)).toBeFocused();
    await space.app.keyboard.press('Enter');
    await expect(spaceOption(space, other.id)).toBeFocused();
    while (!(await spaceOption(space, space.workspaceId).evaluate((e) => e === document.activeElement))) await space.app.keyboard.press('ArrowDown');
    await space.app.keyboard.press('Enter');
    await expect(groups).toHaveText(['All groups', 'Untitled', 'Alpha', 'Beta']);
});
