import { pgTable, uuid, varchar, integer, timestamp, text, index, jsonb, primaryKey } from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
    id: uuid('id').primaryKey().defaultRandom(),
    email: varchar('email', { length: 255 }).unique().notNull(),
    password_hash: varchar('password_hash', { length: 255 }),
    google_id: varchar('google_id', { length: 255 }).unique(),
    name: varchar('name', { length: 255 }),
    avatar_url: varchar('avatar_url', { length: 512 }),
    email_verified_at: timestamp('email_verified_at'),
    /** Sign-ins from before this moment no longer count, e.g. after a password reset */
    sessions_valid_from: timestamp('sessions_valid_from'),
    created_at: timestamp('created_at').defaultNow(),
});

export const workspaces = pgTable('workspaces', {
    id: uuid('id').primaryKey().defaultRandom(),
    user_id: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
    title: varchar('title', { length: 255 }).notNull(),
    order_index: integer('order_index').default(0),
    version: integer('version').default(1).notNull(),
    updated_at: timestamp('updated_at').defaultNow(),
}, (table) => {
    return {
        userIdIdx: index('idx_workspaces_user_id').on(table.user_id),
        userIdUpdatedIdx: index('idx_workspaces_user_updated').on(table.user_id, table.updated_at),
        versionIdx: index('idx_workspaces_version').on(table.version),
    };
});

export const groups = pgTable('groups', {
    id: uuid('id').primaryKey().defaultRandom(),
    workspace_id: uuid('workspace_id').references(() => workspaces.id, { onDelete: 'cascade' }).notNull(),
    title: varchar('title', { length: 255 }).notNull(),
    order_index: integer('order_index').default(0),
    version: integer('version').default(1).notNull(),
    updated_at: timestamp('updated_at').defaultNow(),
}, (table) => {
    return {
        workspaceIdIdx: index('idx_groups_workspace_id').on(table.workspace_id),
        updatedIdx: index('idx_groups_updated').on(table.updated_at),
        versionIdx: index('idx_groups_version').on(table.version),
    };
});

export const tabs = pgTable('tabs', {
    id: uuid('id').primaryKey().defaultRandom(),
    group_id: uuid('group_id').references(() => groups.id, { onDelete: 'cascade' }).notNull(),
    /** Whose tab it is. In a shared space everyone sees only their own tabs */
    user_id: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
    title: text('title').notNull(),
    url: text('url').notNull(),
    favicon: text('favicon'),
    order_index: integer('order_index').default(0),
    version: integer('version').default(1).notNull(),
    updated_at: timestamp('updated_at').defaultNow(),
}, (table) => {
    return {
        groupIdIdx: index('idx_tabs_group_id').on(table.group_id),
        userIdIdx: index('idx_tabs_user_id').on(table.user_id),
        updatedIdx: index('idx_tabs_updated').on(table.updated_at),
    };
});

export const processedIntents = pgTable('processed_intents', {
    intent_id: uuid('intent_id').primaryKey(),
    user_id: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
    processed_at: timestamp('processed_at').defaultNow(),
}, (table) => {
    return {
        processedAtIdx: index('idx_processed_intents_processed_at').on(table.processed_at),
    };
});

/** Last active workspace/group per user (for restore on reload). */
export const userActiveContext = pgTable('user_active_context', {
    user_id: uuid('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
    workspace_id: uuid('workspace_id').references(() => workspaces.id, { onDelete: 'cascade' }),
    group_id: uuid('group_id').references(() => groups.id, { onDelete: 'cascade' }),
    updated_at: timestamp('updated_at').defaultNow(),
});

/** People a space is shared with. The owner is workspaces.user_id and is not listed here. */
export const workspaceMembers = pgTable('workspace_members', {
    workspace_id: uuid('workspace_id').references(() => workspaces.id, { onDelete: 'cascade' }).notNull(),
    user_id: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
    created_at: timestamp('created_at').defaultNow(),
}, (table) => [
    primaryKey({ columns: [table.workspace_id, table.user_id] }),
    index('idx_workspace_members_user_id').on(table.user_id),
]);

/** Invitations not accepted yet. Whoever opens the link first joins, so only a hash of its secret is kept. */
export const workspaceInvites = pgTable('workspace_invites', {
    id: uuid('id').primaryKey().defaultRandom(),
    workspace_id: uuid('workspace_id').references(() => workspaces.id, { onDelete: 'cascade' }).notNull(),
    email: varchar('email', { length: 255 }).notNull(),
    token_hash: varchar('token_hash', { length: 64 }).unique().notNull(),
    expires_at: timestamp('expires_at').notNull(),
}, (table) => [index('idx_workspace_invites_workspace_id').on(table.workspace_id)]);

/** Links kept in a space. Unlike tabs, they stay when closed and are shared with everyone in the space. */
export const savedLinks = pgTable('saved_links', {
    id: uuid('id').primaryKey().defaultRandom(),
    workspace_id: uuid('workspace_id').references(() => workspaces.id, { onDelete: 'cascade' }).notNull(),
    title: text('title').notNull(),
    url: text('url').notNull(),
    favicon: text('favicon'),
    created_at: timestamp('created_at').defaultNow().notNull(),
}, (table) => [index('idx_saved_links_workspace_id').on(table.workspace_id)]);

export const workspaceNotes = pgTable('workspace_notes', {
    workspace_id: uuid('workspace_id').primaryKey().references(() => workspaces.id, { onDelete: 'cascade' }),
    text: text('text').notNull(),
    version: integer('version').notNull(),
});

export interface SessionTab {
    id: string;
    title: string;
    url: string;
    favicon: string | null;
}

/** What a person had open in a group, kept so that closed tabs can be brought back. See data/history.ts. */
export const tabSessions = pgTable('tab_sessions', {
    id: uuid('id').primaryKey().defaultRandom(),
    group_id: uuid('group_id').references(() => groups.id, { onDelete: 'cascade' }).notNull(),
    user_id: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
    tabs: jsonb('tabs').$type<SessionTab[]>().notNull(),
    started_at: timestamp('started_at').notNull(),
}, (table) => [index('idx_tab_sessions_group_user').on(table.group_id, table.user_id, table.started_at)]);
