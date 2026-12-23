-- Life OS phase 2: user-scoped backup export/import. Run after phase 1; safe to repeat.
BEGIN;

CREATE OR REPLACE FUNCTION public.lifeos_backup_table(p_table TEXT, p_user_id UUID)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE result jsonb; BEGIN
  IF p_table NOT IN ('transactions','budgets','debts','investments','savings_goals','tasks','events','goals','habits','notes','journal','notifications','activities','savings_movements','debt_payments') THEN
    RAISE EXCEPTION 'Bảng sao lưu không hợp lệ.';
  END IF;
  IF p_table = 'events' THEN
    EXECUTE 'SELECT coalesce(jsonb_agg(to_jsonb(t) - ''user_id'' - ''google_calendar_id'' - ''google_event_id'' - ''google_html_link'' - ''google_read_only'' - ''google_etag'' ORDER BY t.id), ''[]''::jsonb) FROM public.events t WHERE t.user_id = $1 AND NULLIF(to_jsonb(t)->>''google_event_id'', '''') IS NULL' INTO result USING p_user_id;
  ELSE
    EXECUTE format('SELECT coalesce(jsonb_agg(to_jsonb(t) - ''user_id'' ORDER BY t.id), ''[]''::jsonb) FROM public.%I t WHERE t.user_id = $1', p_table) INTO result USING p_user_id;
  END IF;
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.lifeos_backup_table(TEXT, UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.lifeos_export_backup()
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE uid uuid := auth.uid(); profile jsonb; BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Bạn cần đăng nhập.' USING ERRCODE = '42501'; END IF;
  SELECT jsonb_build_object('full_name', p.full_name, 'avatar', p.avatar, 'notifications', p.notifications, 'settings', (coalesce(p.settings, '{}'::jsonb) - 'aiDataAccess' - 'aiWriteAccess')) INTO profile FROM public.profiles p WHERE p.id = uid;
  RETURN jsonb_build_object(
    'app', 'lifeos', 'version', 1,
    'exportedAt', to_char(statement_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'profile', profile,
    'data', jsonb_build_object(
      'savings_goals', public.lifeos_backup_table('savings_goals', uid),
      'debts', public.lifeos_backup_table('debts', uid),
      'savings_movements', public.lifeos_backup_table('savings_movements', uid),
      'debt_payments', public.lifeos_backup_table('debt_payments', uid),
      'transactions', public.lifeos_backup_table('transactions', uid),
      'budgets', public.lifeos_backup_table('budgets', uid),
      'investments', public.lifeos_backup_table('investments', uid),
      'tasks', public.lifeos_backup_table('tasks', uid),
      'events', public.lifeos_backup_table('events', uid),
      'goals', public.lifeos_backup_table('goals', uid),
      'habits', public.lifeos_backup_table('habits', uid),
      'notes', public.lifeos_backup_table('notes', uid),
      'journal', public.lifeos_backup_table('journal', uid),
      'notifications', public.lifeos_backup_table('notifications', uid),
      'activities', public.lifeos_backup_table('activities', uid)
    )
  );
END $$;

CREATE OR REPLACE FUNCTION public.lifeos_import_backup(p_backup JSONB, p_restore_profile BOOLEAN DEFAULT false)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  uid uuid := auth.uid(); payload jsonb; profile jsonb; table_name text; target text; rows jsonb; row_data jsonb;
  allowed_columns text[]; keys text[]; columns_sql text; values_sql text; existing_owner uuid; affected integer;
  inserted jsonb := '{}'::jsonb; skipped jsonb := '{}'::jsonb; total_inserted integer := 0; total_skipped integer := 0; total_rows integer := 0;
  seen text[]; row_id text; linked_amount numeric; linked_date date; linked_direction text; linked_id text; profile_restored boolean := false; clean_notifications jsonb; clean_settings jsonb; clean_ai jsonb; ai_model text; key text;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Bạn cần đăng nhập.' USING ERRCODE = '42501'; END IF;
  IF jsonb_typeof(p_backup) IS DISTINCT FROM 'object' OR p_backup->>'app' IS DISTINCT FROM 'lifeos' OR p_backup->>'version' IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION 'Bản sao lưu không hợp lệ hoặc phiên bản không được hỗ trợ.';
  END IF;
  payload := p_backup->'data';
  IF jsonb_typeof(payload) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Bản sao lưu thiếu dữ liệu.'; END IF;
  IF octet_length(p_backup::text) > 10485760 THEN RAISE EXCEPTION 'Tệp quá lớn. Giới hạn 10 MB.'; END IF;
  PERFORM set_config('lifeos.finance_operation', '1', true);

  FOREACH table_name IN ARRAY ARRAY['savings_goals','debts','savings_movements','debt_payments','transactions','budgets','investments','tasks','events','goals','habits','notes','journal','notifications','activities'] LOOP
    target := table_name;
    rows := payload->table_name;
    IF rows IS NULL THEN CONTINUE; END IF;
    IF jsonb_typeof(rows) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Dữ liệu bảng % phải là danh sách.', table_name; END IF;
    total_rows := total_rows + jsonb_array_length(rows);
    IF total_rows > 20000 THEN RAISE EXCEPTION 'Bản sao lưu có quá nhiều bản ghi (tối đa 20.000).'; END IF;
    SELECT array_agg(c.column_name ORDER BY c.ordinal_position) INTO allowed_columns FROM information_schema.columns c WHERE c.table_schema = 'public' AND c.table_name = target AND c.is_generated = 'NEVER';
    seen := ARRAY[]::text[];
    inserted := jsonb_set(inserted, ARRAY[table_name], '0'::jsonb);
    skipped := jsonb_set(skipped, ARRAY[table_name], '0'::jsonb);
    FOR row_data IN SELECT value FROM jsonb_array_elements(rows) LOOP
      IF jsonb_typeof(row_data) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Bản ghi trong bảng % không hợp lệ.', table_name; END IF;
      IF table_name = 'events' AND (NULLIF(row_data->>'google_event_id', '') IS NOT NULL OR NULLIF(row_data->>'googleEventId', '') IS NOT NULL OR NULLIF(row_data->>'google_calendar_id', '') IS NOT NULL OR NULLIF(row_data->>'googleCalendarId', '') IS NOT NULL OR row_data->>'google_read_only' = 'true' OR row_data->>'googleReadOnly' = 'true' OR NULLIF(row_data->>'google_etag', '') IS NOT NULL OR NULLIF(row_data->>'googleEtag', '') IS NOT NULL) THEN CONTINUE; END IF;
      row_id := nullif(trim(coalesce(row_data->>'id', '')), '');
      IF row_id IS NULL OR length(row_id) > 200 THEN RAISE EXCEPTION 'Thiếu ID hoặc ID không hợp lệ trong bảng %.', table_name; END IF;
      IF row_id = ANY(seen) THEN RAISE EXCEPTION 'Bản sao lưu có ID trùng trong bảng %.', table_name; END IF;
      seen := array_append(seen, row_id);
      row_data := (row_data - 'user_id' - 'userId') || jsonb_build_object('id', row_id, 'user_id', uid::text);
      IF table_name = 'events' THEN row_data := row_data - 'google_calendar_id' - 'google_event_id' - 'google_html_link' - 'google_read_only' - 'google_etag' - 'googleCalendarId' - 'googleEventId' - 'googleHtmlLink' - 'googleReadOnly' - 'googleEtag'; END IF;

      IF table_name = 'savings_goals' AND row_data ? 'current' AND (row_data->>'current')::numeric < 0 THEN RAISE EXCEPTION 'Số dư quỹ không thể âm.'; END IF;
      IF table_name = 'debts' THEN
        IF row_data ? 'amount' AND (row_data->>'amount')::numeric <= 0 THEN RAISE EXCEPTION 'Số tiền nợ phải lớn hơn 0.'; END IF;
        IF row_data ? 'paid_amount' AND ((row_data->>'paid_amount')::numeric < 0 OR (row_data->>'paid_amount')::numeric > (row_data->>'amount')::numeric) THEN RAISE EXCEPTION 'Số tiền đã thanh toán không hợp lệ.'; END IF;
      END IF;
      IF table_name IN ('savings_movements','debt_payments') AND row_data ? 'amount' AND (row_data->>'amount')::numeric <= 0 THEN RAISE EXCEPTION 'Số tiền lịch sử phải lớn hơn 0.'; END IF;
      IF table_name = 'savings_movements' THEN
        IF NOT EXISTS (SELECT 1 FROM public.savings_goals g WHERE g.id = row_data->>'goal_id' AND g.user_id = uid) THEN RAISE EXCEPTION 'Không tìm thấy quỹ thuộc tài khoản hiện tại.'; END IF;
      END IF;
      IF table_name = 'debt_payments' THEN
        IF NOT EXISTS (SELECT 1 FROM public.debts d WHERE d.id = row_data->>'debt_id' AND d.user_id = uid) THEN RAISE EXCEPTION 'Không tìm thấy khoản nợ thuộc tài khoản hiện tại.'; END IF;
      END IF;
      IF table_name = 'transactions' THEN
        IF row_data ? 'amount' AND (row_data->>'amount')::numeric <= 0 THEN RAISE EXCEPTION 'Số tiền giao dịch phải lớn hơn 0.'; END IF;
        IF (row_data->>'savings_movement_id' IS NOT NULL OR row_data->>'debt_payment_id' IS NOT NULL) AND row_data->>'type' IS DISTINCT FROM 'transfer' THEN RAISE EXCEPTION 'Giao dịch liên kết phải là chuyển tiền.'; END IF;
        IF row_data->>'savings_movement_id' IS NOT NULL AND row_data->>'debt_payment_id' IS NOT NULL THEN RAISE EXCEPTION 'Giao dịch không thể liên kết đồng thời quỹ và nợ.'; END IF;
        IF row_data->>'savings_movement_id' IS NOT NULL THEN
          SELECT m.amount, m.date, m.direction INTO linked_amount, linked_date, linked_direction FROM public.savings_movements m WHERE m.id = row_data->>'savings_movement_id' AND m.user_id = uid;
          IF NOT FOUND THEN RAISE EXCEPTION 'Không tìm thấy lịch sử quỹ thuộc tài khoản hiện tại.'; END IF;
          SELECT t.id INTO linked_id FROM public.transactions t WHERE t.savings_movement_id = row_data->>'savings_movement_id' AND t.id <> row_id;
          IF FOUND THEN RAISE EXCEPTION 'Giao dịch liên kết đã tồn tại với mã khác.'; END IF;
        ELSIF row_data->>'debt_payment_id' IS NOT NULL THEN
          SELECT p.amount, p.date, CASE WHEN d.type = 'owe' THEN 'debt_payment' ELSE 'debt_collection' END INTO linked_amount, linked_date, linked_direction FROM public.debt_payments p JOIN public.debts d ON d.id = p.debt_id AND d.user_id = uid WHERE p.id = row_data->>'debt_payment_id' AND p.user_id = uid;
          IF NOT FOUND THEN RAISE EXCEPTION 'Không tìm thấy lịch sử nợ thuộc tài khoản hiện tại.'; END IF;
          SELECT t.id INTO linked_id FROM public.transactions t WHERE t.debt_payment_id = row_data->>'debt_payment_id' AND t.id <> row_id;
          IF FOUND THEN RAISE EXCEPTION 'Giao dịch liên kết đã tồn tại với mã khác.'; END IF;
        END IF;
        IF linked_amount IS NOT NULL AND ((row_data->>'amount')::numeric IS DISTINCT FROM linked_amount OR (row_data->>'date')::date IS DISTINCT FROM linked_date OR (row_data->>'transfer_direction' IS NOT NULL AND row_data->>'transfer_direction' IS DISTINCT FROM linked_direction)) THEN RAISE EXCEPTION 'Giao dịch không khớp với lịch sử quỹ hoặc nợ.'; END IF;
        IF linked_amount IS NOT NULL AND row_data->>'transfer_direction' IS NULL THEN row_data := row_data || jsonb_build_object('transfer_direction', linked_direction); END IF;
      END IF;
      linked_amount := NULL; linked_date := NULL; linked_direction := NULL; linked_id := NULL;

      existing_owner := NULL;
      EXECUTE format('SELECT user_id FROM public.%I WHERE id = $1', table_name) INTO existing_owner USING row_id;
      IF existing_owner IS NOT NULL THEN
        IF existing_owner IS DISTINCT FROM uid THEN RAISE EXCEPTION 'Mã dữ liệu đã được sử dụng bởi dữ liệu khác; không thể nhập.'; END IF;
        skipped := jsonb_set(skipped, ARRAY[table_name], to_jsonb(coalesce((skipped->>table_name)::integer, 0) + 1));
        total_skipped := total_skipped + 1;
        CONTINUE;
      END IF;

      SELECT array_agg(entry.key ORDER BY entry.key) INTO keys FROM jsonb_object_keys(row_data) AS entry(key) WHERE entry.key = ANY(allowed_columns);
      IF keys IS NULL OR NOT ('id' = ANY(keys)) OR NOT ('user_id' = ANY(keys)) THEN RAISE EXCEPTION 'Bản ghi thiếu ID hoặc người dùng.'; END IF;
      SELECT string_agg(format('%I', entry.column_name), ', '), string_agg(format('(rec).%I', entry.column_name), ', ') INTO columns_sql, values_sql FROM unnest(keys) AS entry(column_name);
      EXECUTE format('INSERT INTO public.%I (%s) SELECT %s FROM (SELECT jsonb_populate_record(NULL::public.%I, $1) AS rec) parsed ON CONFLICT (id) DO NOTHING', table_name, columns_sql, values_sql, table_name) USING row_data;
      GET DIAGNOSTICS affected = ROW_COUNT;
      IF affected = 0 THEN
        existing_owner := NULL;
        EXECUTE format('SELECT user_id FROM public.%I WHERE id = $1', table_name) INTO existing_owner USING row_id;
        IF existing_owner IS NULL OR existing_owner IS DISTINCT FROM uid THEN RAISE EXCEPTION 'Mã dữ liệu đã được sử dụng bởi dữ liệu khác; không thể nhập.'; END IF;
        skipped := jsonb_set(skipped, ARRAY[table_name], to_jsonb(coalesce((skipped->>table_name)::integer, 0) + 1));
        total_skipped := total_skipped + 1;
      ELSE
        inserted := jsonb_set(inserted, ARRAY[table_name], to_jsonb(coalesce((inserted->>table_name)::integer, 0) + 1));
        total_inserted := total_inserted + 1;
      END IF;
    END LOOP;
  END LOOP;

  profile := p_backup->'profile';
  IF p_restore_profile AND profile IS NOT NULL THEN
    IF jsonb_typeof(profile) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Hồ sơ không hợp lệ.'; END IF;
    IF profile ? 'full_name' AND profile->'full_name' <> 'null'::jsonb AND jsonb_typeof(profile->'full_name') IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'Tên hồ sơ không hợp lệ.'; END IF;
    IF profile ? 'avatar' AND profile->'avatar' <> 'null'::jsonb AND (jsonb_typeof(profile->'avatar') IS DISTINCT FROM 'number' OR (profile->>'avatar')::integer < 0 OR (profile->>'avatar')::integer > 5) THEN RAISE EXCEPTION 'Avatar hồ sơ không hợp lệ.'; END IF;
    IF profile ? 'notifications' AND profile->'notifications' <> 'null'::jsonb THEN
      IF jsonb_typeof(profile->'notifications') IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Cài đặt thông báo không hợp lệ.'; END IF;
      clean_notifications := '{}'::jsonb;
      FOREACH key IN ARRAY ARRAY['email','push','reminders'] LOOP
        IF (profile->'notifications') ? key AND profile->'notifications'->key <> 'null'::jsonb THEN
          IF jsonb_typeof(profile->'notifications'->key) IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'Cài đặt thông báo không hợp lệ.'; END IF;
          clean_notifications := clean_notifications || jsonb_build_object(key, profile->'notifications'->key);
        END IF;
      END LOOP;
      IF clean_notifications = '{}'::jsonb THEN clean_notifications := NULL; END IF;
    END IF;
    IF profile ? 'settings' AND profile->'settings' <> 'null'::jsonb THEN
      IF jsonb_typeof(profile->'settings') IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Cài đặt hồ sơ không hợp lệ.'; END IF;
      clean_settings := '{}'::jsonb;
      IF (profile->'settings') ? 'theme' AND profile->'settings'->'theme' <> 'null'::jsonb THEN
        IF (profile->'settings'->>'theme') IS NULL OR (profile->'settings'->>'theme') NOT IN ('light','dark') THEN RAISE EXCEPTION 'Giao diện không hợp lệ.'; END IF;
        clean_settings := clean_settings || jsonb_build_object('theme', profile->'settings'->'theme');
      END IF;
      IF (profile->'settings') ? 'language' AND profile->'settings'->'language' <> 'null'::jsonb THEN
        IF (profile->'settings'->>'language') IS NULL OR (profile->'settings'->>'language') NOT IN ('vi','en','zh') THEN RAISE EXCEPTION 'Ngôn ngữ không hợp lệ.'; END IF;
        clean_settings := clean_settings || jsonb_build_object('language', profile->'settings'->'language');
      END IF;
      IF (profile->'settings') ? 'currency' AND profile->'settings'->'currency' <> 'null'::jsonb THEN
        IF jsonb_typeof(profile->'settings'->'currency') IS DISTINCT FROM 'string' OR length(profile->'settings'->>'currency') > 10 THEN RAISE EXCEPTION 'Tiền tệ không hợp lệ.'; END IF;
        clean_settings := clean_settings || jsonb_build_object('currency', profile->'settings'->'currency');
      END IF;
      IF (profile->'settings') ? 'fiscalYearStart' AND profile->'settings'->'fiscalYearStart' <> 'null'::jsonb THEN
        IF jsonb_typeof(profile->'settings'->'fiscalYearStart') IS DISTINCT FROM 'number' OR (profile->'settings'->>'fiscalYearStart')::integer < 1 OR (profile->'settings'->>'fiscalYearStart')::integer > 12 THEN RAISE EXCEPTION 'Tháng bắt đầu năm tài chính không hợp lệ.'; END IF;
        clean_settings := clean_settings || jsonb_build_object('fiscalYearStart', profile->'settings'->'fiscalYearStart');
      END IF;
      IF (profile->'settings') ? 'ai' AND profile->'settings'->'ai' <> 'null'::jsonb THEN
        IF jsonb_typeof(profile->'settings'->'ai') IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Cài đặt AI không hợp lệ.'; END IF;
        clean_ai := '{"model":"default","tone":"friendly","responseLength":"balanced","language":"vi","thinking":"auto","askQuestions":true,"useSteps":true,"customInstructions":""}'::jsonb;
        IF (profile->'settings'->'ai') ? 'model' AND profile->'settings'->'ai'->'model' <> 'null'::jsonb THEN
          IF jsonb_typeof(profile->'settings'->'ai'->'model') IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'Model AI không hợp lệ.'; END IF;
          ai_model := lower(regexp_replace(regexp_replace(profile->'settings'->'ai'->>'model', '^[[:space:]]+|[[:space:]]+$', '', 'g'), '^models/', ''));
          IF ai_model IS DISTINCT FROM 'default' AND ai_model !~ '^gemini-[a-z0-9][a-z0-9._-]{0,79}$' THEN RAISE EXCEPTION 'Model AI không hợp lệ.'; END IF;
          clean_ai := jsonb_set(clean_ai, '{model}', to_jsonb(ai_model));
        END IF;
        FOREACH key IN ARRAY ARRAY['tone','responseLength','language','thinking'] LOOP
          IF (profile->'settings'->'ai') ? key AND profile->'settings'->'ai'->key <> 'null'::jsonb THEN
            IF jsonb_typeof(profile->'settings'->'ai'->key) IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'Tùy chọn AI không hợp lệ.'; END IF;
            IF (key = 'tone' AND (profile->'settings'->'ai'->>key) NOT IN ('friendly','professional','direct')) OR
               (key = 'responseLength' AND (profile->'settings'->'ai'->>key) NOT IN ('short','balanced','detailed')) OR
               (key = 'language' AND (profile->'settings'->'ai'->>key) NOT IN ('vi','en','auto')) OR
               (key = 'thinking' AND (profile->'settings'->'ai'->>key) NOT IN ('auto','minimal','low','medium','high')) THEN RAISE EXCEPTION 'Tùy chọn AI không hợp lệ.'; END IF;
            clean_ai := jsonb_set(clean_ai, ARRAY[key], profile->'settings'->'ai'->key);
          END IF;
        END LOOP;
        IF clean_ai->>'thinking' IS DISTINCT FROM 'auto' THEN
          IF (clean_ai->>'model') IN ('gemini-3.8-flash','gemini-4-neon','gemini-4-carbon') AND (clean_ai->>'thinking') = 'minimal' THEN RAISE EXCEPTION 'Mức suy luận không được model hỗ trợ.'; END IF;
          IF (clean_ai->>'model') NOT IN ('default','gemini-3.8-flash','gemini-4-neon','gemini-4-carbon','gemini-3.5-flash-lite','gemini-3.6-flash','gemini-helium','gemini-2.5-flash-lite','gemini-2.5-flash') THEN RAISE EXCEPTION 'Mức suy luận không được model hỗ trợ.'; END IF;
        END IF;
        FOREACH key IN ARRAY ARRAY['askQuestions','useSteps'] LOOP
          IF (profile->'settings'->'ai') ? key AND profile->'settings'->'ai'->key <> 'null'::jsonb THEN
            IF jsonb_typeof(profile->'settings'->'ai'->key) IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'Tùy chọn AI không hợp lệ.'; END IF;
            clean_ai := jsonb_set(clean_ai, ARRAY[key], profile->'settings'->'ai'->key);
          END IF;
        END LOOP;
        IF (profile->'settings'->'ai') ? 'customInstructions' AND profile->'settings'->'ai'->'customInstructions' <> 'null'::jsonb THEN
          IF jsonb_typeof(profile->'settings'->'ai'->'customInstructions') IS DISTINCT FROM 'string' OR length(btrim(profile->'settings'->'ai'->>'customInstructions')) > 1000 THEN RAISE EXCEPTION 'Hướng dẫn AI không hợp lệ (tối đa 1.000 ký tự).'; END IF;
          clean_ai := jsonb_set(clean_ai, '{customInstructions}', to_jsonb(btrim(profile->'settings'->'ai'->>'customInstructions')));
        END IF;
        clean_settings := jsonb_set(clean_settings, '{ai}', clean_ai);
      END IF;
      IF clean_settings = '{}'::jsonb THEN clean_settings := NULL; END IF;
    END IF;
    IF NOT (profile->>'full_name' IS NOT NULL OR profile->>'avatar' IS NOT NULL OR clean_notifications IS NOT NULL OR clean_settings IS NOT NULL) THEN
      RETURN jsonb_build_object('inserted', inserted, 'skipped', skipped, 'totalInserted', total_inserted, 'totalSkipped', total_skipped, 'profileRestored', false);
    END IF;
    INSERT INTO public.profiles(id, full_name, avatar, notifications, settings)
    VALUES (uid, profile->>'full_name', coalesce((profile->>'avatar')::integer, 0), coalesce(clean_notifications, '{"email":true,"push":true,"reminders":true}'::jsonb), coalesce(clean_settings, '{"theme":"light","language":"vi","currency":"VND","fiscalYearStart":1}'::jsonb))
    ON CONFLICT (id) DO UPDATE SET
      full_name = coalesce(EXCLUDED.full_name, profiles.full_name),
      avatar = CASE WHEN profile->>'avatar' IS NULL THEN profiles.avatar ELSE EXCLUDED.avatar END,
      notifications = CASE WHEN clean_notifications IS NULL THEN profiles.notifications ELSE coalesce(profiles.notifications, '{}'::jsonb) || clean_notifications END,
      settings = CASE WHEN clean_settings IS NULL THEN profiles.settings ELSE coalesce(profiles.settings, '{}'::jsonb) || clean_settings END;
    profile_restored := true;
  END IF;

  RETURN jsonb_build_object('inserted', inserted, 'skipped', skipped, 'totalInserted', total_inserted, 'totalSkipped', total_skipped, 'profileRestored', profile_restored);
END $$;

REVOKE ALL ON FUNCTION public.lifeos_export_backup() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.lifeos_import_backup(JSONB, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lifeos_export_backup() TO authenticated;
GRANT EXECUTE ON FUNCTION public.lifeos_import_backup(JSONB, BOOLEAN) TO authenticated;

COMMIT;
