import { test, expect, seed, type Rig } from './fixtures';

const box = (r: Rig) => r.app.getByRole('dialog', { name: 'Search' });
const input = (r: Rig) => box(r).getByPlaceholder('Search tabs, links and spaces');
const option = (r: Rig, name: string) => box(r).getByRole('option').filter({ hasText: name });

/** Beta holds these tabs; Alpha is the group on screen. */
async function fillBeta(r: Rig, paths: string[]) {
    await r.switchTo('Beta');
    for (const p of paths) await r.open(p);
    await r.expectSaved('Beta', paths);
    await r.switchTo('Alpha');
    await r.expectOpen([]);
}

test('SEARCH-1 a found tab opens in its own group, without a duplicate', async ({ space }) => {
    await fillBeta(space, ['/b1', '/b2']);
    await seed(space, ['/a1']);
    await space.app.bringToFront();
    await space.app.locator('aside').getByRole('button', { name: /^Search/ }).click();
    await input(space).fill('page /b1');
    await option(space, 'Page /b1').click();

    await expect(space.app).toHaveURL(new RegExp((await space.tree()).groups.find((g) => g.title === 'Beta')!.id));
    await space.expectOpen(['/b1', '/b2']);
    const w = await space.worker();
    await expect.poll(() => w.evaluate(async () => (await (globalThis as any).chrome.tabs.query({ active: true })).map((t: any) => t.url)))
        .toContain(`${space.site}/b1`);
    await space.settle();
    await space.expectOpen(['/b1', '/b2']);
    expect(await space.saved('Beta')).toEqual(['/b1', '/b2']);
    expect(await space.saved('Alpha')).toEqual(['/a1']);
});

test('SEARCH-2 works from the keyboard alone', async ({ space }) => {
    await fillBeta(space, ['/k1', '/k2']);
    await space.app.bringToFront();
    await space.app.keyboard.press('Control+k');
    await expect(input(space)).toBeFocused();
    await space.app.keyboard.press('Escape');
    await expect(box(space)).toHaveCount(0);

    await space.app.keyboard.press('Control+k');
    await space.app.keyboard.type('page /k');
    await expect(box(space).getByRole('option')).toHaveCount(2);
    const chosen = box(space).getByRole('option', { selected: true });
    const first = await chosen.innerText();
    await space.app.keyboard.press('ArrowDown');
    await expect(chosen).toHaveCount(1);
    await expect.poll(() => chosen.innerText()).not.toBe(first);
    const path = (await chosen.innerText()).match(/\/k\d/)![0];
    await space.app.keyboard.press('Enter');
    await expect(space.app.getByRole('heading', { level: 1, name: 'Beta' })).toBeVisible();
    const w = await space.worker();
    await expect.poll(() => w.evaluate(async () => (await (globalThis as any).chrome.tabs.query({ active: true })).map((t: any) => t.url)))
        .toContain(space.site + path);
});

test('SEARCH-3 finds groups, spaces and saved links too', async ({ space }) => {
    const other = await space.createSpace('Garden plans');
    await space.api('POST', `/workspaces/${other.id}/links`, { links: [{ title: 'Seed catalogue', url: `${space.site}/seeds` }] });
    await space.app.bringToFront();
    await space.app.keyboard.press('Control+k');
    await input(space).fill('garden');
    await expect(option(space, 'Garden plans')).toBeVisible();
    await input(space).fill('beta');
    await expect(option(space, 'Beta')).toBeVisible();
    await input(space).fill('catalogue');
    await option(space, 'Seed catalogue').click();
    await space.expectOpen(['/seeds']);
    await space.settle();
    await space.expectOpen(['/seeds']);
});
