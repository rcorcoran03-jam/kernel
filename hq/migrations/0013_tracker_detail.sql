-- The full project record, so HQ can show a project without anyone signing in
-- to Claude to read the tracker.
--
-- One JSON column rather than tables for steps and activity: HQ only mirrors
-- the tracker and never queries inside a project, and every push replaces the
-- whole list anyway. hq/lib/projects.js cleans and caps what goes in it.

ALTER TABLE tracker_projects ADD COLUMN detail TEXT;
