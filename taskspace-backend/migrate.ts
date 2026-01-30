import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import * as schema from './src/data/schema';
import dotenv from 'dotenv';

dotenv.config();

const pool = new Pool({
    user: process.env.DB_USER || 'postgres',
    host: process.env.DB_HOST || 'localhost',
    database: process.env.DB_NAME || 'taskspace',
    password: process.env.DB_PASSWORD || 'admin',
    port: parseInt(process.env.DB_PORT || '5432'),
});

const db = drizzle(pool, { schema });

async function main() {
    console.log('Testing database connection...');

    try {
        // Test connection
        await pool.query('SELECT NOW()');
        console.log('✓ Database connection successful');

        // Create tables using raw SQL based on schema
        console.log('Creating tables...');

        await pool.query(`
            CREATE TABLE IF NOT EXISTS users (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                email VARCHAR(255) UNIQUE NOT NULL,
                password_hash VARCHAR(255),
                google_id VARCHAR(255) UNIQUE,
                name VARCHAR(255),
                avatar_url VARCHAR(512),
                created_at TIMESTAMP DEFAULT NOW()
            );
        `);
        console.log('✓ Created users table');

        await pool.query(`
            CREATE TABLE IF NOT EXISTS workspaces (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                title VARCHAR(255) NOT NULL,
                order_index INTEGER DEFAULT 0,
                version INTEGER DEFAULT 1 NOT NULL,
                updated_at TIMESTAMP DEFAULT NOW()
            );
            
            CREATE INDEX IF NOT EXISTS idx_workspaces_user_id ON workspaces(user_id);
            CREATE INDEX IF NOT EXISTS idx_workspaces_user_updated ON workspaces(user_id, updated_at);
            CREATE INDEX IF NOT EXISTS idx_workspaces_version ON workspaces(version);
        `);
        console.log('✓ Created workspaces table');

        await pool.query(`
            CREATE TABLE IF NOT EXISTS groups (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
                title VARCHAR(255) NOT NULL,
                order_index INTEGER DEFAULT 0,
                version INTEGER DEFAULT 1 NOT NULL,
                updated_at TIMESTAMP DEFAULT NOW()
            );
            
            CREATE INDEX IF NOT EXISTS idx_groups_workspace_id ON groups(workspace_id);
            CREATE INDEX IF NOT EXISTS idx_groups_updated ON groups(updated_at);
            CREATE INDEX IF NOT EXISTS idx_groups_version ON groups(version);
        `);
        console.log('✓ Created groups table');

        await pool.query(`
            CREATE TABLE IF NOT EXISTS sub_groups (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                group_id UUID NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
                title VARCHAR(255) NOT NULL,
                order_index INTEGER DEFAULT 0,
                status VARCHAR(50) DEFAULT 'active',
                version INTEGER DEFAULT 1 NOT NULL,
                updated_at TIMESTAMP DEFAULT NOW()
            );
            
            CREATE INDEX IF NOT EXISTS idx_sub_groups_group_id ON sub_groups(group_id);
            CREATE INDEX IF NOT EXISTS idx_sub_groups_updated ON sub_groups(updated_at);
        `);
        console.log('✓ Created sub_groups table');

        await pool.query(`
            CREATE TABLE IF NOT EXISTS tabs (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                sub_group_id UUID NOT NULL REFERENCES sub_groups(id) ON DELETE CASCADE,
                title TEXT NOT NULL,
                url TEXT NOT NULL,
                favicon TEXT,
                order_index INTEGER DEFAULT 0,
                version INTEGER DEFAULT 1 NOT NULL,
                updated_at TIMESTAMP DEFAULT NOW()
            );
            
            CREATE INDEX IF NOT EXISTS idx_tabs_sub_group_id ON tabs(sub_group_id);
            CREATE INDEX IF NOT EXISTS idx_tabs_updated ON tabs(updated_at);
        `);
        console.log('✓ Created tabs table');

        await pool.query(`
            CREATE TABLE IF NOT EXISTS processed_intents (
                intent_id UUID PRIMARY KEY,
                user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                processed_at TIMESTAMP DEFAULT NOW()
            );
            
            CREATE INDEX IF NOT EXISTS idx_processed_intents_processed_at ON processed_intents(processed_at);
        `);
        console.log('✓ Created processed_intents table');

        console.log('\n✅ All tables created successfully!');

    } catch (error) {
        console.error('❌ Migration failed:', error);
        process.exit(1);
    } finally {
        await pool.end();
    }
}

main();
