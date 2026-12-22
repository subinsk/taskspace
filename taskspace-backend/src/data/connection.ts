import dotenv from 'dotenv';
import type { PoolConfig } from 'pg';

dotenv.config();

/** Database settings shared by the server and the setup scripts. DATABASE_URL wins over the separate DB_* values. */
export const connection: PoolConfig = process.env.DATABASE_URL
    ? { connectionString: process.env.DATABASE_URL }
    : {
        user: process.env.DB_USER || 'postgres',
        host: process.env.DB_HOST || 'localhost',
        database: process.env.DB_NAME || 'taskspace',
        password: process.env.DB_PASSWORD || 'postgres',
        port: parseInt(process.env.DB_PORT || '5432', 10),
        ssl: process.env.DB_SSL === 'true',
    };
