-- Migration: Remove "Ungrouped" from DB — Unsaved workspace is titled "Unsaved"; delete any group named "Ungrouped"
-- Run with: npm run db:run-migrate

UPDATE workspaces SET title = 'Unsaved' WHERE title = 'Ungrouped';
--> statement-breakpoint
DELETE FROM groups WHERE title = 'Ungrouped';
