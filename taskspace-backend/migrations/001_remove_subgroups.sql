-- Migration: Remove subgroups layer, move tabs directly under groups
-- Workspaces > Groups > Tabs (no more SubGroups)

-- Step 1: Add group_id column to tabs table (nullable initially)
ALTER TABLE tabs ADD COLUMN group_id UUID;

-- Step 2: Migrate tabs to their parent group
-- For each tab, find its group through sub_group_id -> group_id
UPDATE tabs 
SET group_id = sub_groups.group_id
FROM sub_groups
WHERE tabs.sub_group_id = sub_groups.id;

-- Step 3: Make group_id NOT NULL and add foreign key constraint
ALTER TABLE tabs ALTER COLUMN group_id SET NOT NULL;
ALTER TABLE tabs ADD CONSTRAINT tabs_group_id_fkey FOREIGN KEY (group_id) REFERENCES groups(id) ON DELETE CASCADE;

-- Step 4: Drop the old sub_group_id column and its constraint
ALTER TABLE tabs DROP CONSTRAINT tabs_sub_group_id_fkey;
ALTER TABLE tabs DROP COLUMN sub_group_id;

-- Step 5: Create index for performance
CREATE INDEX idx_tabs_group_id ON tabs(group_id);

-- Step 6: Drop sub_groups indexes
DROP INDEX IF EXISTS idx_sub_groups_group_id;
DROP INDEX IF EXISTS idx_sub_groups_updated;
DROP INDEX IF EXISTS idx_tabs_sub_group_id;

-- Step 7: Update user_active_context table - remove sub_group_id
ALTER TABLE user_active_context DROP CONSTRAINT IF EXISTS user_active_context_sub_group_id_fkey;
ALTER TABLE user_active_context DROP COLUMN IF EXISTS sub_group_id;

-- Step 8: Drop sub_groups table
DROP TABLE IF EXISTS sub_groups CASCADE;

-- Success message
-- Migration complete: Tabs now reference groups directly
