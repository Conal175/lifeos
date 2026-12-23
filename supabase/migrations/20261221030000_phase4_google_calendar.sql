-- Life OS phase 4: per-user Google Calendar OAuth and read-only event copies. Safe to repeat.
BEGIN;

ALTER TABLE public.events ADD COLUMN IF NOT EXISTS google_calendar_id TEXT;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS google_event_id TEXT;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS google_html_link TEXT;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS google_read_only BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS idx_events_google_user_calendar ON public.events(user_id, google_calendar_id, google_event_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_events_google_identity ON public.events(user_id, google_calendar_id, google_event_id) WHERE google_event_id IS NOT NULL;

-- A sync must never overwrite a local event, even if a generated ID collides.
CREATE OR REPLACE FUNCTION public.lifeos_guard_google_event_metadata()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.google_event_id IS NOT NULL AND (NULLIF(NEW.google_calendar_id, '') IS NULL OR NEW.google_read_only IS DISTINCT FROM true) THEN
    RAISE EXCEPTION 'Sự kiện Google thiếu thông tin lịch hoặc quyền chỉ đọc.';
  END IF;
  IF NEW.google_event_id IS NULL AND NEW.google_read_only IS TRUE THEN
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

CREATE TABLE IF NOT EXISTS public.google_calendar_connections (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  google_email TEXT NOT NULL,
  calendar_id TEXT NOT NULL,
  calendar_name TEXT,
  time_zone TEXT,
  access_token_cipher TEXT NOT NULL,
  refresh_token_cipher TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  last_synced_at TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.google_calendar_connections ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'google_calendar_connections' AND policyname = 'Users can manage own Google Calendar connection') THEN
    CREATE POLICY "Users can manage own Google Calendar connection" ON public.google_calendar_connections FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
  END IF;
END $$;
REVOKE ALL ON public.google_calendar_connections FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.google_calendar_connections TO authenticated;

-- Imported events are derived data and must not be copied into another account via backup.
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
