-- 热点采集：采集端推送的榜单、指标、详情、存档与采集机状态

CREATE TABLE IF NOT EXISTS hot_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  platform varchar(32) NOT NULL,
  list_type varchar(32) NOT NULL DEFAULT 'hot',
  enabled boolean NOT NULL DEFAULT true,
  top_n integer NOT NULL DEFAULT 100,
  interval_minutes integer NOT NULL DEFAULT 30,
  _updated_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_hot_sources_platform_list ON hot_sources (platform, list_type);

CREATE TABLE IF NOT EXISTS hot_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id varchar(100) NOT NULL DEFAULT '',
  platform varchar(32) NOT NULL,
  list_type varchar(32) NOT NULL DEFAULT 'hot',
  started_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  finished_at timestamptz(3),
  item_count integer NOT NULL DEFAULT 0,
  status varchar(20) NOT NULL DEFAULT 'running',
  error text NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_hot_runs_platform_time ON hot_runs (platform, started_at);

CREATE TABLE IF NOT EXISTS hot_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  platform varchar(32) NOT NULL,
  list_type varchar(32) NOT NULL DEFAULT 'hot',
  external_id varchar(200) NOT NULL,
  rank integer,
  title varchar(500) NOT NULL,
  url text NOT NULL DEFAULT '',
  heat integer,
  summary text NOT NULL DEFAULT '',
  author varchar(200),
  published_at timestamptz(3),
  first_seen_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_seen_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  tags jsonb NOT NULL DEFAULT '[]'::jsonb,
  raw jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_hot_items_platform_external ON hot_items (platform, external_id);
CREATE INDEX IF NOT EXISTS idx_hot_items_platform_rank ON hot_items (platform, last_seen_at, rank);
CREATE INDEX IF NOT EXISTS idx_hot_items_title ON hot_items (title);

CREATE TABLE IF NOT EXISTS hot_item_metrics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  platform varchar(32) NOT NULL,
  external_id varchar(200) NOT NULL,
  captured_at timestamptz(3) NOT NULL,
  like_count integer,
  collect_count integer,
  comment_count integer,
  share_count integer,
  play_count integer,
  read_count integer
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_hot_metrics_unique ON hot_item_metrics (platform, external_id, captured_at);
CREATE INDEX IF NOT EXISTS idx_hot_metrics_item ON hot_item_metrics (platform, external_id, captured_at);

CREATE TABLE IF NOT EXISTS hot_details (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  platform varchar(32) NOT NULL,
  external_id varchar(200) NOT NULL,
  content_markdown text NOT NULL DEFAULT '',
  content_hash varchar(80) NOT NULL DEFAULT '',
  author varchar(200),
  published_at timestamptz(3),
  images jsonb NOT NULL DEFAULT '[]'::jsonb,
  fetched_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_hot_details_platform_external ON hot_details (platform, external_id);

CREATE TABLE IF NOT EXISTS hot_archive (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  platform varchar(32) NOT NULL,
  external_id varchar(200) NOT NULL,
  kind varchar(20) NOT NULL DEFAULT 'html',
  path text NOT NULL,
  bytes integer NOT NULL DEFAULT 0,
  sha256 varchar(80) NOT NULL DEFAULT '',
  _created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_hot_archive_item ON hot_archive (platform, external_id);

CREATE TABLE IF NOT EXISTS collector_agents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id varchar(100) NOT NULL,
  version varchar(50) NOT NULL DEFAULT '',
  last_seen_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  stats jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_collector_agents_agent ON collector_agents (agent_id);

CREATE TABLE IF NOT EXISTS industries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name varchar(100) NOT NULL,
  keywords jsonb NOT NULL DEFAULT '[]'::jsonb,
  enabled boolean NOT NULL DEFAULT true,
  _created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_industries_name ON industries (name);

CREATE TABLE IF NOT EXISTS hot_keywords (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name varchar(100) NOT NULL,
  industry_id uuid,
  platforms jsonb NOT NULL DEFAULT '[]'::jsonb,
  interval_hours integer NOT NULL DEFAULT 6,
  max_items integer NOT NULL DEFAULT 30,
  enabled boolean NOT NULL DEFAULT true,
  last_run_at timestamptz(3),
  _created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_hot_keywords_name ON hot_keywords (name);
CREATE INDEX IF NOT EXISTS idx_hot_keywords_industry ON hot_keywords (industry_id);
