/** Reads that found nothing new are answered from memory. That must save the database work and never show old data. */
import { randomUUID } from 'crypto';
import request from 'supertest';
import { Client } from 'pg';
import app from '../../src/app';
import { db } from '../../src/data/drizzle';
import { workspaceMembers, workspaces } from '../../src/data/schema';
import { api, emailTo, PASSWORD, setUp, share, signUp, space, tokenIn, type User } from './helpers';

setUp();
jest.setTimeout(20_000);

/** Asks like a browser does: keeps answers, and asks whether they still hold. */
function browser(user: User) {
    const kept = new Map<string, { tag: string; body: unknown }>();
    const get = (path: string, tag?: string) => {
        const call = request(app).get(`/api/v1${path}`).set('Authorization', `Bearer ${user.token}`);
        return tag ? call.set('If-None-Match', tag) : call;
    };
    return {
        fresh: (path: string) => get(path),
        async read(path: string) {
            const res = await get(path, kept.get(path)?.tag);
            if (res.status === 304) return { unchanged: true, status: 200, body: kept.get(path)!.body };
            if (res.status === 200) kept.set(path, { tag: res.headers.etag, body: res.body });
            else kept.delete(path);
            return { unchanged: false, status: res.status, body: res.body };
        },
    };
}

const withoutTime = (body: any) => ({ ...body, timestamp: undefined });
const reads = (id: string) => ['/workspaces', `/workspaces/${id}/tree`, `/workspaces/${id}/groups`, `/workspaces/${id}/links`,
    `/workspaces/${id}/notes`, '/users/me/ungrouped-context', '/users/me/active-context', '/sync/pull?since=0'];

async function sharedSpace() {
    const [owner, member] = [await signUp(), await signUp()];
    const work = await space(owner);
    await share(owner, work.id, member);
    return { owner, member, work };
}

it('answers from memory when nothing changed', async () => {
    const { owner, work } = await sharedSpace();
    const tabs = browser(owner);
    for (const path of reads(work.id)) await tabs.read(path);
    for (const path of reads(work.id)) await tabs.read(path); // the first look can create the Unsaved space

    const query = jest.spyOn(Client.prototype, 'query');
    const again = [];
    for (const path of reads(work.id)) again.push((await tabs.read(path)).unchanged);
    const asked = query.mock.calls.length;
    query.mockRestore();
    expect(again).toEqual(reads(work.id).map(() => true));
    expect(asked).toBe(0);
});

it('never lets a kept answer hide a change, for anyone in the space', async () => {
    const { owner, member, work } = await sharedSpace();
    const other = await space(owner, 'Other');
    const people = [browser(owner), browser(member)];
    const wrong: string[] = [];
    const check = async (after: string) => {
        await Promise.all(people.flatMap((person, i) => [...reads(work.id), ...reads(other.id)].map(async (path) => {
            const seen = await person.read(path);
            const real = await person.fresh(path);
            const same = seen.status === real.status && JSON.stringify(withoutTime(seen.body)) === JSON.stringify(withoutTime(real.body));
            if (!same) wrong.push(`${after}: ${i ? 'member' : 'owner'} ${path}`);
        })));
    };
    for (const person of people) await person.read('/users/me/ungrouped-context'); // creates the Unsaved space
    await check('start');

    const tab = randomUUID();
    const [group, sent] = [randomUUID(), randomUUID()];
    let made: any;
    let session: any;
    const steps: [string, () => Promise<any>][] = [
        ['add tab', () => owner.mutate('ADD_TAB', tab, { groupId: work.groupId, url: 'https://a.test/', title: 'A' })],
        ['member adds tab', () => member.mutate('ADD_TAB', randomUUID(), { groupId: work.groupId, url: 'https://m.test/', title: 'M' })],
        ['update tab', () => owner.mutate('UPDATE_TAB', tab, { title: 'B' }, 1)],
        ['make tab in app', async () => { made = await owner.call('post', `${work.path}/groups/${work.groupId}/tabs`, { title: 'C', url: 'https://c.test/' }); return made; }],
        ['rename tab in app', () => owner.call('patch', `${work.path}/tabs/${made.body.id}`, { title: 'D' })],
        ['move tab to another space', () => owner.call('patch', `${work.path}/tabs/${made.body.id}`, { group_id: other.groupId })],
        ['remove tab in app', () => owner.call('delete', `${other.path}/tabs/${made.body.id}`)],
        ['remove tab', () => owner.mutate('REMOVE_TAB', tab, {}, 2)],
        ['restore tabs', async () => {
            session = (await owner.call('get', `${work.path}/groups/${work.groupId}/sessions`)).body[0];
            return owner.call('post', `${work.path}/groups/${work.groupId}/sessions/${session.id}/restore`);
        }],
        ['open group', () => owner.call('put', '/users/me/active-context', { workspaceId: work.id, groupId: work.groupId })],
        ['make group', () => member.call('post', `${work.path}/groups`, { title: 'New' })],
        ['make group by sync', () => owner.mutate('CREATE_GROUP', group, { workspaceId: work.id, title: 'Synced' })],
        ['group and tab together', () => owner.call('post', '/sync/mutate', { mutations: [
            { type: 'ADD_TAB', entityId: sent, version: 0, payload: { groupId: group, url: 'https://s.test/', title: 'S' }, intentId: randomUUID() },
            { type: 'UPDATE_GROUP', entityId: group, version: 1, payload: { title: 'Both' }, intentId: randomUUID() },
        ] })],
        ['rename group', () => member.call('patch', `${work.path}/groups/${group}`, { title: 'Renamed' })],
        ['delete group', () => owner.call('delete', `${work.path}/groups/${group}`)],
        ['rename space', () => owner.call('patch', work.path, { title: 'Work 2' })],
        ['add link', () => member.call('post', `${work.path}/links`, { links: [{ url: 'https://l.test/', title: 'L' }] })],
        ['write notes', () => member.call('put', `${work.path}/notes`, { text: 'Hello', version: 0 })],
        ['make space', () => owner.call('post', '/workspaces', { title: 'Third' })],
        ['member leaves', () => owner.call('delete', `${work.path}/members/${member.id}`)],
        ['delete space', () => owner.call('delete', work.path)],
    ];
    for (const [name, step] of steps) {
        const { status } = await step();
        if (status >= 300) wrong.push(`${name} failed: ${status}`);
        await check(name);
    }
    expect(wrong).toEqual([]);
}, 60_000);

it('does not reload shared things, or other people, when only tabs change', async () => {
    const { owner, member, work } = await sharedSpace();
    const [mine, theirs] = [browser(owner), browser(member)];
    const unchanged = async (person: typeof mine) => {
        const answers = await Promise.all(reads(work.id).map(async (path) => [path, (await person.read(path)).unchanged] as const));
        return answers.filter(([, same]) => !same).map(([path]) => path);
    };
    for (const person of [mine, theirs, mine, theirs]) await unchanged(person);

    await work.add('https://a.test/');
    expect(await unchanged(theirs)).toEqual([]);
    expect(await unchanged(mine)).toEqual([`/workspaces/${work.id}/tree`, '/sync/pull?since=0']);
});

it('notices when a space becomes shared, and leaves people who share nothing alone', async () => {
    const [owner, guest, stranger] = [await signUp(), await signUp(), await signUp()];
    const work = await space(owner);
    const [mine, theirs, apart] = [browser(owner), browser(guest), browser(stranger)];
    for (const person of [mine, theirs, apart]) {
        await person.read('/users/me/ungrouped-context');
        await person.read('/workspaces');
    }
    const shared = async (person: typeof mine) => ((await person.read('/workspaces')).body as any[]).find((s) => s.id === work.id);

    await owner.call('patch', work.path, { title: 'Before' }).expect(200);
    expect((await theirs.read('/workspaces')).unchanged).toBe(true);

    await share(owner, work.id, guest);
    expect(await shared(mine)).toMatchObject({ title: 'Before', shared: true });
    expect(await shared(theirs)).toMatchObject({ title: 'Before', owned: false });

    await owner.call('patch', work.path, { title: 'After' }).expect(200);
    expect(await shared(theirs)).toMatchObject({ title: 'After' });
    await guest.call('delete', `${work.path}/members/${guest.id}`).expect(204);
    expect(await shared(theirs)).toBeUndefined();
    expect(await shared(mine)).toMatchObject({ shared: false });

    expect((await apart.read('/workspaces')).unchanged).toBe(true);
});

it('knows about sharing from before the server started', async () => {
    const [owner, guest] = [await signUp(), await signUp()]; // the server has not looked either of them up yet
    const [work] = await db.insert(workspaces).values({ user_id: owner.id, title: 'Old' }).returning();
    await db.insert(workspaceMembers).values({ workspace_id: work.id, user_id: guest.id });
    const theirs = browser(guest);
    await theirs.read('/workspaces');
    await owner.call('patch', `/workspaces/${work.id}`, { title: 'New' }).expect(200);
    expect((await theirs.read('/workspaces')).body).toMatchObject([{ title: 'New' }]);
});

it('does not mix up two people, or keep errors', async () => {
    const [a, b] = [await signUp(), await signUp()];
    const work = await space(a);
    const { headers } = await browser(a).fresh(work.path + '/links').expect(200);
    expect(headers['cache-control']).toBe('private, no-cache');
    expect(headers.vary).toMatch(/Authorization/);
    const call = await request(app).get(`/api/v1${work.path}/links`).set('Authorization', `Bearer ${b.token}`).set('If-None-Match', headers.etag);
    expect(call.status).toBe(404);
    expect(call.headers.etag).not.toContain(b.id);
});

it('ends old sign-ins at once when the password is reset', async () => {
    const user = await signUp();
    await user.call('get', '/workspaces').expect(200);
    await new Promise((r) => setTimeout(r, 1100)); // tokens only record whole seconds
    await api('post', '/auth/forgot-password', { email: user.email }).expect(200);
    const token = tokenIn((await emailTo(user.email, /Reset/)).text);
    await api('post', '/auth/reset-password', { token, password: `${PASSWORD}2` }).expect(200);
    await user.call('get', '/workspaces').expect(401);
});
