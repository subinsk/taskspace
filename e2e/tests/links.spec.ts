import { test, expect, menu, row, seed, type Rig } from './fixtures';

const links = (r: Rig) => r.app.locator('[aria-label="Saved links"]');
const link = (r: Rig, title: string) => links(r).getByRole('link', { name: title }).first();
const stored = async (r: Rig) => (await r.api('GET', `/workspaces/${r.workspaceId}/links`)).map((l: { url: string }) => l.url.replace(r.site, ''));

test('LINK-1 a saved link opens as a tab and stays after the tab is closed', async ({ space }) => {
    await links(space).getByRole('button', { name: 'Add link' }).click();
    await links(space).getByPlaceholder('Link title').fill('Handbook');
    await links(space).getByPlaceholder('https://…').fill(`${space.site}/handbook`);
    await links(space).getByRole('button', { name: 'Save link' }).click();
    await expect(link(space, 'Handbook')).toBeVisible();
    await space.app.reload();
    await link(space, 'Handbook').click();
    await space.expectOpen(['/handbook']);
    await space.expectSaved('Alpha', ['/handbook']);
    await space.settle();
    await space.expectOpen(['/handbook']);

    await space.ctx.pages().find((p) => p.url().endsWith('/handbook'))!.close();
    await space.expectSaved('Alpha', []);
    await space.app.bringToFront();
    await expect(link(space, 'Handbook')).toBeVisible();
    expect(await stored(space)).toEqual(['/handbook']);
});

test('LINK-2 selected tabs can be kept as links, each only once, and stay open', async ({ space }) => {
    await seed(space, ['/a1', '/a2', '/a3']);
    for (const title of ['Page /a1', 'Page /a3']) {
        await row(space, title).hover();
        await row(space, title).getByRole('button', { name: 'Select', exact: true }).click();
    }
    await space.app.getByTitle('Bookmark selected tabs').click();
    await expect.poll(() => stored(space)).toEqual(['/a1', '/a3']);
    await expect(link(space, 'Page /a3')).toBeVisible({ timeout: 3000 });

    await menu(space, 'Save all as links');
    await expect.poll(async () => (await stored(space)).sort()).toEqual(['/a1', '/a2', '/a3']);
    await space.expectOpen(['/a1', '/a2', '/a3']);
    expect(await space.saved('Alpha')).toEqual(['/a1', '/a2', '/a3']);
});

test('LINK-3 a link can be removed', async ({ space }) => {
    await space.api('POST', `/workspaces/${space.workspaceId}/links`,
        { links: [{ title: 'Keep', url: `${space.site}/keep` }, { title: 'Drop', url: `${space.site}/drop` }] });
    await space.app.reload();
    await link(space, 'Drop').hover();
    await links(space).getByTitle('Remove link').last().click();
    await expect(links(space).getByRole('link', { name: 'Drop' })).toHaveCount(0);
    await expect(link(space, 'Keep')).toBeVisible();
    await expect.poll(() => stored(space)).toEqual(['/keep']);
});
