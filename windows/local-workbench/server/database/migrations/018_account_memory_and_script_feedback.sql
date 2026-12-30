-- 018 选题与脚本质量升级：脚本初稿快照/摘要/质检报告 + 四层账号记忆卡
--
-- 严格幂等：bootstrap 会重复执行迁移，全部使用 IF NOT EXISTS；
-- 只做加法（加列、加表、加索引），不删不改旧结构，旧版本程序仍可运行。

-- scripts：AI 原始初稿快照（仅后台生成完成时写入一次，人工编辑/AI 改稿不得覆盖）
ALTER TABLE scripts
  ADD COLUMN IF NOT EXISTS ai_draft_content text;

-- scripts：结构化摘要（≤120 字，用于近 30 天滚动台账去重与防撞梗）
ALTER TABLE scripts
  ADD COLUMN IF NOT EXISTS summary text;

-- scripts：五维去 AI 味质检报告（分数、命中项、修补前后对比、合规提醒等）
ALTER TABLE scripts
  ADD COLUMN IF NOT EXISTS quality_report jsonb NOT NULL DEFAULT '{}'::jsonb;

-- account_memories：可编辑账号记忆卡（人工新增 / 改稿沉淀 / 复盘沉淀）
CREATE TABLE IF NOT EXISTS account_memories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  category varchar(32) NOT NULL,
  content text NOT NULL,
  source varchar(32) NOT NULL DEFAULT 'manual',
  source_id uuid,
  status varchar(20) NOT NULL DEFAULT 'active',
  pinned boolean NOT NULL DEFAULT false,
  _created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_account_memories_account_status
  ON account_memories (account_id, status, pinned);
