-- 020 立项方案生效与版本、运营策略排期规则、选题采用/不喜欢记录、排期需求与作品分发组
-- 增量迁移：只做加法，不改历史迁移与既有业务数据。全部 IF NOT EXISTS，可重复执行。

-- 1. 方案：生效标记 + 乐观锁版本
ALTER TABLE plans ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT false;
ALTER TABLE plans ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1;

-- 兼容初始化：每个账号仅有一份方案时自动设为生效；有多份时保持未生效，由用户主动选择
UPDATE plans p
SET is_active = true
WHERE p.is_active = false
  AND NOT EXISTS (
    SELECT 1 FROM plans p2
    WHERE p2.account_id = p.account_id AND p2.id <> p.id
  );

-- 数据库层保证同一账号至多一份生效方案
CREATE UNIQUE INDEX IF NOT EXISTS uniq_plans_active_account
  ON plans(account_id) WHERE is_active = true;

-- 2. 账号：结构化发布排期规则 + 内容创作策略沿用 operation_strategy
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS publish_rule jsonb NOT NULL DEFAULT '{}'::jsonb;

-- 3. 选题历史采用记录（移出候选列表也不丢文字去重依据）
CREATE TABLE IF NOT EXISTS topic_adoption_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL,
  client_id uuid,
  topic_id uuid,
  title text NOT NULL,
  normalized_title text NOT NULL,
  status varchar(50) NOT NULL DEFAULT 'approved',
  source varchar(50) NOT NULL DEFAULT 'topic',
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_topic_adoption_account_norm
  ON topic_adoption_records(account_id, normalized_title);
CREATE INDEX IF NOT EXISTS idx_topic_adoption_topic ON topic_adoption_records(topic_id);

-- 历史已确认采用（approved/scripted/published）的选题回填到采用记录
INSERT INTO topic_adoption_records (account_id, topic_id, title, normalized_title, status, source)
SELECT t.account_id, t.id, t.title,
       lower(regexp_replace(normalize(t.title, NFKC), '[[:space:]，。！？、；：“”‘’（）()【】\[\]{}「」『』—\-_~·…]', '', 'g')),
       t.status, 'backfill'
FROM topics t
WHERE t.status IN ('approved', 'scripted', 'published')
  AND NOT EXISTS (
    SELECT 1 FROM topic_adoption_records r WHERE r.topic_id = t.id
  );

-- 4. 批量不喜欢记录（负面样本 + 明确原因；可撤销）
CREATE TABLE IF NOT EXISTS topic_dislikes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL,
  client_id uuid,
  topic_id uuid,
  title text NOT NULL,
  normalized_title text NOT NULL,
  raw_topic jsonb NOT NULL DEFAULT '{}'::jsonb,
  reasons jsonb NOT NULL DEFAULT '[]'::jsonb,
  custom_note text NOT NULL DEFAULT '',
  source varchar(50) NOT NULL DEFAULT 'manual',
  active boolean NOT NULL DEFAULT true,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_topic_dislikes_account_norm
  ON topic_dislikes(account_id, normalized_title) WHERE active = true;
CREATE INDEX IF NOT EXISTS idx_topic_dislikes_account_time
  ON topic_dislikes(account_id, created_at DESC);

-- 5. 发布排期虚拟需求：跳过记录（真实任务仍写入 publish_task_queue）
CREATE TABLE IF NOT EXISTS publish_schedule_skips (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL,
  slot_date date NOT NULL,
  slot_index integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_publish_schedule_skips
  ON publish_schedule_skips(account_id, slot_date, slot_index);

-- 6. 作品分发组：一条作品、一次排期、多平台分发，关联既有发布任务主任务
CREATE TABLE IF NOT EXISTS publish_work_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL,
  client_id uuid,
  title text NOT NULL DEFAULT '',
  script_id uuid,
  topic_id uuid,
  task_id uuid,
  slot_date date,
  slot_index integer NOT NULL DEFAULT 0,
  platforms jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_extra boolean NOT NULL DEFAULT false,
  create_key varchar(200),
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_publish_work_groups_account_date
  ON publish_work_groups(account_id, slot_date);
CREATE INDEX IF NOT EXISTS idx_publish_work_groups_task ON publish_work_groups(task_id);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_publish_work_groups_key
  ON publish_work_groups(create_key) WHERE create_key IS NOT NULL;

ALTER TABLE publish_task_queue ADD COLUMN IF NOT EXISTS work_group_id uuid;
CREATE INDEX IF NOT EXISTS idx_publish_task_queue_work_group
  ON publish_task_queue(work_group_id);

-- 发布管理记录按平台保存独立状态（部分成功时不再丢失失败平台）
ALTER TABLE publish_items ADD COLUMN IF NOT EXISTS platform_status jsonb NOT NULL DEFAULT '{}'::jsonb;
