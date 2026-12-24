-- Life OS phase 7: restore event end dates for Google Calendar on existing databases.
-- Safe to repeat; does not modify any Google events or existing event dates.
BEGIN;

ALTER TABLE public.events ADD COLUMN IF NOT EXISTS end_date DATE;
UPDATE public.events SET end_date = date WHERE end_date IS NULL;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.events'::regclass AND conname = 'events_end_date_check') THEN
    ALTER TABLE public.events ADD CONSTRAINT events_end_date_check CHECK (end_date IS NULL OR end_date >= date);
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
COMMIT;
