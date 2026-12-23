import { config } from '../../src/config';
import { db } from '../../src/data/drizzle';
import { mailer } from '../../src/services/mail';
import { api } from './helpers';

afterAll(() => (db.$client as { end(): Promise<void> }).end());

// Changed before app.ts is loaded, through helpers
jest.mock('../../src/config', () => {
    const { config } = jest.requireActual('../../src/config');
    return { config: { ...config, emailRateLimitMax: 3 } };
});

it('nobody can flood an inbox through us', async () => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
    const send = jest.spyOn(mailer, 'send').mockResolvedValue();
    const forgot = () => api('post', '/auth/forgot-password', { email: 'nobody@test.local' });
    for (let i = 0; i < config.emailRateLimitMax; i++) await forgot().expect(200);
    expect((await forgot().expect(429)).body).toHaveProperty('error');
    expect(send).not.toHaveBeenCalled();
});
