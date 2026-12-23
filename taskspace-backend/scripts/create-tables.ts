import { Pool } from 'pg';
import { connection } from '../src/data/connection';

const pool = new Pool(connection);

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
            CREATE TABLE IF NOT EXISTS tabs (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                group_id UUID NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
                title TEXT NOT NULL,
                url TEXT NOT NULL,
                favicon TEXT,
                order_index INTEGER DEFAULT 0,
                version INTEGER DEFAULT 1 NOT NULL,
                updated_at TIMESTAMP DEFAULT NOW()
            );
            
            CREATE INDEX IF NOT EXISTS idx_tabs_group_id ON tabs(group_id);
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

        await pool.query(`
            CREATE TABLE IF NOT EXISTS user_active_context (
                user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
                workspace_id UUID REFERENCES workspaces(id) ON DELETE SET NULL,
                group_id UUID REFERENCES groups(id) ON DELETE SET NULL,
                updated_at TIMESTAMP DEFAULT NOW()
            );
        `);
        console.log('✓ Created user_active_context table');

        // Columns added after the first release. Safe on both new and existing databases
        await pool.query(`
            ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMP;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS sessions_valid_from TIMESTAMP;

            ALTER TABLE tabs ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES users(id) ON DELETE CASCADE;
            UPDATE tabs SET user_id = workspaces.user_id
                FROM groups JOIN workspaces ON workspaces.id = groups.workspace_id
                WHERE groups.id = tabs.group_id AND tabs.user_id IS NULL;
            ALTER TABLE tabs ALTER COLUMN user_id SET NOT NULL;
            CREATE INDEX IF NOT EXISTS idx_tabs_user_id ON tabs(user_id);
        `);
        console.log('✓ Updated users and tabs tables');

        await pool.query(`
            CREATE TABLE IF NOT EXISTS workspace_members (
                workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
                user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                created_at TIMESTAMP DEFAULT NOW(),
                PRIMARY KEY (workspace_id, user_id)
            );
            CREATE INDEX IF NOT EXISTS idx_workspace_members_user_id ON workspace_members(user_id);

            CREATE TABLE IF NOT EXISTS workspace_invites (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
                email VARCHAR(255) NOT NULL,
                token_hash VARCHAR(64) UNIQUE NOT NULL,
                expires_at TIMESTAMP NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_workspace_invites_workspace_id ON workspace_invites(workspace_id);
        `);
        console.log('✓ Created sharing tables');

        await pool.query(`
            CREATE TABLE IF NOT EXISTS saved_links (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
                title TEXT NOT NULL,
                url TEXT NOT NULL,
                favicon TEXT,
                created_at TIMESTAMP DEFAULT NOW() NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_saved_links_workspace_id ON saved_links(workspace_id);

            CREATE TABLE IF NOT EXISTS workspace_notes (
                workspace_id UUID PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
                text TEXT NOT NULL,
                version INTEGER NOT NULL
            );
        `);
        console.log('✓ Created saved links and notes tables');

        await pool.query(`
            CREATE TABLE IF NOT EXISTS tab_sessions (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                group_id UUID NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
                user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                tabs JSONB NOT NULL,
                started_at TIMESTAMP NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_tab_sessions_group_user ON tab_sessions(group_id, user_id, started_at);
        `);
        console.log('✓ Created tab history table');

        console.log('\n✅ All tables created successfully!');

    } catch (error) {
        console.error('❌ Migration failed:', error);
        process.exit(1);
    } finally {
        await pool.end();
    }
}

main();
