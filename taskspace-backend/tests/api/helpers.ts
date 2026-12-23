/** Shared by the API tests. They need a throwaway Postgres: see docs/TEST_PLAN.md. */
import { randomUUID } from 'crypto';
import request from 'supertest';
import { inArray } from 'drizzle-orm';
import app from '../../src/app';
import { db } from '../../src/data/drizzle';
import { users } from '../../src/data/schema';
import { mailer } from '../../src/services/mail';

export const created: string[] = [];
export const PASSWORD = 'Passw0rd!x';

/** Emails "sent" during the tests. */
export const outbox: { to: string; subject: string; text: string }[] = [];

export const api = (method: 'get' | 'post' | 'put' | 'patch' | 'delete', path: string, body?: object, token?: string) => {
    const call = request(app)[method](`/api/v1${path}`).set('X-Client', 'TaskSpace-Extension');
    if (token) call.set('Authorization', `Bearer ${token}`);
    return call.send(body);
};

export async function signUp(email = `api-${randomUUID()}@test.local`) {
    const res = await api('post', '/auth/register', { email, password: PASSWORD }).expect(201);
    created.push(res.body.user.id);
    const token: string = res.body.token;
    const call = (method: Parameters<typeof api>[0], path: string, body?: object) => api(method, path, body, token);
    const mutate = (type: string, entityId: string, payload: object, version = 0, intentId: string = randomUUID()) =>
        call('post', '/sync/mutate', { mutations: [{ type, entityId, version, payload, intentId, timestamp: Date.now() }] });
    return { id: res.body.user.id as string, email, token, call, mutate };
}

export type User = Awaited<ReturnType<typeof signUp>>;
export type Tab = { id: string; title: string; url: string; order_index: number };

/** The tabs a user sees in a group. */
export async function tabsOf(user: User, spaceId: string, groupId: string): Promise<Tab[]> {
    const tree = (await user.call('get', `/workspaces/${spaceId}/tree`).expect(200)).body;
    return tree.groups.find((g: { id: string }) => g.id === groupId).tabs;
}

export async function addTab(user: User, groupId: string, url: string): Promise<string> {
    const id = randomUUID();
    await user.mutate('ADD_TAB', id, { groupId, url, title: url }).expect(200);
    return id;
}

/** A new space with one group. */
export async function space(user: User, title = 'Work') {
    const ws = (await user.call('post', '/workspaces', { title }).expect(201)).body;
    const groupId: string = ws.defaultGroupId;
    return {
        id: ws.id as string,
        groupId,
        path: `/workspaces/${ws.id}`,
        add: (url: string, group = groupId) => addTab(user, group, url),
        tabs: (group = groupId) => tabsOf(user, ws.id, group),
    };
}

/** Invite someone and have them join. */
export async function share(owner: User, spaceId: string, member: User) {
    const { body } = await owner.call('post', `/workspaces/${spaceId}/invites`, { email: member.email }).expect(201);
    await member.call('post', `/invites/${body.link.split('/').pop()}/accept`).expect(200);
}

/** Emails are sent after answering, so wait for one. */
export async function emailTo(to: string, subject: RegExp) {
    for (let i = 0; i < 100; i++) {
        const mail = outbox.filter((m) => m.to === to && subject.test(m.subject)).at(-1);
        if (mail) return mail;
        await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error(`No email to ${to} matching ${subject}`);
}

export const tokenIn = (text: string) => /token=(\S+)/.exec(text)![1];

export function setUp() {
    beforeAll(() => {
        jest.spyOn(console, 'log').mockImplementation(() => {});
        jest.spyOn(mailer, 'send').mockImplementation(async (to, subject, text) => { outbox.push({ to, subject, text }); });
    });
    afterAll(async () => {
        if (created.length > 0) await db.delete(users).where(inArray(users.id, created));
        await (db.$client as { end(): Promise<void> }).end();
    });
}
