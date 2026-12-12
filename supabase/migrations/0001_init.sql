CREATE TABLE IF NOT EXISTS public.student_progress (
  matricula TEXT PRIMARY KEY,
  completed_codes JSONB NOT NULL DEFAULT '[]'::jsonb,
  planned_codes JSONB NOT NULL DEFAULT '[]'::jsonb,
  planner_state JSONB NOT NULL DEFAULT '{}'::jsonb,
  electives JSONB NOT NULL DEFAULT '[]'::jsonb,
  partial_internship_hours INTEGER NOT NULL DEFAULT 0,
  extension_hours INTEGER NOT NULL DEFAULT 0,
  last_login TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.student_progress TO anon, authenticated;

ALTER TABLE public.student_progress ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'student_progress'
      AND policyname = 'Acesso publico por matricula'
  ) THEN
    CREATE POLICY "Acesso publico por matricula"
      ON public.student_progress
      FOR ALL
      TO anon, authenticated
      USING (true)
      WITH CHECK (true);
  END IF;
END $$;
