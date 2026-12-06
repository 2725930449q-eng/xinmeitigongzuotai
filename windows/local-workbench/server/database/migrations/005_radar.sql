-- 005 热点雷达：关键词订阅 + 抓取结果 + 与客户/账号关联
--
-- 数据来源：DeepSeek Search API（/v1/tools/search）
-- 每条结果保留 rerank_score、发布时间、权威度，用于排序和时效判断

CREATE TABLE IF NOT EXISTS radar_keywords (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  keyword varchar(100) NOT NULL,
  client_id uuid REFERENCES clients(id) ON DELETE SET NULL,
  account_id uuid REFERENCES accounts(id) ON DELETE SET NULL,
  enabled boolean NOT NULL DEFAULT true,
  last_run_at timestamptz,
  last_run_count integer NOT NULL DEFAULT 0,
  _created_at timestamptz NOT NULL DEFAULT now(),
  _updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS radar_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  keyword_id uuid REFERENCES radar_keywords(id) ON DELETE SET NULL,
  client_id uuid REFERENCES clients(id) ON DELETE SET NULL,
  account_id uuid REFERENCES accounts(id) ON DELETE SET NULL,
  title varchar(500) NOT NULL,
  url text NOT NULL,
  url_hash varchar(64) NOT NULL,
  snippet text NOT NULL DEFAULT '',
  summary text NOT NULL DEFAULT '',
  site_name varchar(200) NOT NULL DEFAULT '',
  published_at timestamptz,
  rerank_score numeric(4, 2),
  authority integer,
  relevance numeric(4, 2) NOT NULL DEFAULT 0,
  status varchar(20) NOT NULL DEFAULT 'new',
  _created_at timestamptz NOT NULL DEFAULT now(),
  _updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_radar_items_url_hash ON radar_items (url_hash);
CREATE INDEX IF NOT EXISTS idx_radar_items_status ON radar_items (status, _created_at DESC);
CREATE INDEX IF NOT EXISTS idx_radar_items_keyword ON radar_items (keyword_id, _created_at DESC);
CREATE INDEX IF NOT EXISTS idx_radar_keywords_enabled ON radar_keywords (enabled);
