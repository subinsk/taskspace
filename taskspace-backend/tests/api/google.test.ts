import type { Express } from 'express';
import passport from 'passport';
import request from 'supertest';

let app: Express;

beforeAll(async () => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
    Object.assign(process.env, { GOOGLE_CLIENT_ID: 'some-client', GOOGLE_CLIENT_SECRET: 'some-secret' });
    app = (await import('../../src/app')).default;
});

afterAll(async () => {
    const { db } = await import('../../src/data/drizzle');
    await (db.$client as { end(): Promise<void> }).end();
});

it('gives the state to Google and hands it back to the website', async () => {
    const start = await request(app).get('/api/v1/auth/google?state=made-by-the-website').expect(302);
    const google = new URL(start.headers.location);
    expect(google.host).toBe('accounts.google.com');
    expect(google.searchParams.get('state')).toBe('made-by-the-website');
    expect(google.searchParams.get('redirect_uri')).toMatch(/\/api\/v1\/auth\/google\/callback$/);

    // As if Google had confirmed the person
    jest.spyOn(passport, 'authenticate').mockImplementation(((_name: string, _options: object, done: Function) =>
        () => done(null, { id: 'someone', email: 'g@test.local', name: 'G' })) as never);
    const back = await request(app).get('/api/v1/auth/google/callback?code=x&state=made-by-the-website').expect(302);
    expect(new URL(back.headers.location).searchParams.get('state')).toBe('made-by-the-website');
});
