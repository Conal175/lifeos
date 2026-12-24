-- Life OS phase 6: two-way Google Calendar sync across all calendars. Run after phase 5; safe to repeat.
BEGIN;

-- Google event imports include end_date even on installations that skipped phase 1.
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS end_date DATE;
UPDATE public.events SET end_date = date WHERE end_date IS NULL;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.events'::regclass AND conname = 'events_end_date_check') THEN
    ALTER TABLE public.events ADD CONSTRAINT events_end_date_check CHECK (end_date IS NULL OR end_date >= date);
  END IF;
END $$;
ALTER TABLE public.google_calendar_connections ADD COLUMN IF NOT EXISTS calendars JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS location TEXT;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS attendees JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS reminders JSONB;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS transparency TEXT;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS visibility TEXT;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS guests_can_invite_others BOOLEAN;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS guests_can_modify BOOLEAN;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS guests_can_see_other_guests BOOLEAN;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS attachments JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS google_origin TEXT;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS google_calendar_name TEXT;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS google_access_role TEXT;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS google_recurring_event_id TEXT;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS google_recurrence JSONB;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS google_original_start TEXT;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS google_event_type TEXT;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS google_color_id TEXT;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS google_conference_link TEXT;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS google_data JSONB;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS google_status TEXT;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS google_generated BOOLEAN NOT NULL DEFAULT false;
UPDATE public.events SET google_origin='imported' WHERE google_event_id IS NOT NULL AND google_origin IS NULL;

CREATE OR REPLACE FUNCTION public.lifeos_guard_google_event_metadata()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.google_event_id IS NOT NULL AND (NULLIF(NEW.google_calendar_id, '') IS NULL OR NEW.google_read_only IS DISTINCT FROM true) THEN
    RAISE EXCEPTION 'Sự kiện Google thiếu thông tin lịch hoặc dấu nguồn.';
  END IF;
  IF NEW.google_event_id IS NULL AND (NEW.google_read_only IS TRUE OR NULLIF(NEW.google_etag, '') IS NOT NULL) THEN RAISE EXCEPTION 'Sự kiện Google thiếu mã nguồn.'; END IF;
  IF NEW.google_event_id IS NULL THEN NEW.google_calendar_id := NULL; NEW.google_origin := NULL; NEW.google_calendar_name := NULL; NEW.google_access_role := NULL; NEW.google_recurring_event_id := NULL; NEW.google_recurrence := NULL; NEW.google_original_start := NULL; NEW.google_event_type := NULL; NEW.google_color_id := NULL; NEW.google_conference_link := NULL; NEW.google_status := NULL; NEW.google_generated := false; NEW.google_data := NULL; END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD.google_event_id IS NULL AND NEW.google_event_id IS NOT NULL AND NEW.google_origin IS DISTINCT FROM 'lifeos' THEN RAISE EXCEPTION 'Không thể ghi đè sự kiện Life OS bằng sự kiện Google.'; END IF;
    IF OLD.google_event_id IS NOT NULL AND NEW.google_event_id IS NULL AND OLD.google_origin IS DISTINCT FROM 'lifeos' THEN RAISE EXCEPTION 'Không thể thay đổi nguồn của sự kiện Google.'; END IF;
    IF OLD.google_event_id IS NOT NULL AND NEW.google_event_id IS NOT NULL AND (NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.google_calendar_id IS DISTINCT FROM OLD.google_calendar_id OR NEW.google_event_id IS DISTINCT FROM OLD.google_event_id OR NEW.google_origin IS DISTINCT FROM OLD.google_origin AND OLD.google_origin IS NOT NULL) THEN RAISE EXCEPTION 'Không thể thay đổi nguồn của sự kiện Google.'; END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS lifeos_guard_google_event_metadata ON public.events;
CREATE TRIGGER lifeos_guard_google_event_metadata BEFORE INSERT OR UPDATE ON public.events FOR EACH ROW EXECUTE FUNCTION public.lifeos_guard_google_event_metadata();

CREATE OR REPLACE FUNCTION public.lifeos_backup_table(p_table TEXT, p_user_id UUID)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE result jsonb; BEGIN
  IF p_table NOT IN ('transactions','budgets','debts','investments','savings_goals','tasks','events','goals','habits','notes','journal','notifications','activities','savings_movements','debt_payments') THEN RAISE EXCEPTION 'Bảng sao lưu không hợp lệ.'; END IF;
  IF p_table = 'events' THEN
    EXECUTE 'SELECT coalesce(jsonb_agg(to_jsonb(t) - ''user_id'' - ''google_calendar_id'' - ''google_event_id'' - ''google_html_link'' - ''google_read_only'' - ''google_etag'' - ''google_origin'' - ''google_calendar_name'' - ''google_access_role'' - ''google_recurring_event_id'' - ''google_recurrence'' - ''google_original_start'' - ''google_event_type'' - ''google_color_id'' - ''google_conference_link'' - ''google_data'' - ''google_status'' - ''google_generated'' ORDER BY t.id), ''[]''::jsonb) FROM public.events t WHERE t.user_id = $1 AND (NULLIF(t.google_event_id, '''') IS NULL OR t.google_origin = ''lifeos'')' INTO result USING p_user_id;
  ELSE
    EXECUTE format('SELECT coalesce(jsonb_agg(to_jsonb(t) - ''user_id'' ORDER BY t.id), ''[]''::jsonb) FROM public.%I t WHERE t.user_id = $1', p_table) INTO result USING p_user_id;
  END IF;
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.lifeos_backup_table(TEXT, UUID) FROM PUBLIC, anon, authenticated;
COMMIT;
