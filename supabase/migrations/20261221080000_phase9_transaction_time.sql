-- Life OS phase 9: optional Vietnam wall-clock time for manual transactions.
-- Keep the existing calendar date and creation timestamp unchanged. Legacy and linked rows remain date-only.
BEGIN;

ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS transaction_time TIME(0) WITHOUT TIME ZONE;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.transactions'::regclass AND conname = 'transactions_time_check') THEN
    ALTER TABLE public.transactions ADD CONSTRAINT transactions_time_check CHECK (transaction_time IS NULL OR transaction_time <= TIME '23:59:59');
  END IF;
END $$;

COMMENT ON COLUMN public.transactions.transaction_time IS 'Optional Vietnam wall-clock time for the calendar date; NULL preserves legacy/date-only transactions.';

COMMIT;
