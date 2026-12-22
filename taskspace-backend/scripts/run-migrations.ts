/**
 * Run Drizzle migrations (reads from drizzle.config.ts / .env).
 * Usage: npm run db:run-migrate  or  npx ts-node scripts/run-migrations.ts
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import * as path from 'path';
import { connection } from '../src/data/connection';

const pool = new Pool(connection);

const db = drizzle(pool);

async function main() {
    const migrationsFolder = path.join(__dirname, '../drizzle');
    console.log('Running migrations from:', migrationsFolder);
    await migrate(db, { migrationsFolder });
    console.log('Migrations completed.');
    await pool.end();
}

main().catch((err) => {
    console.error('Migration failed:', err);
    process.exit(1);
});
