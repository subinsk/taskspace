/**
 * API behaviour against a real Postgres. Point DB_* or DATABASE_URL at a throwaway database
 * and run `npm run db:create-tables` first. Test users are removed afterwards.
 */
import { randomUUID } from 'crypto';
import request from 'supertest';
import { inArray } from 'drizzle-orm';
import app from '../../src/app';
import { db } from '../../src/data/drizzle';
import { users } from '../../src/data/schema';
import { googleAccount } from '../../src/config/passport';

const created: string[] = [];

async function signUp() {
    const email = `api-${randomUUID()}@test.local`;
    const res = await request(app).post('/api/v1/auth/register').send({ email, password: 'Passw0rd!x' }).expect(201);
    created.push(res.body.user.id);
    const call = (method: 'get' | 'post' | 'put' | 'patch' | 'delete', path: string, body?: object) =>
        request(app)[method](`/api/v1${path}`).set('Authorization', `Bearer ${res.body.token}`).set('X-Client', 'TaskSpace-Extension').send(body);
    const mutate = (type: string, entityId: string, payload: object, version = 0, intentId: string = randomUUID()) =>
        call('post', '/sync/mutate', { mutations: [{ type, entityId, version, payload, intentId, timestamp: Date.now() }] });
    return { email, call, mutate };
}

type User = Awaited<ReturnType<typeof signUp>>;

async function space(user: User) {
    const ws = (await user.call('post', '/workspaces', { title: 'Work' }).expect(201)).body;
    const add = async (url: string, groupId = ws.defaultGroupId) => {
        const id = randomUUID();
        await user.mutate('ADD_TAB', id, { groupId, url, title: url }).expect(200);
        return id;
    };
    const tabs = async (groupId = ws.defaultGroupId) => {
        const tree = (await user.call('get', `/workspaces/${ws.id}/tree`).expect(200)).body;
        return tree.groups.find((g: { id: string }) => g.id === groupId).tabs as { id: string; title: string; url: string; order_index: number }[];
    };
    return { id: ws.id as string, groupId: ws.defaultGroupId as string, add, tabs };
}

beforeAll(() => { jest.spyOn(console, 'log').mockImplementation(() => {}); });
afterAll(async () => {
    if (created.length > 0) await db.delete(users).where(inArray(users.id, created));
    await (db.$client as { end(): Promise<void> }).end();
});

describe('accounts', () => {
    it('signs in with the right password only, and refuses a taken email', async () => {
        const { email } = await signUp();
        await request(app).post('/api/v1/auth/login').send({ email, password: 'Passw0rd!x' }).expect(200);
        await request(app).post('/api/v1/auth/login').send({ email, password: 'nope' }).expect(401);
        await request(app).post('/api/v1/auth/register').send({ email, password: 'Passw0rd!x' }).expect(400);
    });

    it('does not join a Google sign-in to a password account, whose email was never verified', async () => {
        const { email } = await signUp();
        expect(await googleAccount({ id: randomUUID(), displayName: 'Owner', emails: [{ value: email, verified: true }] }))
            .toEqual({ refused: expect.any(String) });
    });

    it('gives a returning Google user the same account', async () => {
        const profile = { id: randomUUID(), displayName: 'G', emails: [{ value: `g-${randomUUID()}@test.local`, verified: true }] };
        const [first, second] = [await googleAccount(profile), await googleAccount(profile)];
        if (!('user' in first)) throw new Error('refused');
        created.push(first.user.id);
        expect(second).toEqual(first);
    });

    it('gives simultaneous requests the same Unsaved space', async () => {
        const user = await signUp();
        const results = await Promise.all(Array.from({ length: 6 }, () => user.call('get', '/users/me/ungrouped-context')));
        expect(new Set(results.map((r) => r.body.workspaceId)).size).toBe(1);
        expect((await user.call('get', '/workspaces')).body).toHaveLength(1);
    });
});

describe('saved tabs', () => {
    it('keeps the order tabs were added in, and a changed order', async () => {
        const user = await signUp();
        const ws = await space(user);
        const ids = [await ws.add('https://x.test/1'), await ws.add('https://x.test/2'), await ws.add('https://x.test/3')];
        expect((await ws.tabs()).map((t) => t.id)).toEqual(ids);

        await Promise.all([...ids].reverse().map((id, i) => user.call('patch', `/workspaces/${ws.id}/tabs/${id}`, { order_index: i }).expect(200)));
        expect((await ws.tabs()).map((t) => t.id)).toEqual([...ids].reverse());
    });

    it('moves a tab to the end of another group', async () => {
        const user = await signUp();
        const ws = await space(user);
        const other = (await user.call('post', `/workspaces/${ws.id}/groups`, { title: 'Other' }).expect(201)).body.id;
        const first = await ws.add('https://x.test/first', other);
        const moved = await ws.add('https://x.test/moved');
        await user.call('patch', `/workspaces/${ws.id}/tabs/${moved}`, { group_id: other }).expect(200);
        expect((await ws.tabs(other)).map((t) => t.id)).toEqual([first, moved]);
        expect(await ws.tabs()).toEqual([]);
        await user.call('patch', `/workspaces/${ws.id}/tabs/${moved}`, { group_id: randomUUID() }).expect(404);
    });

    it('moves a tab to another space of the same user only', async () => {
        const user = await signUp();
        const [from, to, foreign] = [await space(user), await space(user), await space(await signUp())];
        const id = await from.add('https://x.test/1');
        await user.call('patch', `/workspaces/${from.id}/tabs/${id}`, { group_id: foreign.groupId }).expect(404);
        await user.call('patch', `/workspaces/${from.id}/tabs/${id}`, { group_id: to.groupId }).expect(200);
        expect(await from.tabs()).toEqual([]);
        expect((await to.tabs()).map((t) => t.id)).toEqual([id]);
    });

    it('deletes a group together with its tabs', async () => {
        const user = await signUp();
        const ws = await space(user);
        await ws.add('https://x.test/1');
        await user.call('delete', `/workspaces/${ws.id}/groups/${ws.groupId}`).expect(204);
        expect((await user.call('get', '/sync/pull?since=0')).body.changes.tabs).toEqual([]);
    });
});

describe('sync', () => {
    it('applies a resent change only once', async () => {
        const user = await signUp();
        const ws = await space(user);
        const [id, intent] = [randomUUID(), randomUUID()];
        const payload = { groupId: ws.groupId, url: 'https://x.test/1', title: 'One' };
        await user.mutate('ADD_TAB', id, payload, 0, intent).expect(200);
        await user.mutate('ADD_TAB', id, payload, 0, intent).expect(200);
        expect(await ws.tabs()).toHaveLength(1);
    });

    it('reports the current version on a conflict, including after a change made in the app', async () => {
        const user = await signUp();
        const ws = await space(user);
        const id = await ws.add('https://x.test/1');
        await user.call('patch', `/workspaces/${ws.id}/tabs/${id}`, { title: 'Renamed' }).expect(200);
        const conflict = await user.mutate('UPDATE_TAB', id, { title: 'Stale' }, 1).expect(409);
        expect(conflict.body.conflict.version).toBe(2);
        await user.mutate('UPDATE_TAB', id, { title: 'Fresh' }, 2).expect(200);
        expect((await ws.tabs())[0].title).toBe('Fresh');
    });

    it('treats removing a tab that is already gone as done', async () => {
        const user = await signUp();
        await user.mutate('REMOVE_TAB', randomUUID(), {}, 1).expect(200);
    });

    it('rejects a malformed request', async () => {
        const user = await signUp();
        await user.call('post', '/sync/mutate', {}).expect(400);
    });
});

describe('failures', () => {
    it('refuses a change that can never succeed, so clients do not retry it forever', async () => {
        const user = await signUp();
        const ws = await space(user);
        await user.mutate('REMOVE_TAB', 'not-a-uuid', {}, 1).expect(422);
        await user.mutate('ADD_TAB', randomUUID(), { groupId: ws.groupId, url: 'https://x.test/\u0000', title: 'x' }).expect(422);
        await user.mutate('ADD_TAB', randomUUID(), { groupId: ws.groupId, url: 42, title: 'x' }).expect(422);
        expect(await ws.tabs()).toEqual([]);
    });

    it('survives the same change arriving twice at once', async () => {
        const user = await signUp();
        const ws = await space(user);
        const [id, intent] = [randomUUID(), randomUUID()];
        const send = () => user.mutate('ADD_TAB', id, { groupId: ws.groupId, url: 'https://x.test/1', title: 'One' }, 0, intent);
        await Promise.all([send(), send(), send()]);
        await send().expect(200);
        expect(await ws.tabs()).toHaveLength(1);
    });
});

describe('one user cannot touch another user\'s data', () => {
    it('through any tab, group or space route', async () => {
        const owner = await signUp();
        const intruder = await signUp();
        const ws = await space(owner);
        const own = await space(intruder);
        const id = await ws.add('https://x.test/secret');

        await intruder.call('get', `/workspaces/${ws.id}/tree`).expect(404);
        await intruder.call('get', `/workspaces/${ws.id}/groups`).expect(404);
        await intruder.call('patch', `/workspaces/${ws.id}/tabs/${id}`, { title: 'x' }).expect(404);
        await intruder.call('patch', `/workspaces/${own.id}/tabs/${id}`, { title: 'x' }).expect(404);
        await intruder.call('delete', `/workspaces/${ws.id}/tabs/${id}`).expect(404);
        await intruder.call('delete', `/workspaces/${ws.id}/groups/${ws.groupId}`).expect(404);
        await intruder.mutate('ADD_TAB', randomUUID(), { groupId: ws.groupId, url: 'https://evil.test', title: 'x' }).expect(409);
        await intruder.mutate('UPDATE_TAB', id, { url: 'https://evil.test' }, 1).expect(409);
        await intruder.mutate('MOVE_TAB', id, { groupId: own.groupId }, 1).expect(409);
        await intruder.mutate('REMOVE_TAB', id, {}, 1).expect(409);
        await intruder.mutate('DELETE_GROUP', ws.groupId, {}, 1).expect(409);
        await intruder.mutate('DELETE_WORKSPACE', ws.id, {}, 1).expect(409);
        const context = await intruder.call('put', '/users/me/active-context', { workspaceId: ws.id, groupId: ws.groupId }).expect(200);
        expect(context.body.groupId).toBeNull();

        expect(await ws.tabs()).toEqual([expect.objectContaining({ id, url: 'https://x.test/secret' })]);
    });
});
