-- 025 对标账号与高表现作品（热点雷达 / 对标账号联动）
-- 增量迁移：只做加法，可重复执行；不触碰任何已有业务表。
-- 每个对标账号都必须明确关联一个当前运营账号（account_id），并冗余所属客户（client_id），
-- 用于选题/脚本创作时按「当前运营账号 + 同客户」检索参考，不跨客户混用私有案例。

CREATE TABLE IF NOT EXISTS benchmark_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- 明确关联的当前运营账号（accounts.id）
  account_id uuid NOT NULL,
  -- 冗余所属客户（取自运营账号），便于按客户隔离与检索
  client_id uuid,
  -- 平台：douyin / shipinhao / xiaohongshu / bilibili
  platform varchar(20) NOT NULL DEFAULT 'douyin',
  nickname varchar(200) NOT NULL DEFAULT '',
  profile_url text NOT NULL DEFAULT '',
  bio text NOT NULL DEFAULT '',
  followers integer NOT NULL DEFAULT 0,
  -- 手动填写的作品总数（不填则按已录入作品条数展示）
  works_count integer NOT NULL DEFAULT 0,
  -- 行业/垂类标签（可空，用于同行业匹配）
  industry varchar(200) NOT NULL DEFAULT '',
  remark text NOT NULL DEFAULT '',
  -- 是否启用（停用后不参与选题/脚本参考检索）
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  deleted_at timestamptz
);
CREATE INDEX IF NOT EXISTS idx_benchmark_accounts_account
  ON benchmark_accounts(account_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_benchmark_accounts_client
  ON benchmark_accounts(client_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_benchmark_accounts_active
  ON benchmark_accounts(created_at DESC) WHERE deleted_at IS NULL;

-- 对标作品（手动录入的公开作品数据与高表现标记）
CREATE TABLE IF NOT EXISTS benchmark_works (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  benchmark_account_id uuid NOT NULL REFERENCES benchmark_accounts(id) ON DELETE CASCADE,
  title varchar(500) NOT NULL DEFAULT '',
  platform varchar(20) NOT NULL DEFAULT 'douyin',
  published_at timestamptz,
  plays bigint NOT NULL DEFAULT 0,
  likes bigint NOT NULL DEFAULT 0,
  comments bigint NOT NULL DEFAULT 0,
  shares bigint NOT NULL DEFAULT 0,
  collects bigint NOT NULL DEFAULT 0,
  duration_seconds integer NOT NULL DEFAULT 0,
  url text NOT NULL DEFAULT '',
  -- 作品话题标签：[{ "tag": "..." }] 或字符串数组，统一存字符串数组
  tags jsonb NOT NULL DEFAULT '[]'::jsonb,
  -- 开头钩子（可空）
  hook text NOT NULL DEFAULT '',
  -- 作品内容摘要 / 拆解要点
  summary text NOT NULL DEFAULT '',
  -- 是否标记为高表现作品（选题/脚本优先参考）
  is_high_performance boolean NOT NULL DEFAULT false,
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_benchmark_works_account
  ON benchmark_works(benchmark_account_id, is_high_performance DESC, plays DESC);
CREATE INDEX IF NOT EXISTS idx_benchmark_works_published
  ON benchmark_works(published_at DESC);
