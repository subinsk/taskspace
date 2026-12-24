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
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByText('Invalid credentials')).toBeVisible();
    await page.locator('#login-password').fill(rig.password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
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

test('AUTH-5 a forgotten password can be reset by email, once per link', { tag: '@email' }, async ({ rig }) => {
    const [oldSession, email] = [rig.token, rig.user.email];
    const page = await rig.ctx.newPage();
    await page.goto(`${WEB}/login`);
    await page.getByRole('link', { name: 'Forgot password?' }).click();
    await page.waitForURL(/\/forgot-password/); // the sign-in page has an Email field too
    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByRole('button', { name: 'Send reset link' }).click();
    await expect(page.getByText('Check your email')).toBeVisible();

    const link = await rig.mailedLink('reset-password');
    await rig.settle(1100); // sign-ins are only dated to the second
    await page.goto(link);
    await page.getByLabel('New password').fill('N3w-passw0rd');
    await page.getByRole('button', { name: 'Set password' }).click();
    await page.waitForURL(/\/app/, { timeout: 30_000 });

    const login = (password: string) => rig.api('POST', '/auth/login', { email, password });
    await expect(login(rig.password)).rejects.toThrow(/-> 401/);
    await expect(rig.api('GET', '/users/me')).rejects.toThrow(/-> 401/);
    rig.token = (await login('N3w-passw0rd')).token;
    expect(rig.token).not.toBe(oldSession);
    expect((await rig.api('GET', '/users/me')).emailVerified).toBe(true);

    await page.goto(link);
    await page.getByLabel('New password').fill('An0ther-one');
    await page.getByRole('button', { name: 'Set password' }).click();
    await rig.settle();
    await expect(page).toHaveURL(/\/reset-password/);
    await login('N3w-passw0rd');
});

test('AUTH-6 the app asks to confirm the email until that is done', { tag: '@email' }, async ({ rig }) => {
    await rig.mailedLink('verify-email');
    await rig.openApp('/app');
    const banner = rig.app.getByText('Please confirm your email');
    await expect(banner).toBeVisible();
    await rig.app.getByRole('button', { name: 'Send again' }).click();
    const link = await rig.mailedLink('verify-email', 2);
    const page = await rig.ctx.newPage();
    await page.goto(link);
    await expect(page.getByText('Email confirmed')).toBeVisible();
    await rig.app.bringToFront();
    await rig.app.reload();
    await expect(rig.app.locator('aside')).toBeVisible();
    await rig.settle(1500);
    await expect(banner).toHaveCount(0);
});

test('AUTH-7 returning from Google signs in only the tab that asked for it', async ({ rig }) => {
    const page = await rig.ctx.newPage();
    await page.route('**/auth/exchange?*', (route) => route.fulfill({ json: { token: rig.token, user: rig.user } }));
    await page.goto(`${WEB}/auth/callback?code=from-someone-else&state=theirs`);
    await page.waitForURL(/\/login\?error=/);
    expect(await page.evaluate(() => localStorage.getItem('auth_token'))).toBeNull();

    await page.evaluate(() => sessionStorage.setItem('google_state', 'ours'));
    await page.goto(`${WEB}/auth/callback?code=any&state=ours`);
    await page.waitForURL(/\/app\/workspaces\/.+\/groups\/.+/, { timeout: 30_000 });
});
