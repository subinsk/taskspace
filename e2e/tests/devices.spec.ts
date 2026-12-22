import fs from 'node:fs';
import { test, expect, Rig } from './fixtures';

/** The same account in a second, separate browser. */
async function secondDevice(first: Rig, use: (second: Rig) => Promise<void>) {
    const second = new Rig(first.profile + '-second', first.site, true);
    Object.assign(second, { token: first.token, user: first.user, workspaceId: first.workspaceId });
    await second.launch();
    try {
        await use(second);
    } finally {
        await second.ctx.close().catch(() => {});
        fs.rmSync(second.profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
}

test('DEVICE-1 a second computer gets the same tabs, and changes travel both ways', async ({ space }) => {
    await space.open('/a1');
    await space.open('/a2');
    await space.expectSaved('Alpha', ['/a1', '/a2']);
    const alpha = (await space.tree()).groups.find((g) => g.title === 'Alpha')!.id;

    await secondDevice(space, async (second) => {
        await second.openApp(`/app/workspaces/${space.workspaceId}/groups/${alpha}`);
        await second.expectOpen(['/a1', '/a2']);
        await second.settle(2000);
        expect(await space.saved('Alpha')).toEqual(['/a1', '/a2']); // reopening saved nothing twice

        // Second -> first: shown in the open app, and opened on the next switch
        await second.open('/from-second');
        await space.expectSaved('Alpha', ['/a1', '/a2', '/from-second']);
        await space.app.bringToFront();
        await expect(space.app.locator('main').getByText('Page /from-second')).toBeVisible({ timeout: 13_000 });
        await space.switchTo('Beta');
        await space.expectOpen([]);
        await space.switchTo('Alpha');
        await space.expectOpen(['/a1', '/a2', '/from-second']);

        // First -> second: a closed tab closes there too on the next switch, and is not saved again
        await space.ctx.pages().find((p) => p.url().endsWith('/a1'))!.close();
        await space.expectSaved('Alpha', ['/a2', '/from-second']);
        await second.switchTo('Beta');
        await second.expectOpen([]);
        await second.switchTo('Alpha');
        await second.expectOpen(['/a2', '/from-second']);
        await second.settle(2000);
        expect(await space.saved('Alpha')).toEqual(['/a2', '/from-second']);
    });
});
