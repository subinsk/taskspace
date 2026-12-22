import request from 'supertest';
import jwt from 'jsonwebtoken';
import app from '../../src/app';
import { config } from '../../src/config';
import { db } from '../../src/data/drizzle';

afterAll(() => (db.$client as { end(): Promise<void> }).end());

describe('Backend API', () => {
    it('GET /health returns status and db (200 or 503)', async () => {
        const res = await request(app).get('/health');
        expect([200, 503]).toContain(res.statusCode);
        expect(res.body).toHaveProperty('status');
        expect(res.body).toHaveProperty('db');
        expect(res.body).toHaveProperty('timestamp');
        expect(['ok', 'degraded']).toContain(res.body.status);
        expect(['ok', 'error']).toContain(res.body.db);
    });

    it('GET /api/v1/workspaces without auth returns 401', async () => {
        const res = await request(app).get('/api/v1/workspaces');
        expect(res.statusCode).toEqual(401);
    });

    it('POST /api/v1/sync/mutate without auth returns 401', async () => {
        const res = await request(app)
            .post('/api/v1/sync/mutate')
            .set('X-Client', 'TaskSpace-Website')
            .send({ mutations: [] });
        expect(res.statusCode).toEqual(401);
    });

    it('POST /api/v1/sync/mutate when signed in but without X-Client returns 403', async () => {
        const token = jwt.sign({ id: '00000000-0000-4000-8000-000000000000' }, config.jwtSecret);
        const res = await request(app)
            .post('/api/v1/sync/mutate')
            .set('Authorization', `Bearer ${token}`)
            .send({ mutations: [] });
        expect(res.statusCode).toEqual(403);
    });

    it('slows down password guessing', async () => {
        const guess = () => request(app).post('/api/v1/auth/login').send({});
        for (let i = 0; i < config.authRateLimitMax; i++) await guess().expect(400);
        const res = await guess();
        expect(res.statusCode).toEqual(429);
        expect(res.body).toHaveProperty('error');
    });

    it('GET /api/v1/auth/exchange without code returns 400', async () => {
        const res = await request(app).get('/api/v1/auth/exchange');
        expect(res.statusCode).toEqual(400);
        expect(res.body).toHaveProperty('error');
    });
});
