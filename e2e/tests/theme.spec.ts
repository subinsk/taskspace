import { test, expect } from './fixtures';

test('THEME-1 the dark theme can be chosen, and stays without a light flash', async ({ space }) => {
    const { app } = space;
    const theme = () => app.evaluate(() => document.documentElement.dataset.theme);
    const brightness = () => app.locator('main').evaluate((e) => {
        const c = document.createElement('canvas').getContext('2d')!;
        c.fillStyle = getComputedStyle(e).backgroundColor;
        c.fillRect(0, 0, 1, 1);
        return Math.max(...c.getImageData(0, 0, 1, 1).data.slice(0, 3));
    });
    await app.emulateMedia({ colorScheme: 'light' });
    expect(await theme()).toBe('light');
    expect(await brightness()).toBeGreaterThan(200);

    await app.getByRole('button', { name: 'Dark theme' }).click();
    await expect(app.getByRole('button', { name: 'Dark theme' })).toHaveAttribute('aria-pressed', 'true');
    expect(await theme()).toBe('dark');
    await expect.poll(brightness).toBeLessThan(80);

    // Already dark before the app itself runs
    await app.reload({ waitUntil: 'commit' });
    await app.waitForSelector('body', { state: 'attached' });
    expect(await theme()).toBe('dark');
});

test('THEME-2 without a choice, the theme is the one of the computer, also when that changes', async ({ space }) => {
    const { app } = space;
    const page = app.locator('html');
    await app.emulateMedia({ colorScheme: 'dark' });
    await expect(page).toHaveAttribute('data-theme', 'dark');
    await app.emulateMedia({ colorScheme: 'light' });
    await expect(page).toHaveAttribute('data-theme', 'light');

    await app.getByRole('button', { name: 'Light theme' }).click();
    await app.emulateMedia({ colorScheme: 'dark' });
    await expect(page).toHaveAttribute('data-theme', 'light');
    await app.getByRole('button', { name: 'Same as my computer' }).click();
    await expect(page).toHaveAttribute('data-theme', 'dark');
});
