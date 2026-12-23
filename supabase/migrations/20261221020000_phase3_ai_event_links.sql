-- Life OS phase 3: ensure calendar events can link to tasks on older installations.
-- Safe to repeat; the base schema already includes this column for fresh databases.
BEGIN;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS task_id TEXT;
COMMIT;
