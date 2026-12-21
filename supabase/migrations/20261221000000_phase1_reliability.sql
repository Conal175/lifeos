-- Life OS phase 1: safe to run more than once on an existing database.
BEGIN;
-- Allow this migration to link recognizable legacy records even when rerun after triggers exist.
SELECT set_config('lifeos.finance_operation', '1', true);

ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS assignee TEXT;
-- Preserve existing date-only values while allowing completion timestamps in UTC.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'tasks' AND column_name = 'completed_at' AND data_type = 'date') THEN
    ALTER TABLE public.tasks ALTER COLUMN completed_at TYPE TIMESTAMPTZ USING (completed_at::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh');
  END IF;
END $$;
DO $$ DECLARE c record; BEGIN
  FOR c IN SELECT conname FROM pg_constraint WHERE conrelid = 'public.tasks'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%status%' AND pg_get_constraintdef(oid) LIKE '%todo%' AND pg_get_constraintdef(oid) LIKE '%done%' LOOP
    EXECUTE format('ALTER TABLE public.tasks DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;
ALTER TABLE public.tasks ADD CONSTRAINT tasks_status_check CHECK (status IN ('todo', 'in_progress', 'review', 'done'));

ALTER TABLE public.events ADD COLUMN IF NOT EXISTS end_date DATE;
UPDATE public.events SET end_date = date WHERE end_date IS NULL;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.events'::regclass AND conname = 'events_end_date_check') THEN
    ALTER TABLE public.events ADD CONSTRAINT events_end_date_check CHECK (end_date IS NULL OR end_date >= date);
  END IF;
END $$;

DO $$ DECLARE c record; BEGIN
  FOR c IN SELECT conname FROM pg_constraint WHERE conrelid = 'public.transactions'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%type%' AND pg_get_constraintdef(oid) LIKE '%income%' AND pg_get_constraintdef(oid) LIKE '%expense%' LOOP
    EXECUTE format('ALTER TABLE public.transactions DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;
ALTER TABLE public.transactions ADD CONSTRAINT transactions_type_check CHECK (type IN ('income', 'expense', 'transfer'));
ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS transfer_direction TEXT;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.transactions'::regclass AND conname = 'transactions_transfer_direction_check') THEN
    ALTER TABLE public.transactions ADD CONSTRAINT transactions_transfer_direction_check CHECK (transfer_direction IS NULL OR transfer_direction IN ('deposit', 'withdraw', 'debt_payment', 'debt_collection'));
  END IF;
END $$;

ALTER TABLE public.debts ADD COLUMN IF NOT EXISTS paid_amount DECIMAL(15,2) DEFAULT 0;
UPDATE public.debts SET paid_amount = amount WHERE completed = true AND (paid_amount IS NULL OR paid_amount = 0);
UPDATE public.debts SET paid_amount = 0 WHERE paid_amount IS NULL;

CREATE TABLE IF NOT EXISTS public.savings_movements (
  id TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  goal_id TEXT NOT NULL REFERENCES public.savings_goals(id) ON DELETE CASCADE,
  direction TEXT NOT NULL CHECK (direction IN ('deposit', 'withdraw')),
  amount DECIMAL(15,2) NOT NULL CHECK (amount > 0),
  date DATE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_savings_movements_user_goal ON public.savings_movements(user_id, goal_id, date DESC);
ALTER TABLE public.savings_movements ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'savings_movements' AND policyname = 'Users can view own savings movements') THEN
    CREATE POLICY "Users can view own savings movements" ON public.savings_movements FOR SELECT USING (auth.uid() = user_id);
  END IF;
END $$;
GRANT SELECT ON public.savings_movements TO authenticated;

CREATE TABLE IF NOT EXISTS public.debt_payments (
  id TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  debt_id TEXT NOT NULL REFERENCES public.debts(id) ON DELETE CASCADE,
  amount DECIMAL(15,2) NOT NULL CHECK (amount > 0),
  date DATE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_debt_payments_user_debt ON public.debt_payments(user_id, debt_id, date DESC);
ALTER TABLE public.debt_payments ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'debt_payments' AND policyname = 'Users can view own debt payments') THEN
    CREATE POLICY "Users can view own debt payments" ON public.debt_payments FOR SELECT USING (auth.uid() = user_id);
  END IF;
END $$;
GRANT SELECT ON public.debt_payments TO authenticated;

ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS savings_movement_id TEXT REFERENCES public.savings_movements(id) ON DELETE CASCADE;
ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS debt_payment_id TEXT REFERENCES public.debt_payments(id) ON DELETE CASCADE;
CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_savings_movement ON public.transactions(savings_movement_id) WHERE savings_movement_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_debt_payment ON public.transactions(debt_payment_id) WHERE debt_payment_id IS NOT NULL;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.transactions'::regclass AND conname = 'transactions_linked_transfer_check') THEN
    ALTER TABLE public.transactions ADD CONSTRAINT transactions_linked_transfer_check CHECK (
      (savings_movement_id IS NULL OR debt_payment_id IS NULL) AND
      ((savings_movement_id IS NULL AND debt_payment_id IS NULL) OR type = 'transfer')
    );
  END IF;
END $$;

-- Recognizable legacy savings transactions are reclassified, and linked when the goal name is unique.
DO $$ DECLARE tx record; goal_ids text[]; goal_name text; movement_id text; direction text; BEGIN
  FOR tx IN SELECT * FROM public.transactions WHERE 'savings' = ANY(tags) AND category = 'Tiết kiệm' AND (description LIKE 'Nạp tiền vào quỹ:%' OR description LIKE 'Rút tiền từ quỹ:%') AND savings_movement_id IS NULL LOOP
    direction := CASE WHEN tx.description LIKE 'Nạp tiền vào quỹ:%' THEN 'deposit' ELSE 'withdraw' END;
    goal_name := trim(substring(tx.description from ':(.*)$'));
    SELECT array_agg(id) INTO goal_ids FROM public.savings_goals WHERE user_id = tx.user_id AND name = goal_name;
    movement_id := 'legacy-savings-' || tx.id;
    IF coalesce(cardinality(goal_ids), 0) = 1 AND tx.amount > 0 THEN
      INSERT INTO public.savings_movements(id, user_id, goal_id, direction, amount, date, created_at)
      VALUES (movement_id, tx.user_id, goal_ids[1], direction, tx.amount, tx.date, coalesce(tx.created_at, NOW()))
      ON CONFLICT (id) DO NOTHING;
      UPDATE public.transactions SET type = 'transfer', transfer_direction = direction, savings_movement_id = movement_id WHERE id = tx.id;
    ELSE
      UPDATE public.transactions SET type = 'transfer', transfer_direction = direction WHERE id = tx.id;
    END IF;
  END LOOP;
END $$;

-- Find only an unambiguous auto-generated legacy debt transaction; never guess if several match.
CREATE OR REPLACE FUNCTION public.lifeos_legacy_debt_transaction(p_debt_id TEXT, p_strict BOOLEAN DEFAULT false)
RETURNS TEXT LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE d public.debts%ROWTYPE; ids text[]; BEGIN
  SELECT * INTO d FROM public.debts WHERE id = p_debt_id;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT array_agg(id) INTO ids FROM public.transactions
    WHERE user_id = d.user_id AND debt_payment_id IS NULL AND 'debt' = ANY(tags) AND category = 'Khác'
      AND amount = d.amount AND description = coalesce(nullif(d.description, ''), 'Thanh toán nợ: ' || d.person)
      AND (type = CASE WHEN d.type = 'owe' THEN 'expense' ELSE 'income' END OR type = 'transfer');
  IF coalesce(cardinality(ids), 0) > 1 THEN
    IF p_strict THEN RAISE EXCEPTION 'Có nhiều giao dịch nợ cũ phù hợp. Vui lòng kiểm tra giao dịch trước khi hoàn tác.'; END IF;
    RETURN NULL;
  END IF;
  RETURN ids[1];
END $$;
REVOKE ALL ON FUNCTION public.lifeos_legacy_debt_transaction(TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated;

-- Backfill completed debts; classify recognizable old transactions for undone debts without changing their status.
DO $$ DECLARE d record; tx_id text; payment_id text; direction text; BEGIN
  FOR d IN SELECT * FROM public.debts LOOP
    tx_id := public.lifeos_legacy_debt_transaction(d.id, false);
    IF tx_id IS NOT NULL THEN
      direction := CASE WHEN d.type = 'owe' THEN 'debt_payment' ELSE 'debt_collection' END;
      IF d.completed AND d.amount > 0 THEN
        payment_id := 'legacy-debt-' || d.id;
        INSERT INTO public.debt_payments(id, user_id, debt_id, amount, date, created_at)
        SELECT payment_id, d.user_id, d.id, d.amount, t.date, coalesce(t.created_at, NOW()) FROM public.transactions t WHERE t.id = tx_id
        ON CONFLICT (id) DO NOTHING;
        UPDATE public.transactions SET type = 'transfer', transfer_direction = direction, debt_payment_id = payment_id WHERE id = tx_id;
      ELSE
        UPDATE public.transactions SET type = 'transfer', transfer_direction = direction WHERE id = tx_id;
      END IF;
    END IF;
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.lifeos_protect_financial_links()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$ BEGIN
  IF current_setting('lifeos.finance_operation', true) IS DISTINCT FROM '1' THEN
    IF TG_OP = 'INSERT' THEN
      IF NEW.savings_movement_id IS NOT NULL OR NEW.debt_payment_id IS NOT NULL THEN RAISE EXCEPTION 'Giao dịch liên kết phải được tạo từ quỹ/nợ tương ứng.'; END IF;
    ELSIF TG_OP = 'UPDATE' THEN
      IF OLD.savings_movement_id IS NOT NULL OR OLD.debt_payment_id IS NOT NULL OR NEW.savings_movement_id IS NOT NULL OR NEW.debt_payment_id IS NOT NULL THEN RAISE EXCEPTION 'Giao dịch liên kết phải được chỉnh sửa hoặc hoàn tác từ quỹ/nợ tương ứng.'; END IF;
    ELSIF OLD.savings_movement_id IS NOT NULL OR OLD.debt_payment_id IS NOT NULL THEN
      RAISE EXCEPTION 'Giao dịch liên kết phải được chỉnh sửa hoặc hoàn tác từ quỹ/nợ tương ứng.';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS lifeos_protect_financial_links ON public.transactions;
CREATE TRIGGER lifeos_protect_financial_links BEFORE INSERT OR UPDATE OR DELETE ON public.transactions FOR EACH ROW EXECUTE FUNCTION public.lifeos_protect_financial_links();

CREATE OR REPLACE FUNCTION public.lifeos_protect_balances()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$ BEGIN
  IF current_setting('lifeos.finance_operation', true) IS DISTINCT FROM '1' THEN
    IF TG_TABLE_NAME = 'savings_goals' AND NEW.current IS DISTINCT FROM OLD.current THEN
      RAISE EXCEPTION 'Vui lòng nạp hoặc rút qua quỹ để cập nhật số dư.';
    END IF;
    IF TG_TABLE_NAME = 'debts' THEN
      IF NEW.paid_amount IS DISTINCT FROM OLD.paid_amount OR NEW.completed IS DISTINCT FROM OLD.completed THEN
        RAISE EXCEPTION 'Vui lòng ghi nhận hoặc hoàn tác thanh toán qua khoản nợ.';
      END IF;
      IF coalesce(OLD.paid_amount, 0) > 0 AND NEW.type IS DISTINCT FROM OLD.type THEN
        RAISE EXCEPTION 'Không thể đổi loại khoản nợ đã thanh toán.';
      END IF;
      IF NEW.amount < coalesce(OLD.paid_amount, 0) THEN
        RAISE EXCEPTION 'Không thể giảm khoản nợ xuống dưới số tiền đã thanh toán.';
      END IF;
      IF NEW.amount > coalesce(OLD.paid_amount, 0) THEN NEW.completed := false; END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS lifeos_protect_savings_balance ON public.savings_goals;
CREATE TRIGGER lifeos_protect_savings_balance BEFORE UPDATE ON public.savings_goals FOR EACH ROW EXECUTE FUNCTION public.lifeos_protect_balances();
DROP TRIGGER IF EXISTS lifeos_protect_debt_balance ON public.debts;
CREATE TRIGGER lifeos_protect_debt_balance BEFORE UPDATE ON public.debts FOR EACH ROW EXECUTE FUNCTION public.lifeos_protect_balances();

CREATE OR REPLACE FUNCTION public.apply_savings_movement(p_goal_id TEXT, p_amount NUMERIC, p_direction TEXT, p_create_transaction BOOLEAN, p_date DATE, p_request_id TEXT)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE uid uuid := auth.uid(); g public.savings_goals%ROWTYPE; existing public.savings_movements%ROWTYPE; BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Bạn cần đăng nhập.' USING ERRCODE = '42501'; END IF;
  IF p_request_id IS NULL OR p_request_id = '' THEN RAISE EXCEPTION 'Thiếu mã thao tác.'; END IF;
  IF p_amount IS NULL OR p_amount <= 0 OR p_amount <> round(p_amount, 2) THEN RAISE EXCEPTION 'Số tiền phải lớn hơn 0 và tối đa 2 chữ số thập phân.'; END IF;
  IF p_direction NOT IN ('deposit', 'withdraw') THEN RAISE EXCEPTION 'Hướng chuyển tiền không hợp lệ.'; END IF;
  IF p_date IS NULL THEN RAISE EXCEPTION 'Vui lòng chọn ngày.'; END IF;
  SELECT * INTO existing FROM public.savings_movements WHERE id = p_request_id;
  IF FOUND THEN
    IF existing.user_id <> uid OR existing.goal_id <> p_goal_id OR existing.amount <> p_amount OR existing.direction <> p_direction OR existing.date <> p_date THEN RAISE EXCEPTION 'Mã thao tác đã được dùng cho dữ liệu khác.'; END IF;
    RETURN existing.id;
  END IF;
  SELECT * INTO g FROM public.savings_goals WHERE id = p_goal_id AND user_id = uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Không tìm thấy quỹ tiết kiệm.'; END IF;
  SELECT * INTO existing FROM public.savings_movements WHERE id = p_request_id;
  IF FOUND THEN
    IF existing.user_id <> uid OR existing.goal_id <> p_goal_id OR existing.amount <> p_amount OR existing.direction <> p_direction OR existing.date <> p_date THEN RAISE EXCEPTION 'Mã thao tác đã được dùng cho dữ liệu khác.'; END IF;
    RETURN existing.id;
  END IF;
  IF p_direction = 'withdraw' AND coalesce(g.current, 0) < p_amount THEN RAISE EXCEPTION 'Không thể rút nhiều hơn số tiền trong quỹ.'; END IF;
  PERFORM set_config('lifeos.finance_operation', '1', true);
  UPDATE public.savings_goals SET current = coalesce(current, 0) + CASE WHEN p_direction = 'deposit' THEN p_amount ELSE -p_amount END WHERE id = g.id;
  INSERT INTO public.savings_movements(id, user_id, goal_id, direction, amount, date) VALUES (p_request_id, uid, g.id, p_direction, p_amount, p_date);
  IF p_create_transaction THEN
    INSERT INTO public.transactions(id, user_id, type, amount, category, description, date, tags, savings_movement_id, transfer_direction)
    VALUES ('savings-' || p_request_id, uid, 'transfer', p_amount, 'Tiết kiệm', CASE WHEN p_direction = 'deposit' THEN 'Nạp tiền vào quỹ: ' ELSE 'Rút tiền từ quỹ: ' END || g.name, p_date, ARRAY['savings'], p_request_id, p_direction);
  END IF;
  RETURN p_request_id;
END $$;

CREATE OR REPLACE FUNCTION public.delete_savings_goal(p_goal_id TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE uid uuid := auth.uid(); BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Bạn cần đăng nhập.' USING ERRCODE = '42501'; END IF;
  PERFORM set_config('lifeos.finance_operation', '1', true);
  DELETE FROM public.savings_goals WHERE id = p_goal_id AND user_id = uid;
  IF NOT FOUND THEN RAISE EXCEPTION 'Không tìm thấy quỹ tiết kiệm.'; END IF;
END $$;

CREATE OR REPLACE FUNCTION public.record_debt_payment(p_debt_id TEXT, p_amount NUMERIC, p_create_transaction BOOLEAN, p_date DATE, p_request_id TEXT)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE uid uuid := auth.uid(); d public.debts%ROWTYPE; existing public.debt_payments%ROWTYPE; paid numeric; remaining numeric; direction text; legacy text; BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Bạn cần đăng nhập.' USING ERRCODE = '42501'; END IF;
  IF p_request_id IS NULL OR p_request_id = '' THEN RAISE EXCEPTION 'Thiếu mã thao tác.'; END IF;
  IF p_amount IS NULL OR p_amount <= 0 OR p_amount <> round(p_amount, 2) THEN RAISE EXCEPTION 'Số tiền phải lớn hơn 0 và tối đa 2 chữ số thập phân.'; END IF;
  IF p_date IS NULL THEN RAISE EXCEPTION 'Vui lòng chọn ngày.'; END IF;
  SELECT * INTO existing FROM public.debt_payments WHERE id = p_request_id;
  IF FOUND THEN
    IF existing.user_id <> uid OR existing.debt_id <> p_debt_id OR existing.amount <> p_amount OR existing.date <> p_date THEN RAISE EXCEPTION 'Mã thao tác đã được dùng cho dữ liệu khác.'; END IF;
    RETURN existing.id;
  END IF;
  SELECT * INTO d FROM public.debts WHERE id = p_debt_id AND user_id = uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Không tìm thấy khoản nợ.'; END IF;
  SELECT * INTO existing FROM public.debt_payments WHERE id = p_request_id;
  IF FOUND THEN
    IF existing.user_id <> uid OR existing.debt_id <> p_debt_id OR existing.amount <> p_amount OR existing.date <> p_date THEN RAISE EXCEPTION 'Mã thao tác đã được dùng cho dữ liệu khác.'; END IF;
    RETURN existing.id;
  END IF;
  paid := CASE WHEN d.completed AND d.paid_amount IS NULL THEN d.amount ELSE coalesce(d.paid_amount, 0) END;
  remaining := greatest(0, d.amount - paid);
  IF remaining = 0 THEN RAISE EXCEPTION 'Khoản nợ đã được thanh toán đủ.'; END IF;
  IF p_amount > remaining THEN RAISE EXCEPTION 'Số tiền không được vượt quá phần nợ còn lại.'; END IF;
  direction := CASE WHEN d.type = 'owe' THEN 'debt_payment' ELSE 'debt_collection' END;
  IF paid = 0 THEN legacy := public.lifeos_legacy_debt_transaction(d.id, true); END IF;
  PERFORM set_config('lifeos.finance_operation', '1', true);
  INSERT INTO public.debt_payments(id, user_id, debt_id, amount, date) VALUES (p_request_id, uid, d.id, p_amount, p_date);
  UPDATE public.debts SET paid_amount = paid + p_amount, completed = (paid + p_amount >= d.amount) WHERE id = d.id;
  IF p_create_transaction AND legacy IS NOT NULL AND p_amount = d.amount THEN
    UPDATE public.transactions SET type = 'transfer', transfer_direction = direction, debt_payment_id = p_request_id, date = p_date WHERE id = legacy AND user_id = uid;
  ELSE
    IF legacy IS NOT NULL THEN DELETE FROM public.transactions WHERE id = legacy AND user_id = uid; END IF;
    IF p_create_transaction THEN
      INSERT INTO public.transactions(id, user_id, type, amount, category, description, date, tags, debt_payment_id, transfer_direction)
      VALUES ('debt-' || p_request_id, uid, 'transfer', p_amount, 'Nợ', coalesce(nullif(d.description, ''), 'Thanh toán nợ: ' || d.person), p_date, ARRAY['debt'], p_request_id, direction);
    END IF;
  END IF;
  RETURN p_request_id;
END $$;

CREATE OR REPLACE FUNCTION public.undo_debt_payment(p_debt_id TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE uid uuid := auth.uid(); d public.debts%ROWTYPE; payment public.debt_payments%ROWTYPE; legacy text; BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Bạn cần đăng nhập.' USING ERRCODE = '42501'; END IF;
  SELECT * INTO d FROM public.debts WHERE id = p_debt_id AND user_id = uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Không tìm thấy khoản nợ.'; END IF;
  SELECT * INTO payment FROM public.debt_payments WHERE debt_id = d.id AND user_id = uid ORDER BY created_at DESC, id DESC LIMIT 1;
  PERFORM set_config('lifeos.finance_operation', '1', true);
  IF FOUND THEN
    DELETE FROM public.transactions WHERE debt_payment_id = payment.id AND user_id = uid;
    DELETE FROM public.debt_payments WHERE id = payment.id;
    UPDATE public.debts SET paid_amount = greatest(0, coalesce(paid_amount, 0) - payment.amount), completed = false WHERE id = d.id;
  ELSIF d.completed THEN
    legacy := public.lifeos_legacy_debt_transaction(d.id, true);
    IF legacy IS NOT NULL THEN DELETE FROM public.transactions WHERE id = legacy AND user_id = uid; END IF;
    UPDATE public.debts SET paid_amount = 0, completed = false WHERE id = d.id;
  ELSE
    RAISE EXCEPTION 'Khoản nợ chưa có thanh toán để hoàn tác.';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.delete_debt_record(p_debt_id TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE uid uuid := auth.uid(); d public.debts%ROWTYPE; legacy text; BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Bạn cần đăng nhập.' USING ERRCODE = '42501'; END IF;
  SELECT * INTO d FROM public.debts WHERE id = p_debt_id AND user_id = uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Không tìm thấy khoản nợ.'; END IF;
  legacy := public.lifeos_legacy_debt_transaction(d.id, true);
  PERFORM set_config('lifeos.finance_operation', '1', true);
  IF legacy IS NOT NULL THEN DELETE FROM public.transactions WHERE id = legacy AND user_id = uid; END IF;
  DELETE FROM public.debts WHERE id = d.id AND user_id = uid;
END $$;

REVOKE ALL ON FUNCTION public.apply_savings_movement(TEXT, NUMERIC, TEXT, BOOLEAN, DATE, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.delete_savings_goal(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_debt_payment(TEXT, NUMERIC, BOOLEAN, DATE, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.undo_debt_payment(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.delete_debt_record(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_savings_movement(TEXT, NUMERIC, TEXT, BOOLEAN, DATE, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_savings_goal(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_debt_payment(TEXT, NUMERIC, BOOLEAN, DATE, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.undo_debt_payment(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_debt_record(TEXT) TO authenticated;

COMMIT;
