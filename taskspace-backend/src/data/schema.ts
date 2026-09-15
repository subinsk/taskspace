import { pgTable, uuid, varchar, integer, timestamp, boolean, text, index } from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
    id: uuid('id').primaryKey().defaultRandom(),
    email: varchar('email', { length: 255 }).unique().notNull(),
    password_hash: varchar('password_hash', { length: 255 }),
    google_id: varchar('google_id', { length: 255 }).unique(),
    name: varchar('name', { length: 255 }),
    avatar_url: varchar('avatar_url', { length: 512 }),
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
    title: text('title').notNull(),
    url: text('url').notNull(),
    favicon: text('favicon'),
    order_index: integer('order_index').default(0),
    version: integer('version').default(1).notNull(),
    updated_at: timestamp('updated_at').defaultNow(),
}, (table) => {
    return {
        groupIdIdx: index('idx_tabs_group_id').on(table.group_id),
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
