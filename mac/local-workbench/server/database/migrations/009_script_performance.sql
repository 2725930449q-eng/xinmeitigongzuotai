-- 009 数据回流：脚本表现 + 作品关联
-- performance: { plays, likes, comments, shares, collects, score, postId, platform, publishedAt, syncedAt }
ALTER TABLE scripts
  ADD COLUMN IF NOT EXISTS performance jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE scripts
  ADD COLUMN IF NOT EXISTS performance_updated_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_scripts_performance_updated
  ON scripts (performance_updated_at DESC);
