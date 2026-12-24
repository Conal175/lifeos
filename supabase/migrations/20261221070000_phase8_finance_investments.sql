-- Life OS phase 8: interest-bearing investments and precise market prices. Safe to repeat.
BEGIN;

ALTER TABLE public.investments
  ALTER COLUMN quantity TYPE NUMERIC(20,8),
  ALTER COLUMN buy_price TYPE NUMERIC(20,8),
  ALTER COLUMN current_price TYPE NUMERIC(20,8),
  ADD COLUMN IF NOT EXISTS principal NUMERIC(18,2),
  ADD COLUMN IF NOT EXISTS annual_rate NUMERIC(6,3),
  ADD COLUMN IF NOT EXISTS start_date DATE,
  ADD COLUMN IF NOT EXISTS maturity_date DATE,
  ADD COLUMN IF NOT EXISTS term_months INTEGER,
  ADD COLUMN IF NOT EXISTS interest_received NUMERIC(18,2) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS institution TEXT;

-- Existing market rows remain untouched; older manually imported interest rows can use their stored buy price.
UPDATE public.investments SET principal = coalesce(principal,buy_price), quantity = 1, buy_price = coalesce(principal,buy_price), current_price = coalesce(principal,buy_price), interest_received = coalesce(interest_received,0)
WHERE type IN ('deposit','bank_interest') AND (principal IS NULL OR quantity IS DISTINCT FROM 1 OR buy_price IS DISTINCT FROM coalesce(principal,buy_price) OR current_price IS DISTINCT FROM coalesce(principal,buy_price) OR interest_received IS NULL);

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.investments'::regclass AND conname='investments_principal_check') THEN
    ALTER TABLE public.investments ADD CONSTRAINT investments_principal_check CHECK (principal IS NULL OR principal >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.investments'::regclass AND conname='investments_annual_rate_check') THEN
    ALTER TABLE public.investments ADD CONSTRAINT investments_annual_rate_check CHECK (annual_rate IS NULL OR (annual_rate >= 0 AND annual_rate <= 100));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.investments'::regclass AND conname='investments_interest_received_check') THEN
    ALTER TABLE public.investments ADD CONSTRAINT investments_interest_received_check CHECK (interest_received IS NULL OR interest_received >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.investments'::regclass AND conname='investments_term_months_check') THEN
    ALTER TABLE public.investments ADD CONSTRAINT investments_term_months_check CHECK (term_months IS NULL OR (term_months BETWEEN 1 AND 120));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.investments'::regclass AND conname='investments_institution_check') THEN
    ALTER TABLE public.investments ADD CONSTRAINT investments_institution_check CHECK (institution IS NULL OR char_length(institution) <= 160);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.investments'::regclass AND conname='investments_interest_dates_check') THEN
    ALTER TABLE public.investments ADD CONSTRAINT investments_interest_dates_check CHECK (
      type NOT IN ('deposit','bank_interest') OR (
        (maturity_date IS NULL OR (start_date IS NOT NULL AND maturity_date > start_date)) AND
        (term_months IS NULL OR start_date IS NOT NULL) AND
        (type <> 'bank_interest' OR (annual_rate IS NULL OR annual_rate = 0 OR start_date IS NOT NULL))
      )
    ) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.investments'::regclass AND conname='investments_deposit_required_check') THEN
    ALTER TABLE public.investments ADD CONSTRAINT investments_deposit_required_check CHECK (
      type <> 'deposit' OR (principal IS NOT NULL AND principal > 0 AND annual_rate IS NOT NULL AND start_date IS NOT NULL AND maturity_date IS NOT NULL)
    ) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.investments'::regclass AND conname='investments_canonical_interest_check') THEN
    ALTER TABLE public.investments ADD CONSTRAINT investments_canonical_interest_check CHECK (
      type NOT IN ('deposit','bank_interest') OR (quantity = 1 AND principal IS NOT NULL AND buy_price = principal AND current_price = principal)
    ) NOT VALID;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.lifeos_investment_interest_defaults()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public, pg_temp AS $$ BEGIN
  IF NEW.type IN ('deposit','bank_interest') THEN
    IF NEW.principal IS NULL THEN NEW.principal := coalesce(NEW.buy_price, 0); END IF;
    IF NEW.quantity IS NULL THEN NEW.quantity := 1; END IF;
    IF NEW.buy_price IS NULL THEN NEW.buy_price := NEW.principal; END IF;
    IF NEW.current_price IS NULL THEN NEW.current_price := NEW.principal; END IF;
    IF NEW.interest_received IS NULL THEN NEW.interest_received := 0; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER lifeos_investment_interest_defaults BEFORE INSERT OR UPDATE ON public.investments FOR EACH ROW EXECUTE FUNCTION public.lifeos_investment_interest_defaults();

COMMIT;
