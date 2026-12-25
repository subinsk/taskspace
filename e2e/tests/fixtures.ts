import { test as base, chromium, expect, type BrowserContext, type Page, type Worker } from '@playwright/test';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

export { expect };

const API = process.env.E2E_API_URL ?? 'http://localhost:3001/api/v1';
export const WEB = process.env.E2E_WEBSITE_URL ?? 'http://localhost:3000';
const MAIL = 'http://localhost:8025';
const EXT_DIR = path.resolve(process.env.EXT_DIR ?? path.join(__dirname, '../../taskspace-extension/dist'));

type Tab = { id: string; title: string; url: string; order_index: number };
type Tree = { workspace: { id: string; title: string }; groups: { id: string; title: string; tabs: Tab[] }[] };

/** A logged-in user driving a real Chromium with the extension loaded. */
export class Rig {
    ctx!: BrowserContext;
    app!: Page;
    token = '';
    user: { id: string; email: string; name: string } = { id: '', email: '', name: '' };
    workspaceId = '';
    private installTab?: Page;
    readonly password = 'Passw0rd!x';

    constructor(readonly profile: string, readonly site: string, private readonly headless: boolean) {}

    async launch(extraArgs: string[] = []) {
        const firstTime = !fs.existsSync(path.join(this.profile, 'Default'));
        this.ctx = await chromium.launchPersistentContext(this.profile, {
            channel: 'chromium',
            headless: this.headless,
            viewport: { width: 1280, height: 800 },
            args: [`--disable-extensions-except=${EXT_DIR}`, `--load-extension=${EXT_DIR}`, ...extraArgs],
        });
        await this.worker();
        if (!firstTime) return;
        // Once installed, the extension opens TaskSpace itself
        const opened = () => this.ctx.pages().find((p) => p.url().startsWith(WEB));
        await expect.poll(() => !!opened(), { message: 'TaskSpace tab opened by the installation', timeout: 25_000 }).toBe(true);
        this.installTab = opened();
    }

    async worker(): Promise<Worker> {
        return this.ctx.serviceWorkers()[0] ?? this.ctx.waitForEvent('serviceworker');
    }

    async api<T = any>(method: string, route: string, body?: unknown): Promise<T> {
        const res = await fetch(API + route, {
            method,
            headers: { 'content-type': 'application/json', 'x-client': 'TaskSpace-Website', authorization: `Bearer ${this.token}` },
            body: body === undefined ? undefined : JSON.stringify(body),
        });
        if (!res.ok) throw new Error(`${method} ${route} -> ${res.status} ${await res.text()}`);
        return res.status === 204 ? (undefined as T) : res.json();
    }

    async register() {
        const email = `e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@test.local`;
        const r = await this.api<{ token: string; user: any }>('POST', '/auth/register', { email, password: this.password, name: 'E2E User' });
        this.token = r.token;
        this.user = r.user;
    }

    /** Put the session in the browser exactly as the website's setAuth() does, then open the app in the TaskSpace tab. */
    async openApp(route = '/app') {
        this.app = this.installTab ?? await this.ctx.newPage();
        this.installTab = undefined;
        await this.app.goto(`${WEB}/privacy`);
        await this.app.evaluate(([t, u]) => {
            localStorage.setItem('auth_token', t);
            localStorage.setItem('user', u);
            document.cookie = 'taskspace_has_token=1; path=/; max-age=604800; SameSite=Lax';
        }, [this.token, JSON.stringify(this.user)]);
        await this.app.goto(WEB + route);
    }

    /** Links of this kind in the emails this user got, oldest first, e.g. mailedLinks('reset-password'). */
    async mailedLinks(page: string): Promise<string[]> {
        const mails: { text: string }[] = await (await fetch(`${MAIL}/?to=${encodeURIComponent(this.user.email)}`)).json();
        return mails.flatMap((m) => m.text.match(new RegExp(`${WEB}/${page}\\S+`)) ?? []);
    }

    /** Wait for the nth email with such a link. */
    async mailedLink(page: string, nth = 1): Promise<string> {
        await expect.poll(async () => (await this.mailedLinks(page)).length, { message: `emails with a ${page} link` }).toBe(nth);
        return (await this.mailedLinks(page))[nth - 1];
    }

    /** Let someone into a space, without the invitation screens. */
    async share(other: Rig, workspaceId = this.workspaceId) {
        const { link } = await this.api('POST', `/workspaces/${workspaceId}/invites`, { email: other.user.email });
        await other.api('POST', `/invites/${link.split('/').pop()}/accept`);
        other.workspaceId = workspaceId;
    }

    async createSpace(title: string): Promise<{ id: string; groupId: string }> {
        const w = await this.api('POST', '/workspaces', { title });
        return { id: w.id, groupId: w.defaultGroupId };
    }

    async createGroup(title: string, workspaceId = this.workspaceId): Promise<string> {
        return (await this.api('POST', `/workspaces/${workspaceId}/groups`, { title })).id;
    }

    /** Switch group the way a user does: click it in the sidebar. */
    async switchTo(title: string) {
        await this.app.bringToFront();
        await this.app.locator('aside a[href*="/groups/"]', { hasText: new RegExp(`^${title}$`) }).click();
        await this.app.waitForURL(/\/groups\//);
        await expect(this.app.getByRole('heading', { level: 1, name: title })).toBeVisible();
        await this.extensionHeard();
    }

    /**
     * Wait until the extension knows which group is on screen. The click takes a few milliseconds to reach it, and no
     * person opens a tab before that. The switch itself is still running after this.
     */
    async extensionHeard() {
        const groupId = this.app.url().split('/groups/')[1];
        const w = await this.worker();
        await expect.poll(() => w.evaluate(async () => (await (globalThis as any).chrome.storage.session.get('taskspace_tab_session'))
            .taskspace_tab_session?.activeGroupId), { intervals: [20] }).toBe(groupId);
    }

    async open(p: string): Promise<Page> {
        const page = await this.ctx.newPage();
        await page.goto(this.site + p);
        return page;
    }

    /** Paths of the tabs in sight on the fixture site, in tab-strip order; or of those in the minimized window. */
    async openPaths(hidden = false): Promise<string[]> {
        const w = await this.worker();
        const urls = await w.evaluate(async (hidden) => (await (globalThis as any).chrome.windows.getAll({ populate: true }))
            .filter((win: any) => (win.state === 'minimized') === hidden)
            .sort((a: any, b: any) => a.id - b.id).flatMap((win: any) => win.tabs).map((t: any) => t.url || t.pendingUrl), hidden);
        return urls.filter((u: string) => u?.startsWith(this.site)).map((u: string) => u.slice(this.site.length));
    }

    async tree(workspaceId = this.workspaceId): Promise<Tree> {
        return this.api('GET', `/workspaces/${workspaceId}/tree`);
    }

    /** Saved tab paths of one group, in saved order. */
    async saved(groupTitle: string, workspaceId = this.workspaceId): Promise<string[]> {
        const g = (await this.tree(workspaceId)).groups.find((x) => x.title === groupTitle);
        return (g?.tabs ?? []).map((t) => t.url.replace(this.site, ''));
    }

    async expectSaved(groupTitle: string, paths: string[], workspaceId = this.workspaceId) {
        await expect.poll(() => this.saved(groupTitle, workspaceId), { message: `saved tabs of ${groupTitle}` }).toEqual(paths);
    }

    async expectOpen(paths: string[]) {
        await expect.poll(() => this.openPaths(), { message: 'open browser tabs' }).toEqual(paths);
    }

    async expectHidden(paths: string[]) {
        await expect.poll(async () => (await this.openPaths(true)).sort(), { message: 'hidden browser tabs' }).toEqual(paths);
    }

    /** Press one of the extension's shortcuts. Playwright cannot press keys that Chrome itself handles. */
    async shortcut(command: string) {
        await (await this.worker()).evaluate((c) => (globalThis as any).chrome.commands.onCommand.dispatch(c), command);
    }

    /** Assert something stays true, for "nothing extra happens" checks. */
    async settle(ms = 2500) {
        await new Promise((r) => setTimeout(r, ms));
    }

    /** The app left a page that no longer exists, and is not jumping back and forth. */
    async expectLeft(id: string) {
        await expect.poll(() => this.app.url(), { timeout: 25_000 }).not.toContain(id);
        await this.settle(1500); // it may still move on to another space once
        let moves = 0;
        const count = () => { moves++; };
        this.app.on('framenavigated', count);
        await this.settle(4000);
        this.app.off('framenavigated', count);
        expect(moves, 'page changes while nobody does anything').toBe(0);
        expect(this.app.url()).not.toContain(id);
    }

    /** Kill the extension service worker, as Chrome does after ~30s idle. */
    async killWorker() {
        const page = await this.ctx.newPage();
        const cdp = await this.ctx.browser()!.newBrowserCDPSession();
        const { targetInfos } = await cdp.send('Target.getTargets');
        for (const t of targetInfos.filter((x) => x.type === 'service_worker' && x.url.startsWith('chrome-extension://'))) {
            await cdp.send('Target.closeTarget', { targetId: t.targetId });
        }
        await page.close();
        await this.settle(500);
    }
}

export const test = base.extend<{ site: string; rig: Rig; space: Rig }>({
    site: async ({}, use) => {
        const server = http.createServer((req, res) => {
            res.setHeader('content-type', 'text/html');
            res.end(`<title>Page ${req.url}</title><h1>${req.url}</h1>`);
        });
        await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
        await use(`http://127.0.0.1:${(server.address() as any).port}`);
        server.closeAllConnections();
        server.close();
    },
    /** Browser + registered user, app not opened yet. */
    rig: async ({ site, headless }, use) => {
        const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'taskspace-e2e-'));
        const rig = new Rig(profile, site, headless ?? true);
        await rig.register();
        await rig.launch();
        await use(rig);
        await rig.ctx.close().catch(() => {});
        fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    },
    /** Space "Work" with groups Alpha and Beta, Alpha open and active. */
    space: async ({ rig }, use) => {
        const w = await rig.createSpace('Work');
        rig.workspaceId = w.id;
        const alpha = await rig.createGroup('Alpha');
        await rig.createGroup('Beta');
        await rig.openApp(`/app/workspaces/${w.id}/groups/${alpha}`);
        await expect(rig.app.getByRole('heading', { level: 1, name: 'Alpha' })).toBeVisible();
        await rig.settle(1500);
        await use(rig);
    },
});

/** Someone at another computer: the same account, or a new one. */
export async function withSecondBrowser(first: Rig, who: 'same account' | 'new account' | 'signed out', use: (second: Rig) => Promise<void>) {
    const second = new Rig(first.profile + '-second', first.site, true);
    if (who === 'same account') Object.assign(second, { token: first.token, user: first.user, workspaceId: first.workspaceId });
    if (who === 'new account') await second.register();
    await second.launch();
    try {
        await use(second);
    } finally {
        await second.ctx.close().catch(() => {});
        fs.rmSync(second.profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
}

/** Another user who only talks to the API. */
export async function person(near: Rig): Promise<Rig> {
    const other = new Rig('', near.site, true);
    await other.register();
    return other;
}

/** A tab's row in the app. */
export const row = (r: Rig, title: string) => r.app.locator('main [draggable=true]', { hasText: title });

/** Choose something from a group's menu on the page. */
export const menu = async (r: Rig, item: string) => {
    await r.app.bringToFront();
    await r.app.locator('main button[title=Options]').first().click();
    await r.app.getByRole('button', { name: item, exact: true }).click();
};

/** The space on screen, at the top of the sidebar. Click it to see the others. */
export const switcher = (r: Rig) => r.app.locator('aside').getByRole('button', { name: /^Switch space/ });

/** A space in the switcher's list, which has to be open. */
export const spaceOption = (r: Rig, id: string) => r.app.getByRole('group', { name: 'Spaces' }).locator(`a[href="/app/workspaces/${id}"]`);

/** Go to another space the way a user does. */
export const switchSpace = async (r: Rig, id: string) => {
    await r.app.bringToFront();
    await switcher(r).click();
    await spaceOption(r, id).click();
    await r.app.waitForURL(new RegExp(`/workspaces/${id}`));
};

/** Open the menu of the space on screen. */
export const spaceMenu = async (r: Rig) => {
    await r.app.bringToFront();
    await r.app.locator('aside button[title="Space options"]').click();
};

/** Open the menu of a group in the sidebar, by the address it links to. */
export const sidebarMenu = async (r: Rig, href: string) => {
    await r.app.bringToFront();
    const item = r.app.locator(`aside div:has(> a[href="${href}"])`);
    await item.hover();
    await item.locator('button[title="Group options"]').click();
};

/** Open these pages in Alpha and wait until the app shows them. */
export const seed = async (r: Rig, paths: string[]) => {
    for (const p of paths) await r.open(p);
    await r.expectSaved('Alpha', paths);
    await r.app.reload();
    for (const p of new Set(paths)) await expect(row(r, `Page ${p}`).first()).toBeVisible();
};

export const groupId = async (r: Rig, title: string, workspaceId = r.workspaceId) =>
    (await r.tree(workspaceId)).groups.find((g) => g.title === title)!.id;
