// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const user = '00000000-0000-4000-8000-000000000001';
const other = '00000000-0000-4000-8000-000000000002';
const base = readFileSync(resolve('supabase-schema.sql'), 'utf8');
const migration = readFileSync(resolve('supabase/migrations/20261221000000_phase1_reliability.sql'), 'utf8');
const backupMigration = readFileSync(resolve('supabase/migrations/20261221010000_phase2_backup.sql'), 'utf8');
const eventLinkMigration = readFileSync(resolve('supabase/migrations/20261221020000_phase3_ai_event_links.sql'), 'utf8');
const googleCalendarMigration = readFileSync(resolve('supabase/migrations/20261221030000_phase4_google_calendar.sql'), 'utf8');
const googleCalendarEditMigration = readFileSync(resolve('supabase/migrations/20261221040000_phase5_google_calendar_edit.sql'), 'utf8');
const googleCalendarFullMigration = readFileSync(resolve('supabase/migrations/20261221050000_phase6_google_calendar_full_sync.sql'), 'utf8');
const googleCalendarDatesMigration = readFileSync(resolve('supabase/migrations/20261221060000_phase7_google_calendar_event_dates.sql'), 'utf8');
const financeMigration = readFileSync(resolve('supabase/migrations/20261221070000_phase8_finance_investments.sql'), 'utf8');
const transactionTimeMigration = readFileSync(resolve('supabase/migrations/20261221080000_phase9_transaction_time.sql'), 'utf8');
const protectTriggerFixMigration = readFileSync(resolve('supabase/migrations/20261221090000_phase10_protect_balances_fix.sql'), 'utf8');
const weeklyReviewMigration = readFileSync(resolve('supabase/migrations/20261225100000_phase11_weekly_reviews.sql'), 'utf8');
let db: PGlite;

async function scalar(sql: string, params: unknown[] = []) {
  const result = await db.query(sql, params);
  const value = Object.values(result.rows[0] as Record<string, unknown>)[0];
  return typeof value === 'string' && /^-?\d+(\.\d+)?$/.test(value) ? Number(value) : value;
}

async function reset() {
  await db.exec('TRUNCATE public.transactions, public.debt_payments, public.savings_movements, public.debts, public.savings_goals, public.tasks, public.events RESTART IDENTITY CASCADE;');
}

async function goal(id = 'goal') {
  await db.query('INSERT INTO public.savings_goals(id,user_id,name,target,current) VALUES ($1,$2,$3,1000,0)', [id, user, id]);
}
async function debt(id = 'debt', type = 'owe') {
  await db.query('INSERT INTO public.debts(id,user_id,type,amount,person,completed,paid_amount) VALUES ($1,$2,$3,100,$4,false,0)', [id, user, type, id]);
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY, raw_user_meta_data jsonb DEFAULT '{}'); CREATE ROLE anon; CREATE ROLE authenticated; CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$; GRANT USAGE ON SCHEMA auth TO authenticated; GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;`);
  await db.query('INSERT INTO auth.users(id) VALUES ($1),($2)', [user, other]);
  await db.exec(base);
  await db.exec('ALTER TABLE public.investments DROP COLUMN IF EXISTS principal, DROP COLUMN IF EXISTS annual_rate, DROP COLUMN IF EXISTS start_date, DROP COLUMN IF EXISTS maturity_date, DROP COLUMN IF EXISTS term_months, DROP COLUMN IF EXISTS interest_received, DROP COLUMN IF EXISTS institution; ALTER TABLE public.investments ALTER COLUMN quantity TYPE DECIMAL(15,6), ALTER COLUMN buy_price TYPE DECIMAL(15,2), ALTER COLUMN current_price TYPE DECIMAL(15,2); ALTER TABLE public.transactions DROP COLUMN IF EXISTS transaction_time;');
  await db.query(`INSERT INTO public.investments(id,user_id,name,type,quantity,buy_price,current_price) VALUES ('legacy-investment',$1,'VNM','stock',2,10,12)`, [user]);
  // Simulate an existing installation that still stores task completion as a date.
  await db.exec('ALTER TABLE public.tasks ALTER COLUMN completed_at TYPE DATE USING completed_at::date; ALTER TABLE public.events DROP COLUMN task_id;');
  await db.query(`INSERT INTO public.transactions(id,user_id,type,amount,category,description,date,tags) VALUES ('legacy-fund',$1,'expense',50,'Tiết kiệm','Nạp tiền vào quỹ: legacy','2026-12-20',ARRAY['savings'])`, [user]);
  await db.query(`INSERT INTO public.savings_goals(id,user_id,name,target,current) VALUES ('legacy-goal',$1,'legacy',1000,50)`, [user]);
  await db.query(`INSERT INTO public.debts(id,user_id,type,amount,person,completed) VALUES ('legacy-debt',$1,'owe',100,'Lan',true)`, [user]);
  await db.query(`INSERT INTO public.transactions(id,user_id,type,amount,category,description,date,tags) VALUES ('legacy-tx',$1,'expense',100,'Khác','Thanh toán nợ: Lan','2026-12-20',ARRAY['debt'])`, [user]);
  await db.exec(migration);
  await db.exec(migration);
  await db.exec(backupMigration);
  await db.exec(backupMigration);
  await db.exec(eventLinkMigration);
  await db.exec(eventLinkMigration);
  await db.exec('DROP TABLE public.google_calendar_connections; ALTER TABLE public.events DROP COLUMN google_calendar_id, DROP COLUMN google_event_id, DROP COLUMN google_html_link, DROP COLUMN google_read_only, DROP COLUMN google_etag;');
  await db.exec(googleCalendarMigration);
  await db.exec(googleCalendarMigration);
  await db.exec(googleCalendarEditMigration);
  await db.exec(googleCalendarEditMigration);
  await db.exec('ALTER TABLE public.events DROP COLUMN location, DROP COLUMN attendees, DROP COLUMN reminders, DROP COLUMN transparency, DROP COLUMN visibility, DROP COLUMN guests_can_invite_others, DROP COLUMN guests_can_modify, DROP COLUMN guests_can_see_other_guests, DROP COLUMN attachments, DROP COLUMN google_origin, DROP COLUMN google_calendar_name, DROP COLUMN google_access_role, DROP COLUMN google_recurring_event_id, DROP COLUMN google_recurrence, DROP COLUMN google_original_start, DROP COLUMN google_event_type, DROP COLUMN google_color_id, DROP COLUMN google_conference_link, DROP COLUMN google_data, DROP COLUMN google_status, DROP COLUMN google_generated; ALTER TABLE public.google_calendar_connections DROP COLUMN IF EXISTS calendars;');
  await db.exec(googleCalendarFullMigration);
  await db.exec(googleCalendarFullMigration);
  await db.exec(financeMigration);
  await db.exec(financeMigration);
  await db.exec(transactionTimeMigration);
  await db.exec(transactionTimeMigration);
  await db.exec(protectTriggerFixMigration);
  await db.exec(protectTriggerFixMigration);
  await db.exec(weeklyReviewMigration);
  await db.exec(weeklyReviewMigration);
  await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [user]);
});

afterAll(async () => { await db?.close(); });

describe('phase 4 Google Calendar migration', () => {
  it('adds imported event metadata, edit capability tracking and an owner-only connection table', async () => {
    expect(await scalar("SELECT count(*) FROM information_schema.columns WHERE table_name='events' AND column_name IN ('google_calendar_id','google_event_id','google_html_link','google_read_only','google_etag')")).toBe(5);
    expect(await scalar("SELECT count(*) FROM information_schema.columns WHERE table_name='google_calendar_connections' AND column_name='granted_scopes'")).toBe(1);
    expect(await scalar("SELECT relrowsecurity FROM pg_class WHERE oid='public.google_calendar_connections'::regclass")).toBe(true);
    expect(await scalar("SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='google_calendar_connections' AND qual LIKE '%auth.uid()%user_id%'")).toBe(1);
  });

  it('enforces actual RLS so one authenticated user cannot read another token row', async () => {
    await db.query(`INSERT INTO public.google_calendar_connections(user_id,google_email,calendar_id,access_token_cipher,refresh_token_cipher,expires_at) VALUES ($1,'a@example.test','a','cipher-a','refresh-a',now()),($2,'b@example.test','b','cipher-b','refresh-b',now())`, [user, other]);
    try {
      await db.exec('SET ROLE authenticated'); await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [user]);
      expect(await scalar('SELECT count(*) FROM public.google_calendar_connections')).toBe(1); expect(await scalar('SELECT google_email FROM public.google_calendar_connections')).toBe('a@example.test');
      await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [other]); expect(await scalar('SELECT google_email FROM public.google_calendar_connections')).toBe('b@example.test');
    } finally { await db.exec('RESET ROLE'); await db.query('DELETE FROM public.google_calendar_connections'); await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [user]); }
  });

  it('never overwrites a local event with a colliding Google ID or strips an imported source', async () => {
    await db.query(`INSERT INTO public.events(id,user_id,title,date) VALUES ('collision',$1,'Local','2026-12-21')`, [user]);
    await expect(db.query(`INSERT INTO public.events(id,user_id,title,date,google_calendar_id,google_event_id,google_read_only) VALUES ('collision',$1,'Google','2026-12-21','calendar','event',true) ON CONFLICT (id) DO UPDATE SET title=EXCLUDED.title,google_calendar_id=EXCLUDED.google_calendar_id,google_event_id=EXCLUDED.google_event_id,google_read_only=EXCLUDED.google_read_only`, [user])).rejects.toThrow('sự kiện Life OS');
    expect(await scalar("SELECT title FROM public.events WHERE id='collision'")).toBe('Local');
    await db.query(`INSERT INTO public.events(id,user_id,title,date,google_calendar_id,google_event_id,google_read_only) VALUES ('source',$1,'Google','2026-12-21','calendar','source-event',true)`, [user]);
    await expect(db.query("UPDATE public.events SET google_event_id=NULL WHERE id='source'")).rejects.toThrow('nguồn');
    await db.query("DELETE FROM public.events WHERE id IN ('collision','source')");
  });

  it('excludes imported Google events and ETags from backups so they cannot be copied to another account', async () => {
    await db.query("DELETE FROM public.events WHERE id IN ('local','google')"); await db.query(`INSERT INTO public.events(id,user_id,title,date) VALUES ('local',$1,'Local','2026-12-21')`, [user]); await db.query(`INSERT INTO public.events(id,user_id,title,date,google_calendar_id,google_event_id,google_read_only,google_etag) VALUES ('google',$1,'Google','2026-12-21','calendar','event',true,'v1')`, [user]);
    const backup = await scalar('SELECT public.lifeos_export_backup()'); const data = typeof backup === 'string' ? JSON.parse(backup) : backup; expect(data.data.events.map((row: any) => row.id)).toEqual(['local']); expect(data.data.events[0]).not.toHaveProperty('google_event_id'); expect(data.data.events[0]).not.toHaveProperty('google_etag'); await db.query("DELETE FROM public.events WHERE id IN ('local','google')");
  });

  it('allows editing imported fields while keeping provenance and local ETags protected', async () => {
    await db.query(`INSERT INTO public.events(id,user_id,title,date,google_calendar_id,google_event_id,google_read_only,google_etag) VALUES ('editable',$1,'Google','2026-12-21','calendar','event',true,'v1')`, [user]);
    await db.query("UPDATE public.events SET title='Đã sửa',google_etag='v2' WHERE id='editable'"); expect(await scalar("SELECT title FROM public.events WHERE id='editable'")).toBe('Đã sửa');
    await expect(db.query("UPDATE public.events SET google_calendar_id='other' WHERE id='editable'")).rejects.toThrow('nguồn');
    await expect(db.query(`INSERT INTO public.events(id,user_id,title,date,google_etag) VALUES ('invalid',$1,'Local','2026-12-21','v1')`, [user])).rejects.toThrow('mã nguồn');
    await db.query("DELETE FROM public.events WHERE id='editable'");
  });
});

describe('phase 6 full Google Calendar sync migration', () => {
  it('restores event end dates for old databases through both phase 6 and the targeted phase 7 repair', async () => {
    await db.query(`INSERT INTO public.events(id,user_id,title,date) VALUES ('date-repair',$1,'Legacy','2026-12-21')`, [user]);
    const removeEndDate = 'ALTER TABLE public.events DROP CONSTRAINT IF EXISTS events_end_date_check; ALTER TABLE public.events DROP COLUMN IF EXISTS end_date;';
    try {
      await db.exec(removeEndDate);
      await db.exec(googleCalendarFullMigration);
      expect(await scalar("SELECT end_date::text FROM public.events WHERE id='date-repair'")).toBe('2026-12-21');
      expect(await scalar("SELECT count(*) FROM pg_constraint WHERE conrelid='public.events'::regclass AND conname='events_end_date_check'")).toBe(1);
      await db.exec(removeEndDate);
      await db.exec(googleCalendarDatesMigration);
      await db.exec(googleCalendarDatesMigration);
      expect(await scalar("SELECT end_date::text FROM public.events WHERE id='date-repair'")).toBe('2026-12-21');
      expect(await scalar("SELECT count(*) FROM pg_constraint WHERE conrelid='public.events'::regclass AND conname='events_end_date_check'")).toBe(1);
      await db.query(`INSERT INTO public.events(id,user_id,title,date,end_date,google_calendar_id,google_event_id,google_read_only,google_origin) VALUES ('holiday-repair',$1,'Holiday','2026-12-24','2026-12-25','en.vietnamese#holiday@group.v.calendar.google.com','20261224',true,'imported')`, [user]);
      expect(await scalar("SELECT end_date::text FROM public.events WHERE id='holiday-repair'")).toBe('2026-12-25');
      await expect(db.query(`INSERT INTO public.events(id,user_id,title,date,end_date) VALUES ('invalid-repair',$1,'Invalid','2026-12-24','2026-12-23')`, [user])).rejects.toThrow('events_end_date_check');
    } finally { await db.exec(googleCalendarDatesMigration); await db.query("DELETE FROM public.events WHERE id IN ('date-repair','holiday-repair','invalid-repair')"); }
  });

  it('stores calendar selections and rich event fields while preserving native provenance on disconnect', async () => {
    expect(await scalar("SELECT count(*) FROM information_schema.columns WHERE table_name='events' AND column_name IN ('location','attendees','reminders','google_origin','google_recurrence','google_conference_link','google_status','google_generated')")).toBe(8);
    expect(await scalar("SELECT count(*) FROM information_schema.columns WHERE table_name='google_calendar_connections' AND column_name='calendars'")).toBe(1);
    await db.query(`INSERT INTO public.events(id,user_id,title,date) VALUES ('lifeos-google',$1,'Tự tạo','2026-12-21')`, [user]);
    await db.query("UPDATE public.events SET google_calendar_id='secondary',google_event_id='event-2',google_read_only=true,google_origin='lifeos',location='Hà Nội',attendees='[{\"email\":\"guest@example.test\"}]'::jsonb WHERE id='lifeos-google'");
    const backup = await scalar('SELECT public.lifeos_export_backup()'); const data = typeof backup === 'string' ? JSON.parse(backup) : backup; const row = data.data.events.find((item: any) => item.id === 'lifeos-google'); expect(row).toMatchObject({ title: 'Tự tạo', location: 'Hà Nội' }); expect(row).not.toHaveProperty('google_event_id'); expect(row).not.toHaveProperty('google_origin');
    await db.query("UPDATE public.events SET google_event_id=NULL,google_calendar_id=NULL,google_origin=NULL,google_read_only=false WHERE id='lifeos-google'"); expect(await scalar("SELECT title FROM public.events WHERE id='lifeos-google'")).toBe('Tự tạo'); await db.query("DELETE FROM public.events WHERE id='lifeos-google'");
  });
});

describe('phase 9 optional transaction time', () => {
  it('adds a repeatable nullable wall-clock field without backfilling legacy dates', async () => {
    expect(await scalar("SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='transactions' AND column_name='transaction_time'")).toBe(1);
    expect(await scalar("SELECT transaction_time FROM public.transactions WHERE id='legacy-fund'")).toBeNull();
    expect(await scalar("SELECT date::text FROM public.transactions WHERE id='legacy-fund'")).toBe('2026-12-20');
  });

  it('stores editable Vietnam time and preserves it in export/import', async () => {
    await db.query(`INSERT INTO public.transactions(id,user_id,type,amount,category,date,transaction_time) VALUES ('timed',$1,'expense',50000,'Ăn uống','2026-12-21','18:42:17')`, [user]);
    expect(await scalar("SELECT transaction_time::text FROM public.transactions WHERE id='timed'")).toBe('18:42:17');
    await db.query("UPDATE public.transactions SET transaction_time='19:15:09' WHERE id='timed'");
    expect(await scalar("SELECT transaction_time::text FROM public.transactions WHERE id='timed'")).toBe('19:15:09');
    await expect(db.query("UPDATE public.transactions SET transaction_time='24:00:00' WHERE id='timed'")).rejects.toThrow('transactions_time_check');
    const backup = await scalar('SELECT public.lifeos_export_backup()'); const data = typeof backup === 'string' ? JSON.parse(backup) : backup; const row = data.data.transactions.find((item: any) => item.id === 'timed'); expect(row.transaction_time).toBe('19:15:09');
    await db.query("DELETE FROM public.transactions WHERE id='timed'");
    await db.query('SELECT public.lifeos_import_backup($1)', [JSON.stringify({ app: 'lifeos', version: 1, data: { transactions: [row] } })]);
    expect(await scalar("SELECT transaction_time::text FROM public.transactions WHERE id='timed'")).toBe('19:15:09');
    await db.query("DELETE FROM public.transactions WHERE id='timed'");
  });
});

describe('phase 1 PostgreSQL migration', () => {
  it('is repeatable and preserves legacy classifications', async () => {
    expect(await scalar("SELECT type FROM public.transactions WHERE id='legacy-fund'")).toBe('transfer');
    expect(await scalar("SELECT type FROM public.transactions WHERE id='legacy-tx'")).toBe('transfer');
    expect(await scalar("SELECT paid_amount FROM public.debts WHERE id='legacy-debt'")).toBe(100);
    expect(await scalar("SELECT count(*) FROM public.debt_payments WHERE id='legacy-debt-legacy-debt'")).toBe(1);
  });
  it('supports assignee, review and event end dates', async () => {
    await db.query(`INSERT INTO public.tasks(id,user_id,title,status,assignee,completed_at) VALUES ('task',$1,'Task','review','Lan','2026-12-20T17:30:00Z')`, [user]);
    await db.query(`INSERT INTO public.events(id,user_id,title,date,end_date,task_id) VALUES ('event',$1,'Event','2026-12-21','2026-12-22','task')`, [user]);
    expect(await scalar("SELECT assignee FROM public.tasks WHERE id='task'")).toBe('Lan');
    expect(await scalar("SELECT status FROM public.tasks WHERE id='task'")).toBe('review');
    expect(await scalar("SELECT data_type FROM information_schema.columns WHERE table_name='tasks' AND column_name='completed_at'")).toBe('timestamp with time zone');
    expect(await scalar("SELECT end_date::text FROM public.events WHERE id='event'")).toBe('2026-12-22');
    expect(await scalar("SELECT task_id FROM public.events WHERE id='event'")).toBe('task');
  });
  it('applies savings atomically, blocks overwithdrawal and is idempotent', async () => {
    await reset(); await goal();
    await db.query("SELECT public.apply_savings_movement('goal',100,'deposit',true,'2026-12-21','req1')");
    await db.query("SELECT public.apply_savings_movement('goal',100,'deposit',true,'2026-12-21','req1')");
    expect(await scalar("SELECT current FROM public.savings_goals WHERE id='goal'")).toBe(100);
    expect(await scalar("SELECT count(*) FROM public.transactions WHERE savings_movement_id='req1'")).toBe(1);
    expect(await scalar("SELECT type FROM public.transactions WHERE savings_movement_id='req1'")).toBe('transfer');
    await expect(db.query("SELECT public.apply_savings_movement('goal',101,'withdraw',true,'2026-12-21','req2')")).rejects.toThrow('Không thể rút');
    expect(await scalar("SELECT current FROM public.savings_goals WHERE id='goal'")).toBe(100);
    expect(await scalar("SELECT count(*) FROM public.savings_movements")).toBe(1);
    await db.query("SELECT public.apply_savings_movement('goal',40,'withdraw',true,'2026-12-21','req3')");
    expect(await scalar("SELECT current FROM public.savings_goals WHERE id='goal'")).toBe(60);
    expect(await scalar("SELECT count(*) FROM public.transactions WHERE type='transfer'")).toBe(2);
  });
  it('rolls back goal balance and history if the linked transaction fails', async () => {
    await reset(); await goal();
    await db.exec(`CREATE FUNCTION public.fail_transaction() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'forced failure'; END $$; CREATE TRIGGER fail_transaction BEFORE INSERT ON public.transactions FOR EACH ROW EXECUTE FUNCTION public.fail_transaction();`);
    await expect(db.query("SELECT public.apply_savings_movement('goal',50,'deposit',true,'2026-12-21','atomic')")).rejects.toThrow('forced failure');
    expect(await scalar("SELECT current FROM public.savings_goals WHERE id='goal'")).toBe(0);
    expect(await scalar("SELECT count(*) FROM public.savings_movements")).toBe(0);
    await db.exec('DROP TRIGGER fail_transaction ON public.transactions; DROP FUNCTION public.fail_transaction();');
    await db.query("SELECT public.apply_savings_movement('goal',50,'deposit',true,'2026-12-21','atomic')");
    expect(await scalar("SELECT current FROM public.savings_goals WHERE id='goal'")).toBe(50);
  });
  it('supports partial debt, undo, re-mark and no duplicate transactions', async () => {
    await reset(); await debt();
    await db.query("SELECT public.record_debt_payment('debt',30,true,'2026-12-21','pay1')");
    await db.query("SELECT public.record_debt_payment('debt',30,true,'2026-12-21','pay1')");
    expect(await scalar("SELECT paid_amount FROM public.debts WHERE id='debt'")).toBe(30);
    expect(await scalar("SELECT count(*) FROM public.transactions")).toBe(1);
    await db.query("SELECT public.record_debt_payment('debt',70,true,'2026-12-21','pay2')");
    expect(await scalar("SELECT completed FROM public.debts WHERE id='debt'")).toBe(true);
    await db.query("SELECT public.undo_debt_payment('debt')");
    expect(await scalar("SELECT paid_amount FROM public.debts WHERE id='debt'")).toBe(30);
    expect(await scalar("SELECT completed FROM public.debts WHERE id='debt'")).toBe(false);
    expect(await scalar("SELECT count(*) FROM public.transactions")).toBe(1);
    await db.query("SELECT public.record_debt_payment('debt',70,true,'2026-12-21','pay3')");
    expect(await scalar("SELECT count(*) FROM public.transactions")).toBe(2);
    await db.query("SELECT public.delete_debt_record('debt')");
    expect(await scalar("SELECT count(*) FROM public.transactions")).toBe(0);
  });
  it('rolls back debt status and history if its linked transfer fails', async () => {
    await reset(); await debt();
    await db.exec(`CREATE FUNCTION public.fail_transaction() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'forced failure'; END $$; CREATE TRIGGER fail_transaction BEFORE INSERT ON public.transactions FOR EACH ROW EXECUTE FUNCTION public.fail_transaction();`);
    await expect(db.query("SELECT public.record_debt_payment('debt',100,true,'2026-12-21','atomic-debt')")).rejects.toThrow('forced failure');
    expect(await scalar("SELECT completed FROM public.debts WHERE id='debt'")).toBe(false);
    expect(await scalar("SELECT paid_amount FROM public.debts WHERE id='debt'")).toBe(0);
    expect(await scalar('SELECT count(*) FROM public.debt_payments')).toBe(0);
    await db.exec('DROP TRIGGER fail_transaction ON public.transactions; DROP FUNCTION public.fail_transaction();');
  });
  it('reuses an old auto transaction when an undone debt is marked again', async () => {
    await reset(); await debt();
    await db.query(`INSERT INTO public.transactions(id,user_id,type,amount,category,description,date,tags) VALUES ('old',$1,'transfer',100,'Khác','Thanh toán nợ: debt','2026-12-20',ARRAY['debt'])`, [user]);
    await db.query("SELECT public.record_debt_payment('debt',100,true,'2026-12-21','new-payment')");
    expect(await scalar("SELECT count(*) FROM public.transactions WHERE user_id=$1", [user])).toBe(1);
    expect(await scalar("SELECT debt_payment_id FROM public.transactions WHERE id='old'")).toBe('new-payment');
    expect(await scalar("SELECT completed FROM public.debts WHERE id='debt'")).toBe(true);
    await db.query("SELECT public.undo_debt_payment('debt')");
    expect(await scalar("SELECT count(*) FROM public.transactions WHERE user_id=$1", [user])).toBe(0);
  });
  it('does not allow manually linking a transaction to a savings movement', async () => {
    await reset(); await goal();
    await db.query("SELECT public.apply_savings_movement('goal',25,'deposit',false,'2026-12-21','manual')");
    await expect(db.query(`INSERT INTO public.transactions(id,user_id,type,amount,category,date,savings_movement_id) VALUES ('manual-tx',$1,'transfer',25,'Tiết kiệm','2026-12-21','manual')`, [user])).rejects.toThrow('liên kết');
    expect(await scalar('SELECT count(*) FROM public.transactions')).toBe(0);
  });
  it('rejects cross-user access and protects linked transactions', async () => {
    await reset(); await goal();
    await db.query("SELECT public.apply_savings_movement('goal',100,'deposit',true,'2026-12-21','req1')");
    await expect(db.query("UPDATE public.transactions SET amount=101 WHERE savings_movement_id='req1'")).rejects.toThrow('liên kết');
    await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [other]);
    await expect(db.query("SELECT public.apply_savings_movement('goal',10,'deposit',true,'2026-12-21','foreign')")).rejects.toThrow('Không tìm thấy');
    await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [user]);
  });
  it('allows direct debt edits without evaluating savings-only columns', async () => {
    await reset(); await goal(); await debt();
    // Regression: the shared balance trigger used to crash debt UPDATEs with
    // 42703 'record "new" has no field "current"' because AND did not short-circuit.
    await db.query("UPDATE public.debts SET amount = 700, person = 'Nam' WHERE id = 'debt'");
    expect(await scalar("SELECT amount FROM public.debts WHERE id = 'debt'")).toBe(700);
    await expect(db.query("UPDATE public.debts SET paid_amount = 50 WHERE id = 'debt'")).rejects.toThrow('Vui lòng ghi nhận hoặc hoàn tác thanh toán qua khoản nợ.');
    await expect(db.query("UPDATE public.savings_goals SET current = 10 WHERE id = 'goal'")).rejects.toThrow('Vui lòng nạp hoặc rút qua quỹ để cập nhật số dư.');
  });
});

describe('phase 8 finance investments', () => {
  it('adds interest fields, preserves legacy market data and supports precise crypto values', async () => {
    expect(await scalar("SELECT count(*) FROM information_schema.columns WHERE table_name='investments' AND column_name IN ('principal','annual_rate','start_date','maturity_date','term_months','interest_received','institution')")).toBe(7);
    expect(await scalar("SELECT buy_price FROM public.investments WHERE id='legacy-investment'")).toBe(10);
    expect(await scalar("SELECT current_price FROM public.investments WHERE id='legacy-investment'")).toBe(12);
    expect(await scalar("SELECT numeric_scale FROM information_schema.columns WHERE table_name='investments' AND column_name='quantity'")).toBe(8);
    await db.query(`INSERT INTO public.investments(id,user_id,name,type,quantity,buy_price,current_price) VALUES ('precise',$1,'Token','crypto',0.00000001,0.00000012,0.00000015)`, [user]);
    expect(await scalar("SELECT current_price FROM public.investments WHERE id='precise'")).toBe(0.00000015);
  });

  it('normalizes interest assets and rejects invalid deposits or mismatched canonical values', async () => {
    await db.query(`INSERT INTO public.investments(id,user_id,name,type,principal,annual_rate,start_date,maturity_date,term_months,institution) VALUES ('deposit-test',$1,'Sổ','deposit',1000000,5.5,'2026-01-31','2026-07-31',6,'Ngân hàng')`, [user]);
    expect(await scalar("SELECT quantity FROM public.investments WHERE id='deposit-test'")).toBe(1);
    expect(await scalar("SELECT buy_price FROM public.investments WHERE id='deposit-test'")).toBe(1000000);
    expect(await scalar("SELECT current_price FROM public.investments WHERE id='deposit-test'")).toBe(1000000);
    expect(await scalar("SELECT interest_received FROM public.investments WHERE id='deposit-test'")).toBe(0);
    await expect(db.query(`INSERT INTO public.investments(id,user_id,name,type,principal,annual_rate,start_date,maturity_date) VALUES ('invalid-deposit',$1,'Sổ','deposit',100,5,'2026-02-01','2026-01-01')`, [user])).rejects.toThrow('investments_interest_dates_check');
    await expect(db.query(`INSERT INTO public.investments(id,user_id,name,type,principal,annual_rate,start_date,maturity_date) VALUES ('invalid-rate',$1,'Sổ','deposit',100,101,'2026-01-01','2026-02-01')`, [user])).rejects.toThrow('investments_annual_rate_check');
    await expect(db.query(`INSERT INTO public.investments(id,user_id,name,type,quantity,buy_price,current_price,principal) VALUES ('invalid-canonical',$1,'Lãi','bank_interest',2,100,100,100)`, [user])).rejects.toThrow('investments_canonical_interest_check');
  });

  it('round-trips interest fields through the user-scoped backup RPC', async () => {
    await db.query(`INSERT INTO public.investments(id,user_id,name,type,principal,annual_rate,start_date,maturity_date,interest_received,institution) VALUES ('backup-interest',$1,'Lãi','bank_interest',500000,4.5,'2026-01-01','2026-12-31',12500,'Ngân hàng')`, [user]);
    const backup = await scalar('SELECT public.lifeos_export_backup()') as any;
    const row = backup.data.investments.find((item: any) => item.id === 'backup-interest');
    expect(row).toMatchObject({ principal: 500000, annual_rate: 4.5, start_date: '2026-01-01', maturity_date: '2026-12-31', interest_received: 12500, institution: 'Ngân hàng' });
    await db.query("DELETE FROM public.investments WHERE id='backup-interest'");
    const restored = await scalar('SELECT public.lifeos_import_backup($1::jsonb,false)', [JSON.stringify({ app: 'lifeos', version: 1, data: { investments: [row] } })]) as any;
    expect(restored.totalInserted).toBe(1);
    expect(await scalar("SELECT interest_received FROM public.investments WHERE id='backup-interest'")).toBe(12500);
  });
});

async function resetBackup() {
  await db.exec('TRUNCATE public.transactions, public.debt_payments, public.savings_movements, public.debts, public.savings_goals, public.budgets, public.investments, public.tasks, public.events, public.goals, public.habits, public.notes, public.journal, public.notifications, public.activities, public.profiles RESTART IDENTITY CASCADE;');
  await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [user]);
}

async function importBackup(data: Record<string, unknown>, profile?: Record<string, unknown>, restore = false) {
  const backup = { app: 'lifeos', version: 1, data, ...(profile ? { profile } : {}) };
  return scalar('SELECT public.lifeos_import_backup($1::jsonb,$2)', [JSON.stringify(backup), restore]);
}

const note = (id: string, title = id) => ({ id, title, content: 'Nội dung' });

describe('phase 2 PostgreSQL backup', () => {
  it('exports only the authenticated user, all history and no owner identifiers', async () => {
    await resetBackup();
    await db.query(`INSERT INTO public.notes(id,user_id,title,created_at) SELECT 'old-' || i,$1,'Old','2020-01-01' FROM generate_series(1,1001) i`, [user]);
    await db.query(`INSERT INTO public.notes(id,user_id,title) VALUES ('foreign',$1,'Private')`, [other]);
    await db.query(`INSERT INTO public.profiles(id,full_name,avatar) VALUES ($1,'Lan',2)`, [user]);
    const exported = await scalar('SELECT public.lifeos_export_backup()') as any;
    expect(exported.app).toBe('lifeos'); expect(exported.version).toBe(1);
    expect(exported.data.notes).toHaveLength(1001);
    expect(exported.data.notes.some((n: any) => n.id === 'foreign')).toBe(false);
    expect(exported.data.notes.every((n: any) => n.user_id === undefined)).toBe(true);
    expect(exported.profile).toMatchObject({ full_name: 'Lan', avatar: 2 });
    expect(exported.profile.email).toBeUndefined();
    expect(await scalar("SELECT has_function_privilege('authenticated','public.lifeos_backup_table(text,uuid)','EXECUTE')")).toBe(false);
    expect(await scalar("SELECT has_function_privilege('authenticated','public.lifeos_export_backup()','EXECUTE')")).toBe(true);
    expect(await scalar("SELECT has_function_privilege('authenticated','public.lifeos_import_backup(jsonb,boolean)','EXECUTE')")).toBe(true);
  });

  it('imports linked finance data in dependency order and is idempotent without overwriting', async () => {
    await resetBackup();
    const data = {
      transactions: [{ id: 'tx', type: 'transfer', amount: 25, category: 'Tiết kiệm', date: '2026-12-21', savings_movement_id: 'movement', transfer_direction: 'deposit' }],
      savings_movements: [{ id: 'movement', goal_id: 'goal', direction: 'deposit', amount: 25, date: '2026-12-21' }],
      savings_goals: [{ id: 'goal', name: 'Quỹ', target: 1000, current: 25 }],
      notes: [note('n1')],
    };
    const first = await importBackup(data) as any;
    expect(first).toMatchObject({ totalInserted: 4, totalSkipped: 0, profileRestored: false });
    await db.query("UPDATE public.notes SET title='Đã sửa' WHERE id='n1'");
    const second = await importBackup({ ...data, notes: [note('n1', 'Không ghi đè')] }) as any;
    expect(second).toMatchObject({ totalInserted: 0, totalSkipped: 4 });
    expect(await scalar("SELECT title FROM public.notes WHERE id='n1'")).toBe('Đã sửa');
    expect(await scalar("SELECT current FROM public.savings_goals WHERE id='goal'")).toBe(25);
    expect(await scalar('SELECT count(*) FROM public.transactions')).toBe(1);
  });

  it('round-trips all 15 tables including arrays, JSON and linked debt transfers', async () => {
    await resetBackup();
    const data = {
      savings_goals: [{ id: 'g', name: 'Quỹ', target: 1000, current: 10 }],
      debts: [{ id: 'd', type: 'owe', amount: 100, person: 'Lan', completed: false, paid_amount: 20 }],
      savings_movements: [{ id: 'sm', goal_id: 'g', direction: 'deposit', amount: 10, date: '2026-12-21' }],
      debt_payments: [{ id: 'dp', debt_id: 'd', amount: 20, date: '2026-12-21' }],
      transactions: [{ id: 'ts', type: 'transfer', amount: 10, category: 'Tiết kiệm', date: '2026-12-21', savings_movement_id: 'sm', transfer_direction: 'deposit' }, { id: 'td', type: 'transfer', amount: 20, category: 'Nợ', date: '2026-12-21', debt_payment_id: 'dp', transfer_direction: 'debt_payment' }, { id: 'ti', type: 'income', amount: 5, category: 'Lương', date: '2026-12-21', tags: ['x'] }],
      budgets: [{ id: 'b', name: 'Ăn', category: 'Ăn', limit: 100, period: 'month', start_date: '2026-12-01' }],
      investments: [{ id: 'i', name: 'VNM', type: 'stock', quantity: 2, buy_price: 10, current_price: 12 }],
      tasks: [{ id: 'task', title: 'Công việc', status: 'review', assignee: 'Lan', subtasks: [{ id: 's', title: 'Bước', completed: false }] }],
      events: [{ id: 'e', title: 'Sự kiện', date: '2026-12-21', end_date: '2026-12-22', start_time: '09:00', end_time: '10:00' }],
      goals: [{ id: 'goal', title: 'Mục tiêu', milestones: [{ id: 'm', title: 'Mốc', completed: false }] }],
      habits: [{ id: 'h', name: 'Đọc', frequency: 'daily', streak: 1, completed_dates: ['2026-12-21'] }],
      notes: [note('n')], journal: [{ id: 'j', date: '2026-12-21', content: 'Nội dung', mood: 4, images: ['image'], is_private: true }],
      notifications: [{ id: 'nf', title: 'Thông báo', type: 'info', read: false }], activities: [{ id: 'a', name: 'Chạy', target: 5, logs: [{ date: '2026-12-21', value: 5 }] }],
    };
    const first = await importBackup(data) as any;
    expect(first.totalInserted).toBe(17);
    const exported = await scalar('SELECT public.lifeos_export_backup()') as any;
    expect(Object.keys(exported.data)).toHaveLength(15);
    expect(exported.data.transactions.find((row: any) => row.id === 'ti').tags).toEqual(['x']);
    expect(exported.data.tasks[0].subtasks[0].title).toBe('Bước');
    expect(exported.data.budgets[0].limit).toBe(100);
    await resetBackup();
    const restored = await scalar('SELECT public.lifeos_import_backup($1::jsonb,false)', [JSON.stringify(exported)]) as any;
    expect(restored.totalInserted).toBe(17);
  });

  it('rolls back every table when a later row fails and ignores spoofed ownership', async () => {
    await resetBackup();
    await expect(importBackup({ savings_goals: [{ id: 'goal', name: 'Quỹ', target: 1000, current: 0, user_id: other }], notes: [{ id: 'bad' }] })).rejects.toThrow('title');
    expect(await scalar("SELECT count(*) FROM public.savings_goals WHERE id='goal'")).toBe(0);
    expect(await scalar("SELECT count(*) FROM public.notes WHERE id='bad'")).toBe(0);
    const result = await importBackup({ notes: [{ ...note('owned'), user_id: other }] }) as any;
    expect(result.totalInserted).toBe(1);
    expect(await scalar("SELECT user_id FROM public.notes WHERE id='owned'")).toBe(user);
  });

  it('rejects foreign IDs and links without exposing or modifying another account', async () => {
    await resetBackup();
    await db.query(`INSERT INTO public.notes(id,user_id,title) VALUES ('foreign',$1,'Private')`, [other]);
    await db.query(`INSERT INTO public.savings_goals(id,user_id,name,target,current) VALUES ('foreign-goal',$1,'Private',1000,0)`, [other]);
    await expect(importBackup({ notes: [note('foreign')] })).rejects.toThrow('được sử dụng');
    await expect(importBackup({ savings_movements: [{ id: 'movement', goal_id: 'foreign-goal', direction: 'deposit', amount: 1, date: '2026-12-21' }] })).rejects.toThrow('thuộc tài khoản hiện tại');
    expect(await scalar("SELECT title FROM public.notes WHERE id='foreign'")).toBe('Private');
    expect(await scalar('SELECT count(*) FROM public.savings_movements')).toBe(0);
  });

  it('restores profile only when requested and merges supplied settings', async () => {
    await resetBackup();
    await db.query(`INSERT INTO public.profiles(id,full_name,avatar,notifications,settings) VALUES ($1,'Original',2,'{"email":true,"push":true,"reminders":true}','{"theme":"dark","language":"vi","currency":"VND","fiscalYearStart":1}')`, [user]);
    const profile = { full_name: 'Lan', notifications: { push: false }, settings: { currency: 'USD' }, email: 'private@example.test' };
    const skipped = await importBackup({}, profile, false) as any;
    expect(skipped.profileRestored).toBe(false);
    expect(await scalar('SELECT full_name FROM public.profiles WHERE id=$1', [user])).toBe('Original');
    const restored = await importBackup({}, profile, true) as any;
    expect(restored.profileRestored).toBe(true);
    const saved = await scalar('SELECT to_jsonb(p) FROM public.profiles p WHERE id=$1', [user]) as any;
    expect(saved).toMatchObject({ full_name: 'Lan', avatar: 2, notifications: { email: true, push: false }, settings: { theme: 'dark', currency: 'USD' } });
    expect(saved.email).toBeUndefined();
  });

  it('round-trips AI preferences, strips unknown settings and validates restored model options', async () => {
    await resetBackup();
    const ai = { model: 'gemini-3.8-flash', tone: 'professional', responseLength: 'detailed', language: 'en', thinking: 'medium', askQuestions: false, useSteps: true, customInstructions: 'Ưu tiên ví dụ bằng VND.' };
    await db.query(`INSERT INTO public.profiles(id,full_name,settings) VALUES ($1,'Lan',$2::jsonb)`, [user, JSON.stringify({ theme: 'dark', currency: 'VND', ai })]);
    const exported = await scalar('SELECT public.lifeos_export_backup()') as any;
    expect(exported.profile.settings.ai).toEqual(ai);
    await resetBackup();
    const restored = await importBackup({}, { settings: { ai: { ...ai, api_key: 'do-not-restore' } } }, true) as any;
    expect(restored.profileRestored).toBe(true);
    const saved = await scalar('SELECT settings FROM public.profiles WHERE id=$1', [user]) as any;
    expect(saved.ai).toEqual(ai);
    expect(JSON.stringify(saved)).not.toContain('do-not-restore');
    await expect(importBackup({}, { settings: { ai: { ...ai, thinking: 'minimal' } } }, true)).rejects.toThrow('suy luận');
    await expect(importBackup({}, { settings: { ai: { ...ai, model: 'https://example.test' } } }, true)).rejects.toThrow(/model/i);
    await expect(importBackup({}, { settings: { ai: { ...ai, customInstructions: 'x'.repeat(1001) } } }, true)).rejects.toThrow(/hướng dẫn/i);
  });

  it('does not export or import AI read/write consent, or overwrite existing consent', async () => {
    await resetBackup();
    const profile = { settings: { theme: 'dark', aiDataAccess: 'all_including_locked', aiWriteAccess: { finance: true, journal: true } } };
    await importBackup({}, profile, true);
    let saved = await scalar('SELECT settings FROM public.profiles WHERE id=$1', [user]) as any;
    expect(saved.aiDataAccess).toBeUndefined(); expect(saved.aiWriteAccess).toBeUndefined();
    await db.query(`UPDATE public.profiles SET settings = settings || '{"aiDataAccess":"all","aiWriteAccess":{"finance":false,"journal":false}}'::jsonb WHERE id=$1`, [user]);
    const exported = await scalar('SELECT public.lifeos_export_backup()') as any;
    expect(exported.profile.settings.aiDataAccess).toBeUndefined(); expect(exported.profile.settings.aiWriteAccess).toBeUndefined();
    await importBackup({}, profile, true);
    saved = await scalar('SELECT settings FROM public.profiles WHERE id=$1', [user]) as any;
    expect(saved.aiDataAccess).toBe('all'); expect(saved.aiWriteAccess).toEqual({ finance: false, journal: false });
  });

  it('rejects unauthenticated export and import', async () => {
    await resetBackup();
    await db.query("SELECT set_config('request.jwt.claim.sub','',false)");
    await expect(db.query('SELECT public.lifeos_export_backup()')).rejects.toThrow('đăng nhập');
    await expect(importBackup({ notes: [note('n')] })).rejects.toThrow('đăng nhập');
    await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [user]);
  });
});

describe('phase 11 weekly reviews', () => {
  it('creates an owner-only weekly_reviews table keyed by one row per user per week', async () => {
    expect(await scalar("SELECT count(*) FROM information_schema.tables WHERE table_name='weekly_reviews'")).toBe(1);
    expect(await scalar("SELECT count(*) FROM information_schema.columns WHERE table_name='weekly_reviews' AND column_name IN ('week_start','week_end','stats','digest')")).toBe(4);
    expect(await scalar("SELECT relrowsecurity FROM pg_class WHERE oid='public.weekly_reviews'::regclass")).toBe(true);
    expect(await scalar("SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='weekly_reviews' AND qual LIKE '%auth.uid()%user_id%'")).toBe(1);
    expect(await scalar("SELECT count(*) FROM pg_indexes WHERE tablename='weekly_reviews' AND indexname='idx_weekly_reviews_user_week'")).toBe(1);
  });

  it('keeps one row per owner and week and never shows another user their review', async () => {
    try {
      await db.query("INSERT INTO public.weekly_reviews(id,user_id,week_start,week_end,stats,digest) VALUES ('wr-1',$1,'2026-12-21','2026-12-27','{\"tasksDone\":3}'::jsonb,'Bản tổng kết')", [user]);
      await db.query("INSERT INTO public.weekly_reviews(id,user_id,week_start,week_end,stats,digest) VALUES ('wr-2',$1,'2026-12-21','2026-12-27','{\"tasksDone\":9}'::jsonb,'Của người khác')", [other]);
      await expect(db.query("INSERT INTO public.weekly_reviews(id,user_id,week_start,week_end) VALUES ('wr-3',$1,'2026-12-21','2026-12-27')", [user])).rejects.toThrow();
      await db.exec('SET ROLE authenticated');
      await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [user]);
      expect(await scalar('SELECT count(*) FROM public.weekly_reviews')).toBe(1);
      expect(await scalar('SELECT digest FROM public.weekly_reviews')).toBe('Bản tổng kết');
      expect(await scalar("SELECT stats->>'tasksDone' FROM public.weekly_reviews")).toBe(3);
      await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [other]);
      expect(await scalar('SELECT count(*) FROM public.weekly_reviews')).toBe(1);
      expect(await scalar('SELECT digest FROM public.weekly_reviews')).toBe('Của người khác');
    } finally {
      await db.exec('RESET ROLE');
      await db.query('DELETE FROM public.weekly_reviews');
      await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [user]);
    }
  });
});
