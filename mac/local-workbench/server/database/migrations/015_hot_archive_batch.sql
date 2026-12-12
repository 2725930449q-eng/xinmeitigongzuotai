-- 015 归档批量接口（阶段 5 前置）
-- hot_archive 增加采集时间与内容摘要，用于幂等 (platform, external_id, kind, captured_at)

ALTER TABLE hot_archive
  ADD COLUMN IF NOT EXISTS captured_at timestamptz(3);

ALTER TABLE hot_archive
  ADD COLUMN IF NOT EXISTS content_sha256 varchar(80) NOT NULL DEFAULT '';

CREATE UNIQUE INDEX IF NOT EXISTS idx_hot_archive_idem
  ON hot_archive (platform, external_id, kind, captured_at);
