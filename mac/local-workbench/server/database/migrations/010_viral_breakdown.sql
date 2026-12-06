-- 010 爆款拆解：作品库 + 拆解卡
-- 输入两种：视频文件（抽音频转写）或直接粘贴文案

CREATE TABLE IF NOT EXISTS viral_works (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title varchar(300) NOT NULL DEFAULT '',
  platform varchar(20) NOT NULL DEFAULT '',
  source_type varchar(20) NOT NULL DEFAULT 'text',
  account_id uuid REFERENCES accounts(id) ON DELETE SET NULL,
  file_path text,
  transcript text NOT NULL DEFAULT '',
  metrics jsonb NOT NULL DEFAULT '{}'::jsonb,
  status varchar(20) NOT NULL DEFAULT 'pending',
  progress varchar(200) NOT NULL DEFAULT '',
  error text,
  _created_at timestamptz NOT NULL DEFAULT now(),
  _updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS viral_breakdowns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  work_id uuid NOT NULL REFERENCES viral_works(id) ON DELETE CASCADE,
  hook_type varchar(50) NOT NULL DEFAULT '',
  hook_text text NOT NULL DEFAULT '',
  hook_why text NOT NULL DEFAULT '',
  structure jsonb NOT NULL DEFAULT '[]'::jsonb,
  pain_points jsonb NOT NULL DEFAULT '[]'::jsonb,
  evidence jsonb NOT NULL DEFAULT '[]'::jsonb,
  emotions jsonb NOT NULL DEFAULT '[]'::jsonb,
  phrases jsonb NOT NULL DEFAULT '[]'::jsonb,
  why_viral text NOT NULL DEFAULT '',
  model varchar(100),
  _created_at timestamptz NOT NULL DEFAULT now(),
  _updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_viral_works_status ON viral_works (status, _created_at DESC);
CREATE INDEX IF NOT EXISTS idx_viral_works_account ON viral_works (account_id);
CREATE INDEX IF NOT EXISTS idx_viral_breakdowns_work ON viral_breakdowns (work_id);
