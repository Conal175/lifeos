-- Fix: lifeos_protect_balances() evaluated NEW.current (a savings_goals-only column) on
-- other tables because PostgreSQL does not guarantee short-circuit evaluation of AND.
-- On public.debts that raised42703 "record \"new\" has no field \"current\"" on every UPDATE
-- (debt edits failed intermittently depending on evaluation order).
-- Restructure into strictly sequential branch statements so each branch only touches
-- columns that exist on its own table. Behaviour and messages are otherwise unchanged.
CREATE OR REPLACE FUNCTION public.lifeos_protect_balances()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$ BEGIN
  IF current_setting('lifeos.finance_operation', true) IS DISTINCT FROM '1' THEN
    IF TG_TABLE_NAME = 'savings_goals' THEN
      IF NEW.current IS DISTINCT FROM OLD.current THEN
        RAISE EXCEPTION 'Vui lòng nạp hoặc rút qua quỹ để cập nhật số dư.';
      END IF;
    ELSIF TG_TABLE_NAME = 'debts' THEN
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
