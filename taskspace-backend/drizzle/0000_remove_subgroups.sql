-- Migration: Remove subgroups layer, move tabs directly under groups
-- Run with: npm run db:run-migrate

-- Step 1: Add group_id column (nullable initially)
ALTER TABLE tabs ADD COLUMN IF NOT EXISTS group_id UUID;
--> statement-breakpoint

-- Step 2: Migrate tabs to their parent group (no-op if sub_groups already dropped)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'sub_groups') THEN
    EXECUTE 'UPDATE tabs t SET group_id = s.group_id FROM sub_groups s WHERE t.sub_group_id = s.id AND t.group_id IS NULL';
  END IF;
END $$;
--> statement-breakpoint

-- Step 3: Make group_id NOT NULL and add FK (skip if constraint already exists)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tabs_group_id_fkey') THEN
    ALTER TABLE tabs ALTER COLUMN group_id SET NOT NULL;
    ALTER TABLE tabs ADD CONSTRAINT tabs_group_id_fkey FOREIGN KEY (group_id) REFERENCES groups(id) ON DELETE CASCADE;
  END IF;
END $$;
--> statement-breakpoint

-- Step 4: Drop the old sub_group_id column and its constraint
ALTER TABLE tabs DROP CONSTRAINT IF EXISTS tabs_sub_group_id_fkey;
--> statement-breakpoint

ALTER TABLE tabs DROP COLUMN IF EXISTS sub_group_id;
--> statement-breakpoint

-- Step 5: Create index for performance
CREATE INDEX IF NOT EXISTS idx_tabs_group_id ON tabs(group_id);
--> statement-breakpoint

-- Step 6: Drop sub_groups indexes
DROP INDEX IF EXISTS idx_sub_groups_group_id;
--> statement-breakpoint

DROP INDEX IF EXISTS idx_sub_groups_updated;
--> statement-breakpoint

DROP INDEX IF EXISTS idx_tabs_sub_group_id;
--> statement-breakpoint

-- Step 7: Update user_active_context table - remove sub_group_id
ALTER TABLE user_active_context DROP CONSTRAINT IF EXISTS user_active_context_sub_group_id_fkey;
--> statement-breakpoint

ALTER TABLE user_active_context DROP COLUMN IF EXISTS sub_group_id;
--> statement-breakpoint

-- Step 8: Drop sub_groups table
DROP TABLE IF EXISTS sub_groups CASCADE;
