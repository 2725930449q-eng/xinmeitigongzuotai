-- 014 采集契约增量（阶段 1 冻结）
-- 榜单条目：区分内容/话题，话题带话题量
-- 指标：爆款评分（阶段 9 前为 null，先建兼容）
-- 详情：话题型条目的代表作
-- 心跳：采集端配置版本，便于感知配置变更

ALTER TABLE hot_items
  ADD COLUMN IF NOT EXISTS item_kind varchar(20) NOT NULL DEFAULT 'content';

ALTER TABLE hot_items
  ADD COLUMN IF NOT EXISTS topic_stats jsonb;

ALTER TABLE hot_item_metrics
  ADD COLUMN IF NOT EXISTS viral_score jsonb;

ALTER TABLE hot_details
  ADD COLUMN IF NOT EXISTS top_work jsonb;

ALTER TABLE collector_agents
  ADD COLUMN IF NOT EXISTS config_version varchar(64) NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_hot_items_kind
  ON hot_items (item_kind);
