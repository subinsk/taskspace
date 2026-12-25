import { test, expect, groupId, person, row, spaceMenu, spaceOption, switcher, switchSpace, withSecondBrowser, WEB, type Rig } from './fixtures';

const share = async (r: Rig) => {
    await spaceMenu(r);
    await r.app.getByRole('button', { name: 'Share', exact: true }).click();
    return r.app.getByRole('dialog', { name: 'Share' });
};
const openAlpha = async (r: Rig) => {
    await r.openApp(`/app/workspaces/${r.workspaceId}/groups/${await groupId(r, 'Alpha')}`);
    await expect(r.app.getByRole('heading', { level: 1, name: 'Alpha' })).toBeVisible();
    await r.settle(1500);
};
const titles = async (r: Rig) => (await r.api('GET', '/workspaces')).map((w: { title: string }) => w.title);

test('SHARE-1 someone new can sign up through an invitation and join, once per link', async ({ space }) => {
    const dialog = await share(space);
    await dialog.getByLabel('Email', { exact: true }).fill('friend@test.local');
    await dialog.getByRole('button', { name: 'Invite', exact: true }).click();
    const link = await dialog.getByLabel('Invite link').inputValue();
    await expect(dialog.getByText('friend@test.local').first()).toBeVisible();

    await withSecondBrowser(space, 'signed out', async (friend) => {
        const page = friend.app = await friend.ctx.newPage();
        await page.goto(link);
        await page.getByRole('link', { name: 'Sign up' }).click();
        await page.locator('#signup-name').fill('Friend');
        await page.locator('#signup-email').fill(`friend-${Date.now()}@test.local`);
        await page.locator('#signup-password').fill(friend.password);
        await page.locator('button[type=submit]').click();
        await expect(page.getByRole('heading', { name: 'Work' })).toBeVisible();
        await page.getByRole('button', { name: 'Join space' }).click();
        await page.waitForURL(new RegExp(`/workspaces/${space.workspaceId}`));
        await expect(page.locator(`aside a[href="/app/workspaces/${space.workspaceId}"]`)).toBeVisible();

        await page.goto(link);
        await expect(page.getByText('This invitation is no longer valid')).toBeVisible();
    });
    expect((await space.api('GET', `/workspaces/${space.workspaceId}/members`)).members.map((m: { name: string }) => m.name)).toEqual(['E2E User', 'Friend']);
});

test('SHARE-2 invitations are emailed once the inviter has confirmed their own address', { tag: '@email' }, async ({ rig }) => {
    const [friend, stranger] = [await person(rig), await person(rig)];
    const { id } = await rig.createSpace('Work');
    const invite = (to: Rig) => rig.api('POST', `/workspaces/${id}/invites`, { email: to.user.email });
    expect((await invite(stranger)).emailed).toBe(false);

    const token = new URL(await rig.mailedLink('verify-email')).searchParams.get('token');
    await rig.api('POST', '/auth/verify-email', { token });
    const sent = await invite(friend);
    expect(sent.emailed).toBe(true);
    expect(await friend.mailedLink('app/invite')).toBe(sent.link);
    expect(await stranger.mailedLinks('app/invite')).toEqual([]);
});

test('SHARE-3 links and notes are shared, tabs stay private to each person', async ({ space }) => {
    test.setTimeout(90_000);
    await space.open('/owner1');
    await space.open('/owner2');
    await space.expectSaved('Alpha', ['/owner1', '/owner2']);
    await space.api('POST', `/workspaces/${space.workspaceId}/links`, { links: [{ title: 'Team page', url: `${space.site}/team` }] });
    await space.api('PUT', `/workspaces/${space.workspaceId}/notes`, { text: 'Hello team', version: 0 });

    await withSecondBrowser(space, 'new account', async (friend) => {
        await space.share(friend);
        await openAlpha(friend);
        await expect(friend.app.locator('[aria-label="Saved links"]').getByRole('link', { name: 'Team page' }).first()).toBeVisible();
        await expect(friend.app.getByLabel('Notes', { exact: true })).toHaveValue('Hello team');
        await friend.expectOpen([]); // the owner's tabs do not open here

        await friend.open('/friend1');
        await friend.open('/friend2');
        await friend.expectSaved('Alpha', ['/friend1', '/friend2']);
        expect(await space.saved('Alpha')).toEqual(['/owner1', '/owner2']);
        const found = await friend.api('GET', '/search?q=owner1');
        expect(found.tabs).toEqual([]);

        await space.app.reload();
        await space.app.bringToFront();
        await expect(row(space, 'Page /owner1')).toBeVisible();
        await expect(row(space, 'Page /friend1')).toHaveCount(0);

        await friend.ctx.pages().find((p) => p.url().endsWith('/friend1'))!.close();
        await friend.expectSaved('Alpha', ['/friend2']);
        await space.switchTo('Beta');
        await space.expectOpen([]);
        await space.switchTo('Alpha');
        await space.expectOpen(['/owner1', '/owner2']);
        await friend.expectOpen(['/friend2']); // the owner switching groups does nothing here
        expect(await friend.saved('Alpha')).toEqual(['/friend2']);
    });
});

test('SHARE-4 only the owner can rename, delete or share the space, or delete its groups', async ({ space }) => {
    const owner = await person(space);
    const theirs = await owner.createSpace('Theirs');
    await owner.share(space, theirs.id);
    await space.app.reload();
    await switchSpace(space, theirs.id);
    await spaceMenu(space);
    await expect(space.app.getByRole('button', { name: 'Leave space', exact: true })).toBeVisible();
    for (const name of ['Rename', 'Delete space']) await expect(space.app.getByRole('button', { name, exact: true })).toHaveCount(0);

    for (const [method, route, body] of [
        ['PATCH', '', { title: 'Mine now' }],
        ['DELETE', '', undefined],
        ['DELETE', `/groups/${theirs.groupId}`, undefined],
        ['POST', '/invites', { email: 'x@test.local' }],
        ['DELETE', `/members/${owner.user.id}`, undefined],
    ] as const) await expect(space.api(method, `/workspaces/${theirs.id}${route}`, body), `${method} ${route}`).rejects.toThrow(/-> 40[03]/);
    expect(await titles(owner)).toContain('Theirs');
});

test('SHARE-5 removing someone takes away the space and closes its tabs, for them only', async ({ space }) => {
    test.setTimeout(90_000);
    await space.open('/owner1');
    await space.expectSaved('Alpha', ['/owner1']);
    await withSecondBrowser(space, 'new account', async (friend) => {
        await space.share(friend);
        const own = await friend.createSpace('Own');
        await openAlpha(friend);
        await friend.open('/friend1');
        await friend.expectSaved('Alpha', ['/friend1']);
        await friend.app.bringToFront();

        const dialog = await share(space);
        await dialog.getByRole('button', { name: 'Remove', exact: true }).click();
        await expect(dialog.getByText(friend.user.email)).toHaveCount(0);

        await expect(friend.tree()).rejects.toThrow(/-> 404/);
        await friend.expectLeft(space.workspaceId);
        await friend.app.goto(`${WEB}/app/workspaces/${own.id}/groups/${own.groupId}`);
        await friend.expectOpen([]);
        await friend.settle();
        expect(await friend.saved('Untitled', own.id)).toEqual([]); // the old tab did not move into their own space
    });
    await space.expectOpen(['/owner1']);
    expect(await space.saved('Alpha')).toEqual(['/owner1']);
});

test('SHARE-6 someone can leave a space, and the owner keeps it', async ({ space }) => {
    const owner = await person(space);
    const theirs = await owner.createSpace('Theirs');
    await owner.share(space, theirs.id);
    await space.app.reload();
    await switchSpace(space, theirs.id);
    await spaceMenu(space);
    await space.app.getByRole('button', { name: 'Leave space', exact: true }).click();
    await space.app.getByRole('button', { name: 'Leave', exact: true }).click();
    await expect(switcher(space)).not.toContainText('Theirs');
    await switcher(space).click();
    await expect(space.app.getByRole('group', { name: 'Spaces' }).getByRole('link', { name: 'Work' })).toBeVisible();
    await expect(spaceOption(space, theirs.id)).toHaveCount(0);
    expect(await titles(space)).not.toContain('Theirs');
    expect(await titles(owner)).toContain('Theirs');
});
