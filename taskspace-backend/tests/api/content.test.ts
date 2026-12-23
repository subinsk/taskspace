import { randomUUID } from 'crypto';
import { asc, eq } from 'drizzle-orm';
import { db } from '../../src/data/drizzle';
import { tabSessions } from '../../src/data/schema';
import { setUp, signUp, space, type User } from './helpers';

setUp();

type Session = { id: string; started_at: string; tabs: { url: string }[] };

describe('saved links', () => {
    const link = (n: number | string) => ({ title: `Link ${n}`, url: `https://x.test/${n}` });

    it('are added in order, renamed and removed', async () => {
        const user = await signUp();
        const { path } = await space(user);
        const urls = async () => (await user.call('get', `${path}/links`).expect(200)).body.map((l: { url: string }) => l.url);
        const added = (await user.call('post', `${path}/links`, { links: [link(1), link(2), link(3)] }).expect(201)).body;
        expect(added).toHaveLength(3);
        expect(await urls()).toEqual([1, 2, 3].map((n) => link(n).url));

        expect((await user.call('patch', `${path}/links/${added[0].id}`, { title: 'New' }).expect(200)).body.title).toBe('New');
        await user.call('patch', `${path}/links/${added[0].id}`, { title: ' ' }).expect(400);
        await user.call('delete', `${path}/links/${added[1].id}`).expect(204);
        await user.call('delete', `${path}/links/${added[1].id}`).expect(404);
        expect(await urls()).toEqual([1, 3].map((n) => link(n).url));
    });

    it('are kept once per address', async () => {
        const user = await signUp();
        const { path } = await space(user);
        const add = async (...links: object[]) => (await user.call('post', `${path}/links`, { links }).expect(201)).body;
        expect(await add(link(1), { ...link(1), title: 'Again' })).toEqual([expect.objectContaining({ title: 'Link 1' })]);
        expect(await add(link(1), link(2))).toEqual([expect.objectContaining({ title: 'Link 2' })]);
        expect(await add(link(1))).toEqual([]);
        expect(await add({ url: 'https://x.test/untitled' })).toEqual([expect.objectContaining({ title: 'https://x.test/untitled' })]);
    });

    it('can only be web pages', async () => {
        const user = await signUp();
        const { path } = await space(user);
        for (const url of ['javascript:alert(1)', 'data:text/html,x', 'x.test', ' https://x.test', 'https://', '', 5, undefined]) {
            await user.call('post', `${path}/links`, { links: [link(1), { title: 'x', url }] }).expect(400);
        }
        for (const links of [undefined, [], 'x', [null], Array.from({ length: 201 }, (_, i) => link(i))]) {
            await user.call('post', `${path}/links`, { links }).expect(400);
        }
        expect((await user.call('get', `${path}/links`)).body).toEqual([]);
        const [saved] = (await user.call('post', `${path}/links`, { links: [{ ...link(1), favicon: 'javascript:x' }] }).expect(201)).body;
        expect(saved.favicon).toBeNull();
    });
});

describe('notes', () => {
    it('are saved, and never silently overwrite someone else\'s change', async () => {
        const user = await signUp();
        const { path } = await space(user);
        const put = (text: unknown, version: unknown) => user.call('put', `${path}/notes`, { text, version });
        expect((await user.call('get', `${path}/notes`).expect(200)).body).toEqual({ text: '', version: 0 });
        expect((await put('one', 0).expect(200)).body).toEqual({ text: 'one', version: 1 });
        expect((await put('other first note', 0).expect(409)).body).toEqual({ error: expect.any(String), current: { text: 'one', version: 1 } });
        await put('two', 1).expect(200);
        expect((await put('late', 1).expect(409)).body.current).toEqual({ text: 'two', version: 2 });
        expect((await user.call('get', `${path}/notes`)).body).toEqual({ text: 'two', version: 2 });

        const together = await Promise.all([put('a', 2), put('b', 2), put('c', 2)]);
        expect(together.map((r) => r.status).sort()).toEqual([200, 409, 409]);
    });

    it('can be long, in any script, but not endless', async () => {
        const user = await signUp();
        const { path } = await space(user);
        const long = 'അ'.repeat(50_000);
        await user.call('put', `${path}/notes`, { text: long, version: 0 }).expect(200);
        expect((await user.call('get', `${path}/notes`)).body.text).toBe(long);
        await user.call('put', `${path}/notes`, { text: long + 'x', version: 1 }).expect(400);
        for (const body of [{ text: 'x' }, { version: 1 }, { text: 5, version: 1 }, {}]) await user.call('put', `${path}/notes`, body).expect(400);
    });
});

describe('tab history', () => {
    const url = (n: number | string) => `https://x.test/${n}`;
    const sessions = async (user: User, ws: { path: string; groupId: string }): Promise<Session[]> =>
        (await user.call('get', `${ws.path}/groups/${ws.groupId}/sessions`).expect(200)).body;
    const urls = (session: Session) => session.tabs.map((t) => t.url);
    const setUpTabs = async (count: number) => {
        const user = await signUp();
        const ws = await space(user);
        const ids: string[] = [];
        for (let i = 1; i <= count; i++) ids.push(await ws.add(url(i)));
        return { user, ws, ids };
    };

    it('records the whole group once when tabs are closed one by one, from the app or the browser', async () => {
        const { user, ws, ids } = await setUpTabs(3);
        expect(await sessions(user, ws)).toEqual([]);
        await user.call('delete', `${ws.path}/tabs/${ids[1]}`).expect(204);
        await user.mutate('REMOVE_TAB', ids[0], {}, 1).expect(200);
        await user.mutate('REMOVE_TAB', ids[2], {}, 1).expect(200);
        const found = await sessions(user, ws);
        expect(found.map(urls)).toEqual([[url(1), url(2), url(3)]]);
    });

    it('also holds tabs opened, or moved to another page, after the record was made', async () => {
        const { user, ws, ids } = await setUpTabs(2);
        await user.mutate('REMOVE_TAB', ids[0], {}, 1).expect(200);
        const late = await ws.add(url('late'));
        await user.mutate('UPDATE_TAB', ids[1], { url: url('moved') }, 1).expect(200);
        await user.mutate('REMOVE_TAB', late, {}, 1).expect(200);
        await user.mutate('REMOVE_TAB', ids[1], {}, 2).expect(200);
        expect((await sessions(user, ws)).map(urls)).toEqual([[url(1), url('moved'), url('late')]]);
    });

    it('starts a new record after an hour and keeps the last 30', async () => {
        const { user, ws, ids } = await setUpTabs(3);
        const age = (id: string, hours: number) => db.update(tabSessions).set({ started_at: new Date(Date.now() - hours * 3_600_000) }).where(eq(tabSessions.id, id));
        await user.mutate('REMOVE_TAB', ids[0], {}, 1).expect(200);
        const [first] = await sessions(user, ws);
        await age(first.id, 40);
        await db.insert(tabSessions).values(Array.from({ length: 29 }, (_, i) => ({
            group_id: ws.groupId, user_id: user.id, tabs: [], started_at: new Date(Date.now() - (i + 2) * 3_600_000),
        })));
        await user.mutate('REMOVE_TAB', ids[1], {}, 1).expect(200);
        const found = await sessions(user, ws);
        expect(found).toHaveLength(30);
        expect(urls(found[0])).toEqual([url(2), url(3)]);
        expect(found.some((s) => s.id === first.id)).toBe(false);
    });

    it('is recorded once when the app and the extension remove tabs at the same moment', async () => {
        const { user, ws, ids } = await setUpTabs(6);
        await Promise.all(ids.flatMap((id) => [
            user.call('delete', `${ws.path}/tabs/${id}`).then((r) => expect([204, 404]).toContain(r.status)),
            user.mutate('REMOVE_TAB', id, {}, 1).then((r) => expect(r.status).toBe(200)),
        ]));
        expect(await ws.tabs()).toEqual([]);
        const found = await sessions(user, ws);
        expect(found).toHaveLength(1);
        expect(urls(found[0]).sort()).toEqual([1, 2, 3, 4, 5, 6].map(url));
    });

    it('restores what is missing, at the end, without duplicates', async () => {
        const { user, ws, ids } = await setUpTabs(3);
        const again = await ws.add(url(3));
        for (const id of [ids[0], ids[2], again]) await user.mutate('REMOVE_TAB', id, {}, 1).expect(200);
        const [{ id }] = await sessions(user, ws);
        const restore = () => user.call('post', `${ws.path}/groups/${ws.groupId}/sessions/${id}/restore`);
        expect((await restore().expect(200)).body).toEqual({ restored: 2 });
        expect((await ws.tabs()).map((t) => t.url)).toEqual([url(2), url(1), url(3)]);
        expect((await restore().expect(200)).body).toEqual({ restored: 0 });
        await user.call('post', `${ws.path}/groups/${ws.groupId}/sessions/${randomUUID()}/restore`).expect(404);
    });

    it('ignores tabs that are not web pages, and moves', async () => {
        const user = await signUp();
        const ws = await space(user);
        const other = (await user.call('post', `${ws.path}/groups`, { title: 'Other' }).expect(201)).body.id;
        const blank = (await user.call('post', `${ws.path}/groups/${ws.groupId}/tabs`, { title: 'Blank' }).expect(201)).body.id;
        const moved = await ws.add(url('m'));
        await user.call('patch', `${ws.path}/tabs/${moved}`, { group_id: other }).expect(200);
        await user.call('delete', `${ws.path}/tabs/${blank}`).expect(204);
        expect(await db.select().from(tabSessions).where(eq(tabSessions.user_id, user.id)).orderBy(asc(tabSessions.started_at))).toEqual([]);
    });
});
