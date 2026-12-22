import { test as base, chromium, expect, type BrowserContext, type Page, type Worker } from '@playwright/test';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

export { expect };

const API = 'http://localhost:3001/api/v1';
export const WEB = 'http://localhost:3000';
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
    readonly password = 'Passw0rd!x';

    constructor(readonly profile: string, readonly site: string, private readonly headless: boolean) {}

    async launch(extraArgs: string[] = []) {
        this.ctx = await chromium.launchPersistentContext(this.profile, {
            channel: 'chromium',
            headless: this.headless,
            viewport: { width: 1280, height: 800 },
            args: [`--disable-extensions-except=${EXT_DIR}`, `--load-extension=${EXT_DIR}`, ...extraArgs],
        });
        await this.worker();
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

    /** Put the session in the browser exactly as the website's setAuth() does, then open the app. */
    async openApp(route = '/app') {
        this.app = await this.ctx.newPage();
        await this.app.goto(`${WEB}/privacy`);
        await this.app.evaluate(([t, u]) => {
            localStorage.setItem('auth_token', t);
            localStorage.setItem('user', u);
            document.cookie = 'taskspace_has_token=1; path=/; max-age=604800; SameSite=Lax';
        }, [this.token, JSON.stringify(this.user)]);
        await this.app.goto(WEB + route);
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
    }

    async open(p: string): Promise<Page> {
        const page = await this.ctx.newPage();
        await page.goto(this.site + p);
        return page;
    }

    /** Paths of every open tab on the fixture site, in tab-strip order. */
    async openPaths(): Promise<string[]> {
        const w = await this.worker();
        const urls = await w.evaluate(async () => (await (globalThis as any).chrome.tabs.query({}))
            .sort((a: any, b: any) => a.windowId - b.windowId || a.index - b.index).map((t: any) => t.url || t.pendingUrl));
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

    /** Assert something stays true, for "nothing extra happens" checks. */
    async settle(ms = 2500) {
        await new Promise((r) => setTimeout(r, ms));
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
