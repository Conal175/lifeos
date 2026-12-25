-- =====================================================
-- LIFE OS - SUPABASE DATABASE SCHEMA
-- =====================================================
-- Hướng dẫn: Copy toàn bộ nội dung này và chạy trong 
-- Supabase SQL Editor (SQL Editor > New Query > Run)
-- =====================================================

-- 1. Fresh setup: run this file, then supabase/migrations/20261221000000_phase1_reliability.sql
--    and supabase/migrations/20261221010000_phase2_backup.sql, in that order.
--    The optional 20261221020000_phase3_ai_event_links.sql adds task_id on older databases.
--    Run 20261221030000_phase4_google_calendar.sql for Google Calendar on existing databases.
--    Run 20261221070000_phase8_finance_investments.sql for interest-bearing investments on existing databases.
-- Existing databases: run only the migrations not yet applied (they are safe to repeat).

-- =====================================================
-- PROFILES TABLE (User settings & preferences)
-- =====================================================
CREATE TABLE IF NOT EXISTS profiles (
  id UUID REFERENCES auth.users(id) ON DELETE CASCADE PRIMARY KEY,
  full_name TEXT,
  avatar INTEGER DEFAULT 0,
  notifications JSONB DEFAULT '{"email": true, "push": true, "reminders": true}'::jsonb,
  settings JSONB DEFAULT '{"theme": "light", "language": "vi", "currency": "VND", "fiscalYearStart": 1}'::jsonb,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Enable RLS
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;

-- Policies
CREATE POLICY "Users can view own profile" ON profiles FOR SELECT USING (auth.uid() = id);
CREATE POLICY "Users can update own profile" ON profiles FOR UPDATE USING (auth.uid() = id);
CREATE POLICY "Users can insert own profile" ON profiles FOR INSERT WITH CHECK (auth.uid() = id);

-- Auto-create profile on signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name)
  VALUES (NEW.id, NEW.raw_user_meta_data->>'full_name');
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE OR REPLACE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- =====================================================
-- TRANSACTIONS TABLE
-- =====================================================
CREATE TABLE IF NOT EXISTS transactions (
  id TEXT PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('income', 'expense', 'transfer')),
  amount DECIMAL(15,2) NOT NULL,
  category TEXT NOT NULL,
  description TEXT,
  date DATE NOT NULL,
  transaction_time TIME(0) WITHOUT TIME ZONE CONSTRAINT transactions_time_check CHECK (transaction_time IS NULL OR transaction_time <= TIME '23:59:59'),
  tags TEXT[] DEFAULT '{}',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE transactions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can CRUD own transactions" ON transactions
  FOR ALL USING (auth.uid() = user_id);

CREATE INDEX idx_transactions_user_date ON transactions(user_id, date DESC);

-- =====================================================
-- BUDGETS TABLE
-- =====================================================
CREATE TABLE IF NOT EXISTS budgets (
  id TEXT PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  "limit" DECIMAL(15,2) NOT NULL,
  spent DECIMAL(15,2) DEFAULT 0,
  period TEXT NOT NULL CHECK (period IN ('week', 'month')),
  start_date DATE NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE budgets ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can CRUD own budgets" ON budgets
  FOR ALL USING (auth.uid() = user_id);

-- =====================================================
-- DEBTS TABLE
-- =====================================================
CREATE TABLE IF NOT EXISTS debts (
  id TEXT PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('owe', 'owed')),
  amount DECIMAL(15,2) NOT NULL,
  person TEXT NOT NULL,
  description TEXT,
  due_date DATE,
  completed BOOLEAN DEFAULT FALSE,
  paid_amount DECIMAL(15,2) DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE debts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can CRUD own debts" ON debts
  FOR ALL USING (auth.uid() = user_id);

-- =====================================================
-- INVESTMENTS TABLE
-- =====================================================
CREATE TABLE IF NOT EXISTS investments (
  id TEXT PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  quantity NUMERIC(20,8) NOT NULL,
  buy_price NUMERIC(20,8) NOT NULL,
  current_price NUMERIC(20,8) NOT NULL,
  principal NUMERIC(18,2),
  annual_rate NUMERIC(6,3),
  start_date DATE,
  maturity_date DATE,
  term_months INTEGER,
  interest_received NUMERIC(18,2) DEFAULT 0,
  institution TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE investments ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can CRUD own investments" ON investments
  FOR ALL USING (auth.uid() = user_id);

-- =====================================================
-- SAVINGS GOALS TABLE
-- =====================================================
CREATE TABLE IF NOT EXISTS savings_goals (
  id TEXT PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  name TEXT NOT NULL,
  icon TEXT,
  color TEXT,
  target DECIMAL(15,2) NOT NULL,
  current DECIMAL(15,2) DEFAULT 0,
  deadline DATE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE savings_goals ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can CRUD own savings_goals" ON savings_goals
  FOR ALL USING (auth.uid() = user_id);

-- =====================================================
-- TASKS TABLE
-- =====================================================
CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  priority TEXT CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
  status TEXT CHECK (status IN ('todo', 'in_progress', 'review', 'done')) DEFAULT 'todo',
  assignee TEXT,
  category TEXT,
  due_date DATE,
  estimated_hours DECIMAL(5,2),
  completed BOOLEAN DEFAULT FALSE,
  completed_at TIMESTAMPTZ,
  subtasks JSONB DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE tasks ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can CRUD own tasks" ON tasks
  FOR ALL USING (auth.uid() = user_id);

CREATE INDEX idx_tasks_user_status ON tasks(user_id, status);

-- =====================================================
-- EVENTS TABLE
-- =====================================================
CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  date DATE NOT NULL,
  end_date DATE,
  start_time TIME,
  end_time TIME,
  color TEXT,
  recurring TEXT,
  task_id TEXT,
  google_calendar_id TEXT,
  google_event_id TEXT,
  google_html_link TEXT,
  google_read_only BOOLEAN NOT NULL DEFAULT false,
  google_etag TEXT,
  location TEXT,
  attendees JSONB NOT NULL DEFAULT '[]'::jsonb,
  reminders JSONB,
  transparency TEXT,
  visibility TEXT,
  guests_can_invite_others BOOLEAN,
  guests_can_modify BOOLEAN,
  guests_can_see_other_guests BOOLEAN,
  attachments JSONB NOT NULL DEFAULT '[]'::jsonb,
  google_origin TEXT,
  google_calendar_name TEXT,
  google_access_role TEXT,
  google_recurring_event_id TEXT,
  google_recurrence JSONB,
  google_original_start TEXT,
  google_event_type TEXT,
  google_color_id TEXT,
  google_conference_link TEXT,
  google_data JSONB,
  google_status TEXT,
  google_generated BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE events ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can CRUD own events" ON events
  FOR ALL USING (auth.uid() = user_id);

CREATE INDEX idx_events_user_date ON events(user_id, date);
CREATE INDEX idx_events_google_user_calendar ON events(user_id, google_calendar_id, google_event_id);
CREATE UNIQUE INDEX idx_events_google_identity ON events(user_id, google_calendar_id, google_event_id) WHERE google_event_id IS NOT NULL;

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
CREATE TRIGGER lifeos_guard_google_event_metadata BEFORE INSERT OR UPDATE ON events FOR EACH ROW EXECUTE FUNCTION public.lifeos_guard_google_event_metadata();

CREATE TABLE IF NOT EXISTS google_calendar_connections (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  google_email TEXT NOT NULL,
  calendar_id TEXT NOT NULL,
  calendar_name TEXT,
  time_zone TEXT,
  granted_scopes TEXT,
  calendars JSONB NOT NULL DEFAULT '[]'::jsonb,
  access_token_cipher TEXT NOT NULL,
  refresh_token_cipher TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  last_synced_at TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE google_calendar_connections ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can manage own Google Calendar connection" ON google_calendar_connections FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
REVOKE ALL ON google_calendar_connections FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON google_calendar_connections TO authenticated;

-- =====================================================
-- GOALS TABLE
-- =====================================================
CREATE TABLE IF NOT EXISTS goals (
  id TEXT PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  title TEXT NOT NULL,
  category TEXT,
  deadline DATE,
  milestones JSONB DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE goals ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can CRUD own goals" ON goals
  FOR ALL USING (auth.uid() = user_id);

-- =====================================================
-- HABITS TABLE
-- =====================================================
CREATE TABLE IF NOT EXISTS habits (
  id TEXT PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  name TEXT NOT NULL,
  icon TEXT,
  color TEXT,
  frequency TEXT CHECK (frequency IN ('daily', 'weekly')) DEFAULT 'daily',
  streak INTEGER DEFAULT 0,
  completed_dates TEXT[] DEFAULT '{}',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE habits ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can CRUD own habits" ON habits
  FOR ALL USING (auth.uid() = user_id);

-- =====================================================
-- NOTES TABLE
-- =====================================================
CREATE TABLE IF NOT EXISTS notes (
  id TEXT PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  title TEXT NOT NULL,
  content TEXT,
  color TEXT,
  pinned BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE notes ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can CRUD own notes" ON notes
  FOR ALL USING (auth.uid() = user_id);

-- =====================================================
-- JOURNAL TABLE
-- =====================================================
CREATE TABLE IF NOT EXISTS journal (
  id TEXT PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  date DATE NOT NULL,
  content TEXT,
  mood INTEGER CHECK (mood >= 1 AND mood <= 5),
  weight DECIMAL(5,2),
  sleep_hours DECIMAL(4,2),
  completed_habits TEXT[] DEFAULT '{}',
  images TEXT[] DEFAULT '{}',
  audio_url TEXT,
  is_private BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE journal ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can CRUD own journal" ON journal
  FOR ALL USING (auth.uid() = user_id);

CREATE INDEX idx_journal_user_date ON journal(user_id, date DESC);

-- ============================================================
-- WEEKLY REVIEWS TABLE (AI weekly digest, one row per user per week)
-- ============================================================
CREATE TABLE IF NOT EXISTS weekly_reviews (
  id TEXT PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  week_start DATE NOT NULL,
  week_end DATE NOT NULL,
  stats JSONB NOT NULL DEFAULT '{}'::jsonb,
  digest TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (user_id, week_start)
);

ALTER TABLE weekly_reviews ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can CRUD own weekly reviews" ON weekly_reviews
  FOR ALL USING (auth.uid() = user_id);

CREATE INDEX idx_weekly_reviews_user_week ON weekly_reviews(user_id, week_start DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON weekly_reviews TO authenticated;

-- =====================================================
-- NOTIFICATIONS TABLE
-- =====================================================
CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  type TEXT CHECK (type IN ('info', 'success', 'warning', 'error')) DEFAULT 'info',
  title TEXT NOT NULL,
  message TEXT,
  read BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can CRUD own notifications" ON notifications
  FOR ALL USING (auth.uid() = user_id);

-- =====================================================
-- ACTIVITIES TABLE
-- =====================================================
CREATE TABLE IF NOT EXISTS activities (
  id TEXT PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  name TEXT NOT NULL,
  icon TEXT,
  color TEXT,
  unit TEXT,
  target DECIMAL(10,2),
  logs JSONB DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE activities ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can CRUD own activities" ON activities
  FOR ALL USING (auth.uid() = user_id);

-- =====================================================
-- HELPER FUNCTIONS
-- =====================================================

-- Function to update 'updated_at' timestamp
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Apply to profiles
CREATE TRIGGER update_profiles_updated_at
  BEFORE UPDATE ON profiles
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- Apply to notes
CREATE TRIGGER update_notes_updated_at
  BEFORE UPDATE ON notes
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- =====================================================
-- DONE! Your database is ready.
-- =====================================================
