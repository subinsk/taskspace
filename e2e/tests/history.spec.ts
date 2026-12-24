import { test, expect, menu, seed, type Rig } from './fixtures';

const restoreLatest = async (r: Rig) => {
    await menu(r, 'Tab history');
    await r.app.getByRole('dialog', { name: 'Tab history' }).getByRole('button', { name: 'Restore' }).first().click();
};

test('HISTORY-1 a group that was closed completely comes back, open and in order', async ({ space }) => {
    await seed(space, ['/a1', '/a2', '/a3']);
    await menu(space, 'Close all tabs');
    await space.app.getByRole('button', { name: 'Close tabs', exact: true }).click();
    await space.expectSaved('Alpha', []);
    await space.expectOpen([]);

    await restoreLatest(space);
    await space.expectSaved('Alpha', ['/a1', '/a2', '/a3']);
    await space.expectOpen(['/a1', '/a2', '/a3']);
    await space.settle(4000);
    await space.expectOpen(['/a1', '/a2', '/a3']);
    expect(await space.saved('Alpha')).toEqual(['/a1', '/a2', '/a3']);
});

test('HISTORY-2 a tab closed in the browser comes back without duplicating the ones still open', async ({ space }) => {
    await seed(space, ['/a1', '/a2']);
    await space.ctx.pages().find((p) => p.url().endsWith('/a1'))!.close();
    await space.expectSaved('Alpha', ['/a2']);

    await restoreLatest(space);
    await space.expectSaved('Alpha', ['/a2', '/a1']);
    await space.expectOpen(['/a2', '/a1']);
    await space.settle(4000);
    await space.expectOpen(['/a2', '/a1']);
    expect(await space.saved('Alpha')).toEqual(['/a2', '/a1']);
});

test('HISTORY-3 switching groups is not mistaken for closing tabs', async ({ space }) => {
    await seed(space, ['/a1']);
    await space.switchTo('Beta');
    await space.expectOpen([]);
    await space.switchTo('Alpha');
    await space.expectOpen(['/a1']);
    const alpha = (await space.tree()).groups.find((g) => g.title === 'Alpha')!.id;
    expect(await space.api('GET', `/workspaces/${space.workspaceId}/groups/${alpha}/sessions`)).toEqual([]);
});
