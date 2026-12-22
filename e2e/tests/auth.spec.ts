import { test, expect, WEB } from './fixtures';

test('AUTH-1 signing up lands in a ready-to-use group', async ({ rig }) => {
    const page = await rig.ctx.newPage();
    await page.goto(`${WEB}/signup`);
    await page.locator('input[type=email]').fill(`signup-${Date.now()}@test.local`);
    for (const i of await page.locator('input:not([type=email])').all()) await i.fill('Passw0rd!x');
    await page.locator('button[type=submit]').click();
    await page.waitForURL(/\/app\/workspaces\/.+\/groups\/.+/, { timeout: 30_000 });
});

test('AUTH-2 login works and a wrong password shows an error', async ({ rig }) => {
    const page = await rig.ctx.newPage();
    await page.goto(`${WEB}/login`);
    await page.locator('#login-email').fill(rig.user.email);
    await page.locator('#login-password').fill('wrong-password');
    await page.getByRole('button', { name: 'Sign In', exact: true }).click();
    await expect(page.getByText('Invalid credentials')).toBeVisible();
    await page.locator('#login-password').fill(rig.password);
    await page.getByRole('button', { name: 'Sign In', exact: true }).click();
    await page.waitForURL(/\/app/, { timeout: 30_000 });
});

test('AUTH-3 the app redirects to login when signed out', async ({ rig }) => {
    const page = await rig.ctx.newPage();
    await page.goto(`${WEB}/app`);
    await expect(page).toHaveURL(/\/login\?redirect=/);
});

test('AUTH-4 signing out stops the extension saving tabs', async ({ space }) => {
    await space.open('/before');
    await space.expectSaved('Alpha', ['/before']);
    await space.app.bringToFront();
    await space.app.getByRole('button', { name: 'Sign out' }).click();
    await space.app.waitForURL(/\/login/);
    await space.settle(1000);
    await space.open('/after-logout');
    await space.settle(6500);
    expect(await space.saved('Alpha')).toEqual(['/before']);
});
