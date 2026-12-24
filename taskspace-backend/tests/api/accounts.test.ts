import { randomUUID } from 'crypto';
import jwt from 'jsonwebtoken';
import { eq } from 'drizzle-orm';
import { config } from '../../src/config';
import { googleAccount } from '../../src/config/passport';
import { db } from '../../src/data/drizzle';
import { users } from '../../src/data/schema';
import { mailer } from '../../src/services/mail';
import { api, created, emailTo, outbox, PASSWORD, setUp, signUp, tokenIn } from './helpers';

setUp();

const login = (email: string, password: string) => api('post', '/auth/login', { email, password });
const google = (email: string, verified = true) => ({ id: randomUUID(), displayName: 'G', emails: [{ value: email, verified }] });

describe('signing up and in', () => {
    it('signs in with the right password only, and refuses a taken email', async () => {
        const { email } = await signUp();
        await login(email, PASSWORD).expect(200);
        await login(email, 'nope').expect(401);
        await api('post', '/auth/register', { email, password: PASSWORD }).expect(400);
    });

    it('can leave new accounts to Google, while existing passwords keep working', async () => {
        const { email } = await signUp();
        const off = jest.replaceProperty(config, 'passwordSignUp', false);
        await api('post', '/auth/register', { email: `x-${randomUUID()}@test.local`, password: PASSWORD }).expect(403);
        await login(email, PASSWORD).expect(200);
        off.restore();
    });

    it('treats an email the same in any case', async () => {
        const { email } = await signUp(`Mixed-${randomUUID()}@Test.local`);
        await login(email.toLowerCase(), PASSWORD).expect(200);
        await api('post', '/auth/register', { email: email.toUpperCase(), password: PASSWORD }).expect(400);
    });

    it('refuses a bad email, a short password and values that are not text', async () => {
        const email = `x-${randomUUID()}@test.local`;
        for (const body of [
            { email: 'nope', password: PASSWORD }, { email: 'a@b.c, d@e.f', password: PASSWORD },
            { email, password: '1234567' }, { email, password: { length: 9 } }, { email: { a: 1 }, password: PASSWORD }, {},
        ]) await api('post', '/auth/register', body).expect(400);
        await api('post', '/auth/login', { email: { a: 1 }, password: PASSWORD }).expect(400);
    });

    it('survives the same sign-up twice at once', async () => {
        const body = { email: `twice-${randomUUID()}@test.local`, password: PASSWORD };
        const results = await Promise.all([api('post', '/auth/register', body), api('post', '/auth/register', body)]);
        created.push(...results.flatMap((r) => r.body.user?.id ?? []));
        expect(results.map((r) => r.status).sort()).toEqual([201, 400]);
    });

    it('keeps working when the email cannot be sent', async () => {
        const errors = jest.spyOn(console, 'error').mockImplementation(() => {});
        jest.mocked(mailer.send).mockRejectedValueOnce(new Error('no mail today'));
        await signUp();
        errors.mockRestore();
    });
});

describe('confirming an email', () => {
    it('is done by the emailed link', async () => {
        const user = await signUp();
        expect((await user.call('get', '/users/me').expect(200)).body)
            .toMatchObject({ id: user.id, email: user.email, emailVerified: false, canSendEmail: true });
        const mail = await emailTo(user.email, /Confirm/);
        expect(mail.text).toContain(`${config.websiteUrl}/verify-email?token=`);
        await api('post', '/auth/verify-email', { token: tokenIn(mail.text) }).expect(200);
        expect((await user.call('get', '/users/me')).body.emailVerified).toBe(true);
        await api('post', '/auth/verify-email', { token: tokenIn(mail.text) }).expect(200); // opened again
    });

    it('can be sent again, but not once confirmed', async () => {
        const user = await signUp();
        const first = await emailTo(user.email, /Confirm/);
        const count = () => outbox.filter((m) => m.to === user.email).length;
        await user.call('post', '/users/me/verify-email').expect(200);
        expect(count()).toBe(2);
        await api('post', '/auth/verify-email', { token: tokenIn(first.text) }).expect(200);
        await user.call('post', '/users/me/verify-email').expect(200);
        expect(count()).toBe(2);
    });

    it('refuses other tokens, including a sign-in', async () => {
        const user = await signUp();
        const forged = jwt.sign({ id: user.id }, 'guess');
        const odd = jwt.sign({ id: 'x' }, 'guess');
        for (const token of [user.token, forged, odd, 'x', '', undefined, 5]) await api('post', '/auth/verify-email', { token }).expect(400);
        const { text } = await emailTo(user.email, /Confirm/);
        await api('get', '/users/me', undefined, tokenIn(text)).expect(401); // nor the other way round
    });
});

describe('a forgotten password', () => {
    const forgot = (email: string) => api('post', '/auth/forgot-password', { email });
    const reset = (token: string | undefined, password: string) => api('post', '/auth/reset-password', { token, password });

    it('is replaced through the emailed link, once, and signs out everywhere else', async () => {
        const user = await signUp();
        await new Promise((r) => setTimeout(r, 1100)); // sign-ins are dated to the second
        await forgot(user.email).expect(200);
        const token = tokenIn((await emailTo(user.email, /Reset/)).text);

        await reset(token, 'short').expect(400);
        const { body } = await reset(token, 'An0ther!pass').expect(200);
        await api('get', '/users/me', undefined, user.token).expect(401);
        expect((await api('get', '/users/me', undefined, body.token).expect(200)).body.emailVerified).toBe(true);
        await login(user.email, PASSWORD).expect(401);
        await login(user.email, 'An0ther!pass').expect(200);
        await reset(token, 'Third!passw0rd').expect(400);
    });

    it('does not reveal whether an account exists', async () => {
        const nobody = `nobody-${randomUUID()}@test.local`;
        const [a, b] = [await forgot((await signUp()).email).expect(200), await forgot(nobody).expect(200)];
        expect(a.body).toEqual(b.body);
        expect(outbox.some((m) => m.to === nobody)).toBe(false);
    });

    it('refuses expired links and links for something else', async () => {
        const user = await signUp();
        const [row] = await db.select().from(users).where(eq(users.id, user.id));
        const key = `${config.jwtSecret}:reset:${row.password_hash}`;
        await reset(jwt.sign({ id: user.id }, key, { expiresIn: -1 }), PASSWORD).expect(400);
        await reset(tokenIn((await emailTo(user.email, /Confirm/)).text), PASSWORD).expect(400);
        await reset(undefined, PASSWORD).expect(400);
        await login(user.email, PASSWORD).expect(200);
    });

    it('says so when the server cannot send email', async () => {
        const user = await signUp();
        mailer.available = false;
        try {
            await forgot(user.email).expect(503);
            await user.call('post', '/users/me/verify-email').expect(503);
            expect((await user.call('get', '/users/me')).body.canSendEmail).toBe(false);
        } finally {
            mailer.available = true;
        }
    });
});

describe('sessions', () => {
    it('end when the account is gone', async () => {
        const user = await signUp();
        await db.delete(users).where(eq(users.id, user.id));
        await user.call('get', '/workspaces').expect(401);
    });

    it('are not ended by a database problem', async () => {
        const user = await signUp();
        const errors = jest.spyOn(console, 'error').mockImplementation(() => {});
        const broken = jest.spyOn(db, 'select').mockImplementation(() => { throw new Error('connection lost'); });
        const res = await user.call('get', '/workspaces');
        broken.mockRestore();
        errors.mockRestore();
        expect(res.status).toBe(500);
        await user.call('get', '/workspaces').expect(200);
    });
});

describe('Google sign-in', () => {
    it('gives a returning user the same, confirmed account', async () => {
        const profile = google(`g-${randomUUID()}@test.local`);
        const [first, second] = [await googleAccount(profile), await googleAccount(profile)];
        if (!('user' in first)) throw new Error('refused');
        created.push(first.user.id);
        expect(second).toEqual(first);
        expect(first.user.email_verified_at).not.toBeNull();
    });

    it('joins a password account only when both have proved the address', async () => {
        const user = await signUp();
        expect(await googleAccount(google(user.email))).toEqual({ refused: expect.any(String) });
        await api('post', '/auth/verify-email', { token: tokenIn((await emailTo(user.email, /Confirm/)).text) }).expect(200);
        expect(await googleAccount(google(user.email, false))).toEqual({ refused: expect.any(String) });
        expect(await googleAccount(google(user.email))).toMatchObject({ user: { id: user.id } });
        await login(user.email, PASSWORD).expect(200);
    });
});
