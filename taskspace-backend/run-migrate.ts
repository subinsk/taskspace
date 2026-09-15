/**
 * Run Drizzle migrations (reads from drizzle.config.ts / .env).
 * Usage: npm run db:run-migrate  or  npx ts-node run-migrate.ts
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import * as path from 'path';
import dotenv from 'dotenv';

dotenv.config();

const pool = new Pool({
    user: process.env.DB_USER || 'postgres',
    host: process.env.DB_HOST || 'localhost',
    database: process.env.DB_NAME || 'taskspace',
    password: process.env.DB_PASSWORD || 'postgres',
    port: parseInt(process.env.DB_PORT || '5432'),
    ssl: false,
});

const db = drizzle(pool);

async function main() {
    const migrationsFolder = path.join(__dirname, 'drizzle');
    console.log('Running migrations from:', migrationsFolder);
    await migrate(db, { migrationsFolder });
    console.log('Migrations completed.');
    await pool.end();
}

main().catch((err) => {
    console.error('Migration failed:', err);
    process.exit(1);
});
