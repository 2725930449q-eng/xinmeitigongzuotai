-- 017 审计 A-8：归档表 captured_at 补成必填，避免唯一索引里 NULL 不参与去重
UPDATE hot_archive SET captured_at = COALESCE(captured_at, _created_at) WHERE captured_at IS NULL;

ALTER TABLE hot_archive
  ALTER COLUMN captured_at SET DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE hot_archive
  ALTER COLUMN captured_at SET NOT NULL;
