-- Life OS phase 5: Google event edits and OAuth capability tracking. Run after phase 4; safe to repeat.
BEGIN;

ALTER TABLE public.google_calendar_connections ADD COLUMN IF NOT EXISTS granted_scopes TEXT;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS google_etag TEXT;

-- google_read_only remains the imported-source marker, not an OAuth permission.
-- The authenticated Google API handles edits; local/imported provenance stays immutable.
CREATE OR REPLACE FUNCTION public.lifeos_guard_google_event_metadata()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.google_event_id IS NOT NULL AND (NULLIF(NEW.google_calendar_id, '') IS NULL OR NEW.google_read_only IS DISTINCT FROM true) THEN
    RAISE EXCEPTION 'Sự kiện Google thiếu thông tin lịch hoặc dấu nguồn.';
  END IF;
  IF NEW.google_event_id IS NULL AND (NEW.google_read_only IS TRUE OR NULLIF(NEW.google_etag, '') IS NOT NULL) THEN
    RAISE EXCEPTION 'Sự kiện Google thiếu mã nguồn.';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD.google_event_id IS NULL AND NEW.google_event_id IS NOT NULL THEN RAISE EXCEPTION 'Không thể ghi đè sự kiện Life OS bằng sự kiện Google.'; END IF;
    IF OLD.google_event_id IS NOT NULL AND (NEW.google_event_id IS DISTINCT FROM OLD.google_event_id OR NEW.google_calendar_id IS DISTINCT FROM OLD.google_calendar_id OR NEW.google_read_only IS DISTINCT FROM true OR NEW.user_id IS DISTINCT FROM OLD.user_id) THEN
      RAISE EXCEPTION 'Không thể thay đổi nguồn của sự kiện Google.';
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS lifeos_guard_google_event_metadata ON public.events;
CREATE TRIGGER lifeos_guard_google_event_metadata BEFORE INSERT OR UPDATE ON public.events FOR EACH ROW EXECUTE FUNCTION public.lifeos_guard_google_event_metadata();

-- Existing connections had only read access. NULL is conservatively treated as read-only
-- until the same user explicitly reauthorizes; no token or event data is changed here.
CREATE OR REPLACE FUNCTION public.lifeos_backup_table(p_table TEXT, p_user_id UUID)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE result jsonb; BEGIN
  IF p_table NOT IN ('transactions','budgets','debts','investments','savings_goals','tasks','events','goals','habits','notes','journal','notifications','activities','savings_movements','debt_payments') THEN
    RAISE EXCEPTION 'Bảng sao lưu không hợp lệ.';
  END IF;
  IF p_table = 'events' THEN
    EXECUTE 'SELECT coalesce(jsonb_agg(to_jsonb(t) - ''user_id'' - ''google_calendar_id'' - ''google_event_id'' - ''google_html_link'' - ''google_read_only'' - ''google_etag'' ORDER BY t.id), ''[]''::jsonb) FROM public.events t WHERE t.user_id = $1 AND NULLIF(t.google_event_id, '''') IS NULL' INTO result USING p_user_id;
  ELSE
    EXECUTE format('SELECT coalesce(jsonb_agg(to_jsonb(t) - ''user_id'' ORDER BY t.id), ''[]''::jsonb) FROM public.%I t WHERE t.user_id = $1', p_table) INTO result USING p_user_id;
  END IF;
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.lifeos_backup_table(TEXT, UUID) FROM PUBLIC, anon, authenticated;

COMMIT;
