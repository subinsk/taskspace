import { randomUUID } from 'crypto';
import { setUp, share, signUp, space, type User } from './helpers';

setUp();

const listed = async (user: User) => (await user.call('get', '/workspaces').expect(200)).body as { id: string; title: string }[];
const unsaved = async (user: User) => (await user.call('get', '/users/me/ungrouped-context').expect(200)).body.workspaceId as string;

describe('renaming and deleting', () => {
    it('renames a space and a group, which stay in place in the list', async () => {
        const user = await signUp();
        const [a, b] = [await space(user, 'A'), await space(user, 'B')];
        expect((await user.call('patch', a.path, { title: '  Renamed\n ' }).expect(200)).body).toEqual({ id: a.id, title: 'Renamed' });
        expect((await user.call('patch', `${a.path}/groups/${a.groupId}`, { title: 'G' }).expect(200)).body).toEqual({ id: a.groupId, title: 'G' });
        expect((await listed(user)).map((w) => w.title)).toEqual(['Renamed', 'B']);
        expect((await user.call('get', `${a.path}/groups`)).body).toEqual([{ id: a.groupId, title: 'G' }]);
        await user.call('patch', `${b.path}/groups/${a.groupId}`, { title: 'x' }).expect(404);
    });

    it('refuses empty and overlong names', async () => {
        const user = await signUp();
        const ws = await space(user);
        for (const title of ['', '  ', undefined, 5, 'x'.repeat(256)]) {
            await user.call('patch', ws.path, { title }).expect(400);
            await user.call('patch', `${ws.path}/groups/${ws.groupId}`, { title }).expect(400);
        }
        await user.call('post', '/workspaces', { title: 'x'.repeat(256) }).expect(400);
        await user.call('patch', ws.path, { title: 'x'.repeat(255) }).expect(200);
    });

    it('deletes a space with everything in it', async () => {
        const user = await signUp();
        const [ws, other] = [await space(user), await space(user)];
        await ws.add('https://x.test/1');
        const kept = await other.add('https://x.test/2');
        await user.call('put', '/users/me/active-context', { workspaceId: ws.id, groupId: ws.groupId }).expect(200);
        await user.call('delete', ws.path).expect(204);
        expect((await listed(user)).map((w) => w.id)).toEqual([other.id]);
        expect((await user.call('get', '/sync/pull')).body.changes.tabs.map((t: { id: string }) => t.id)).toEqual([kept]);
        expect((await user.call('get', '/users/me/active-context')).body).toEqual({ workspaceId: null, groupId: null });
        await user.call('delete', ws.path).expect(404);
    });

    it('protects the Unsaved space and its name', async () => {
        const user = await signUp();
        const [id, ws] = [await unsaved(user), await space(user)];
        await user.call('patch', `/workspaces/${id}`, { title: 'x' }).expect(400);
        await user.call('delete', `/workspaces/${id}`).expect(400);
        await user.call('post', `/workspaces/${id}/invites`, { email: 'a@test.local' }).expect(400);
        await user.call('patch', ws.path, { title: ' unsaved ' }).expect(400);
        await user.call('post', '/workspaces', { title: 'Unsaved' }).expect(400);
        // The same through the extension
        await user.mutate('CREATE_WORKSPACE', randomUUID(), { title: 'Unsaved' }).expect(409);
        await user.mutate('UPDATE_WORKSPACE', ws.id, { title: 'Unsaved' }, 1).expect(409);
        await user.mutate('UPDATE_WORKSPACE', id, { title: 'x' }, 1).expect(409);
        await user.mutate('DELETE_WORKSPACE', id, {}, 1).expect(409);
        expect(await unsaved(user)).toBe(id);
    });

    it('answers 404 to ids that do not exist or are not ids', async () => {
        const user = await signUp();
        for (const id of [randomUUID(), 'nonsense']) {
            await user.call('get', `/workspaces/${id}/tree`).expect(404);
            await user.call('patch', `/workspaces/${id}`, { title: 'x' }).expect(404);
        }
    });
});

describe('search', () => {
    const search = async (user: User, q: string) => (await user.call('get', `/search?q=${encodeURIComponent(q)}`).expect(200)).body;

    it('finds spaces, groups, tabs and links by part of a name or address', async () => {
        const user = await signUp();
        const ws = await space(user, 'Budget 2026');
        await user.call('patch', `${ws.path}/groups/${ws.groupId}`, { title: 'Budget drafts' }).expect(200);
        const tab = await ws.add('https://sheets.test/BUDGET-tab');
        await user.call('post', `${ws.path}/links`, { links: [{ title: 'Rules', url: 'https://x.test/budget' }] }).expect(201);
        await ws.add('https://x.test/other');

        const where = { workspace_id: ws.id, workspace_title: 'Budget 2026' };
        expect(await search(user, ' budget ')).toEqual({
            spaces: [{ id: ws.id, title: 'Budget 2026' }],
            groups: [{ id: ws.groupId, title: 'Budget drafts', ...where }],
            tabs: [expect.objectContaining({ id: tab, group_id: ws.groupId, group_title: 'Budget drafts', ...where })],
            links: [expect.objectContaining({ title: 'Rules', url: 'https://x.test/budget', ...where })],
        });
    });

    it('takes % _ and \\ literally, and finds nothing for an empty search', async () => {
        const user = await signUp();
        const ws = await space(user);
        await ws.add('https://x.test/100%25_a');
        await ws.add('https://x.test/100-b');
        expect((await search(user, '100%')).tabs).toHaveLength(1);
        expect((await search(user, '%25_a')).tabs).toHaveLength(1);
        expect((await search(user, '_b')).tabs).toHaveLength(0);
        expect((await search(user, '\\')).tabs).toHaveLength(0);
        const nothing = { spaces: [], groups: [], tabs: [], links: [] };
        for (const q of ['', '  ', '\0']) expect(await search(user, q)).toEqual(nothing);
        expect((await user.call('get', '/search').expect(200)).body).toEqual(nothing);
    });

    it('limits the results', async () => {
        const user = await signUp();
        const ws = await space(user);
        await Promise.all(Array.from({ length: 25 }, (_, i) => ws.add(`https://many.test/${i}`)));
        await user.call('post', `${ws.path}/links`, { links: Array.from({ length: 12 }, (_, i) => ({ url: `https://many.test/${i}` })) }).expect(201);
        const found = await search(user, 'many.test');
        expect([found.tabs.length, found.links.length]).toEqual([20, 10]);
    });

    it('never shows other people\'s things, except what is shared', async () => {
        const [owner, member, stranger] = [await signUp(), await signUp(), await signUp()];
        const ws = await space(owner, 'Findme space');
        await ws.add('https://findme.test/private-tab');
        await owner.call('post', `${ws.path}/links`, { links: [{ url: 'https://findme.test/link' }] }).expect(201);
        await share(owner, ws.id, member);
        expect(await search(stranger, 'findme')).toEqual({ spaces: [], groups: [], tabs: [], links: [] });
        const seen = await search(member, 'findme');
        expect([seen.spaces.length, seen.links.length, seen.tabs.length]).toEqual([1, 1, 0]);
    });
});
