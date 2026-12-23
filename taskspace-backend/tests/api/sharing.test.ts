import { randomUUID } from 'crypto';
import { eq } from 'drizzle-orm';
import { db } from '../../src/data/drizzle';
import { workspaceInvites } from '../../src/data/schema';
import { mailer } from '../../src/services/mail';
import { addTab, api, emailTo, outbox, setUp, share, signUp, space, tabsOf, tokenIn, type User } from './helpers';

setUp();

const tokenOf = (link: string) => link.split('/').pop()!;
const spaces = async (user: User) => (await user.call('get', '/workspaces').expect(200)).body;
const verify = async (user: User) =>
    api('post', '/auth/verify-email', { token: tokenIn((await emailTo(user.email, /Confirm/)).text) }).expect(200);

/** A space shared by an owner with a member. */
async function shared() {
    const [owner, member] = [await signUp(), await signUp()];
    const ws = await space(owner, 'Team');
    await share(owner, ws.id, member);
    return { owner, member, ws };
}

describe('inviting', () => {
    it('lets whoever opens the link first join, once', async () => {
        const [owner, member, late] = [await signUp(), await signUp(), await signUp()];
        const ws = await space(owner, 'Team');
        const { body } = await owner.call('post', `${ws.path}/invites`, { email: 'someone@test.local' }).expect(201);
        expect(body).toMatchObject({ emailed: false, link: expect.stringMatching(/\/app\/invite\/[\w-]{32}$/) });
        const invite = `/invites/${tokenOf(body.link)}`;

        await api('get', invite).expect(401);
        const { name } = (await owner.call('get', '/users/me')).body;
        expect((await member.call('get', invite).expect(200)).body).toEqual({ workspaceTitle: 'Team', invitedBy: name });
        // The owner trying the link must not use it up
        expect((await owner.call('post', `${invite}/accept`).expect(200)).body).toEqual({ workspaceId: ws.id });
        expect((await member.call('post', `${invite}/accept`).expect(200)).body).toEqual({ workspaceId: ws.id });
        await late.call('get', invite).expect(404);
        await late.call('post', `${invite}/accept`).expect(404);
        await late.call('get', `${ws.path}/tree`).expect(404);

        expect((await owner.call('get', `${ws.path}/members`)).body).toEqual({
            members: [
                { id: owner.id, name, email: owner.email, owner: true },
                expect.objectContaining({ id: member.id, email: member.email, owner: false }),
            ],
            invites: [],
        });
    });

    it('lets in only one of two people who open it together', async () => {
        const [owner, a, b] = [await signUp(), await signUp(), await signUp()];
        const ws = await space(owner);
        const { link } = (await owner.call('post', `${ws.path}/invites`, { email: a.email }).expect(201)).body;
        const results = await Promise.all([a, b].map((u) => u.call('post', `/invites/${tokenOf(link)}/accept`)));
        expect(results.map((r) => r.status).sort()).toEqual([200, 404]);
    });

    it('can be cancelled, and expires', async () => {
        const [owner, guest] = [await signUp(), await signUp()];
        const ws = await space(owner);
        const invite = async () => (await owner.call('post', `${ws.path}/invites`, { email: guest.email }).expect(201)).body;
        const pending = async () => (await owner.call('get', `${ws.path}/members`)).body.invites;

        const first = await invite();
        expect(await pending()).toEqual([{ id: first.id, email: guest.email, expires_at: expect.any(String) }]);
        await owner.call('delete', `${ws.path}/invites/${first.id}`).expect(204);
        await owner.call('delete', `${ws.path}/invites/${first.id}`).expect(404);
        await guest.call('post', `/invites/${tokenOf(first.link)}/accept`).expect(404);

        const second = await invite();
        await db.update(workspaceInvites).set({ expires_at: new Date(Date.now() - 1000) }).where(eq(workspaceInvites.id, second.id));
        await guest.call('post', `/invites/${tokenOf(second.link)}/accept`).expect(404);
        expect(await pending()).toEqual([]);
    });

    it('emails the link only for owners with a confirmed address', async () => {
        const owner = await signUp();
        const ws = await space(owner, 'Team');
        const email = `guest-${randomUUID()}@test.local`;
        const invite = async () => (await owner.call('post', `${ws.path}/invites`, { email }).expect(201)).body;
        expect((await invite()).emailed).toBe(false);
        expect(outbox.some((m) => m.to === email)).toBe(false);

        await verify(owner);
        const sent = await invite();
        expect(sent.emailed).toBe(true);
        expect((await emailTo(email, /shared/)).text).toContain(sent.link);

        const errors = jest.spyOn(console, 'error').mockImplementation(() => {});
        jest.mocked(mailer.send).mockRejectedValueOnce(new Error('no mail today'));
        expect(await invite()).toMatchObject({ emailed: false, link: expect.any(String) });
        errors.mockRestore();
        await owner.call('post', `${ws.path}/invites`, { email: 'nope' }).expect(400);
    });
});

describe('a shared space', () => {
    it('shares groups, links and notes, and keeps everyone\'s tabs private', async () => {
        const { owner, member, ws } = await shared();
        const ownerTab = await ws.add('https://x.test/owner');
        const memberTab = await addTab(member, ws.groupId, 'https://x.test/member');

        expect((await ws.tabs()).map((t) => t.id)).toEqual([ownerTab]);
        expect((await tabsOf(member, ws.id, ws.groupId)).map((t) => t.id)).toEqual([memberTab]);
        const pulled = (await member.call('get', '/sync/pull').expect(200)).body.changes;
        expect(pulled.workspaces.map((w: { id: string }) => w.id)).toEqual([ws.id]);
        expect(pulled.groups.map((g: { id: string }) => g.id)).toEqual([ws.groupId]);
        expect(pulled.tabs.map((t: { id: string }) => t.id)).toEqual([memberTab]);

        // Neither can touch the other's tab
        await owner.call('patch', `${ws.path}/tabs/${memberTab}`, { title: 'x' }).expect(404);
        await owner.call('delete', `${ws.path}/tabs/${memberTab}`).expect(404);
        for (const type of ['UPDATE_TAB', 'REMOVE_TAB', 'MOVE_TAB']) {
            await owner.mutate(type, memberTab, { title: 'x', groupId: ws.groupId }, 1).expect(409);
            await member.mutate(type, ownerTab, { title: 'x', groupId: ws.groupId }, 1).expect(409);
        }

        await member.call('post', `${ws.path}/links`, { links: [{ title: 'L', url: 'https://x.test/l' }] }).expect(201);
        await member.call('put', `${ws.path}/notes`, { text: 'hello', version: 0 }).expect(200);
        expect((await owner.call('get', `${ws.path}/links`)).body).toEqual([expect.objectContaining({ title: 'L' })]);
        expect((await owner.call('get', `${ws.path}/notes`)).body.text).toBe('hello');
        const group = (await member.call('post', `${ws.path}/groups`, { title: 'New' }).expect(201)).body.id;
        await member.call('patch', `${ws.path}/groups/${group}`, { title: 'Newer' }).expect(200);
        expect((await owner.call('get', `${ws.path}/groups`)).body.map((g: { title: string }) => g.title)).toContain('Newer');
    });

    it('keeps tab history private', async () => {
        const { owner, member, ws } = await shared();
        const id = await ws.add('https://x.test/secret');
        await owner.mutate('REMOVE_TAB', id, {}, 1).expect(200);
        const path = `${ws.path}/groups/${ws.groupId}/sessions`;
        const [session] = (await owner.call('get', path)).body;
        expect((await member.call('get', path).expect(200)).body).toEqual([]);
        await member.call('post', `${path}/${session.id}/restore`).expect(404);
    });

    it('is marked as shared, with who owns it', async () => {
        const { owner, member, ws } = await shared();
        await space(owner, 'Alone');
        expect((await spaces(owner)).map((w: object) => w)).toEqual([
            expect.objectContaining({ title: 'Team', owned: true, shared: true }),
            expect.objectContaining({ title: 'Alone', owned: true, shared: false }),
        ]);
        expect(await spaces(member)).toEqual([expect.objectContaining({ title: 'Team', owned: false, shared: true })]);
        expect((await member.call('get', `${ws.path}/tree`)).body.workspace).toEqual({ id: ws.id, title: 'Team', owned: false, shared: true });
    });

    it('leaves deleting, renaming and inviting to the owner', async () => {
        const { owner, member, ws } = await shared();
        const { id } = (await owner.call('post', `${ws.path}/invites`, { email: 'x@test.local' }).expect(201)).body;
        await member.call('patch', ws.path, { title: 'Mine' }).expect(403);
        await member.call('delete', ws.path).expect(403);
        await member.call('delete', `${ws.path}/groups/${ws.groupId}`).expect(403);
        await member.call('post', `${ws.path}/invites`, { email: 'y@test.local' }).expect(403);
        await member.call('delete', `${ws.path}/invites/${id}`).expect(403);
        await member.call('delete', `${ws.path}/members/${owner.id}`).expect(403);
        expect((await member.call('get', `${ws.path}/members`).expect(200)).body.invites).toEqual([]);
        // The same through the extension
        await member.mutate('UPDATE_WORKSPACE', ws.id, { title: 'Mine' }, 1).expect(409);
        await member.mutate('DELETE_GROUP', ws.groupId, {}, 1).expect(409);
        await member.mutate('DELETE_WORKSPACE', ws.id, {}, 1).expect(409);
        expect((await owner.call('get', `${ws.path}/tree`).expect(200)).body.workspace.title).toBe('Team');
    });

    it('is closed again to someone who is removed or leaves, and their tabs there go', async () => {
        const { owner, member, ws } = await shared();
        const [ownTab, own] = [await ws.add('https://x.test/owner'), await space(member, 'Own')];
        const kept = await own.add('https://x.test/kept');
        await addTab(member, ws.groupId, 'https://x.test/gone');
        const context = { workspaceId: ws.id, groupId: ws.groupId };
        await member.call('put', '/users/me/active-context', context).expect(200, context);

        await owner.call('delete', `${ws.path}/members/${member.id}`).expect(204);
        await owner.call('delete', `${ws.path}/members/${member.id}`).expect(404);
        await member.call('get', `${ws.path}/tree`).expect(404);
        await member.call('get', `${ws.path}/links`).expect(404);
        await member.mutate('ADD_TAB', randomUUID(), { groupId: ws.groupId, url: 'https://x.test/z', title: 'z' }).expect(409);
        const nowhere = { workspaceId: null, groupId: null };
        await member.call('get', '/users/me/active-context').expect(200, nowhere);
        await member.call('put', '/users/me/active-context', context).expect(200, nowhere);
        const { tabs, groups } = (await member.call('get', '/sync/pull')).body.changes;
        expect(tabs.map((t: { id: string }) => t.id)).toEqual([kept]);
        expect(groups.map((g: { id: string }) => g.id)).toEqual([own.groupId]);
        expect((await ws.tabs()).map((t) => t.id)).toEqual([ownTab]);

        await share(owner, ws.id, member);
        expect(await tabsOf(member, ws.id, ws.groupId)).toEqual([]);
        await member.call('delete', `${ws.path}/members/${member.id}`).expect(204);
        await member.call('get', `${ws.path}/tree`).expect(404);
        await owner.call('delete', `${ws.path}/members/${owner.id}`).expect(400);
    });

    it('disappears for everyone when the owner deletes it', async () => {
        const { owner, member, ws } = await shared();
        await addTab(member, ws.groupId, 'https://x.test/m');
        await owner.call('delete', ws.path).expect(204);
        expect(await spaces(member)).toEqual([]);
        expect((await member.call('get', '/sync/pull')).body.changes.tabs).toEqual([]);
    });
});

it('strangers cannot open anything in a space', async () => {
    const [owner, stranger] = [await signUp(), await signUp()];
    const ws = await space(owner);
    const [link] = (await owner.call('post', `${ws.path}/links`, { links: [{ url: 'https://x.test' }] }).expect(201)).body;
    const group = `${ws.path}/groups/${ws.groupId}`;
    for (const [method, path] of [
        ['patch', ws.path], ['delete', ws.path], ['get', `${ws.path}/links`], ['post', `${ws.path}/links`], ['patch', `${ws.path}/links/${link.id}`],
        ['delete', `${ws.path}/links/${link.id}`], ['get', `${ws.path}/notes`], ['put', `${ws.path}/notes`], ['get', `${ws.path}/members`],
        ['post', `${ws.path}/invites`], ['delete', `${ws.path}/members/${owner.id}`], ['patch', group], ['delete', group],
        ['get', `${group}/sessions`], ['post', `${ws.path}/groups`], ['post', `${group}/tabs`],
    ] as const) await stranger.call(method, path, { title: 'x', text: 'x', version: 0, links: [{ url: 'https://x.test' }], email: 'a@test.local' }).expect(404);
    expect((await owner.call('get', `${ws.path}/links`)).body).toHaveLength(1);
    expect((await owner.call('get', `${ws.path}/notes`)).body.version).toBe(0);
});
