-- 019 方案制作与内容规划重构：账号 5 参数节奏策略卡 + 清理旧版内容规划历史数据
--
-- 严格幂等：bootstrap 会重复执行迁移，使用 IF NOT EXISTS。
-- 保留 plans 方案表与 topics 表结构（不删表），仅清理旧内容规划链路记录。

-- 1. accounts 表新增 operation_strategy jsonb 列（5 项活参数）
--    publishFrequency / publishTimeSlots / pillarMix / formatMix / validationFocus
ALTER TABLE accounts
  ADD COLUMN IF NOT EXISTS operation_strategy jsonb NOT NULL DEFAULT '{}'::jsonb;

-- 2. 解除选题与旧内容规划的绑定并清理旧内容规划历史数据（顺序遵循外键依赖）
UPDATE topics SET content_plan_id = NULL WHERE content_plan_id IS NOT NULL;
DELETE FROM planning_doc_conversation_messages;
DELETE FROM planning_documents;
DELETE FROM content_plans;
