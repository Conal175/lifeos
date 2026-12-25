-- Phase 11: weekly reviews — one stored AI digest + aggregate stats per user per week.
-- Idempotent: safe to run multiple times and on databases created from supabase-schema.sql.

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

DROP POLICY IF EXISTS "Users can CRUD own weekly reviews" ON weekly_reviews;
CREATE POLICY "Users can CRUD own weekly reviews" ON weekly_reviews
  FOR ALL USING (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_weekly_reviews_user_week ON weekly_reviews(user_id, week_start DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON weekly_reviews TO authenticated;
