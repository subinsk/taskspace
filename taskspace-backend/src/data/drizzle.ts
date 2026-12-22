import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema';
import { connection } from './connection';

const pool = new Pool(connection);
// Hosted databases close idle connections; without a listener that would crash the server
pool.on('error', (err) => console.error('Idle database connection lost:', err.message));

export const db = drizzle(pool, { schema });

