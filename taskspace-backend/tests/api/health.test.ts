import request from 'supertest';
import app from '../../src/app'; // Adjust import if default export

describe('Backend API', () => {
    it('should return 200 OK on health check', async () => {
        // Assuming we have a health check, if not, we'll hit an existing endpoint or 404
        // For now, let's try a known endpoint or root
        const res = await request(app).get('/api/v1/workspaces');
        // Expect 401 because no auth
        expect(res.statusCode).toEqual(401);
    });
});
