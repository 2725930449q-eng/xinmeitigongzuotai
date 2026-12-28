-- 021 取消独立立项方案：字段按映射合并到账号档案 / 客户项目（可追溯、不覆盖人工资料）
-- 增量迁移：只做加法；历史 plans 表与数据完整保留（不删表、不删数据、不改历史行）；
-- 全部 IF NOT EXISTS / ON CONFLICT DO NOTHING，可重复执行。

-- 1. 账号档案新增补充字段（均为可选、默认空串；不增加必填负担）
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS differentiation text NOT NULL DEFAULT '';
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS conversion_guide text NOT NULL DEFAULT '';
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS appearance_boundary text NOT NULL DEFAULT '';
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS competition_trend text NOT NULL DEFAULT '';
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS platform_strategy text NOT NULL DEFAULT '';

-- 2. 迁移日志（每个方案来源字段 → 目标字段的唯一处理记录，可追溯）
CREATE TABLE IF NOT EXISTS profile_migration_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id varchar(100) NOT NULL,
  source_table varchar(64) NOT NULL,
  source_id uuid NOT NULL,
  source_field text NOT NULL,
  target_table varchar(64) NOT NULL,
  target_id uuid,
  target_field varchar(100) NOT NULL,
  action varchar(40) NOT NULL,
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_profile_migration_log_item
  ON profile_migration_log(batch_id, source_table, source_id, source_field, target_table, target_field);
CREATE INDEX IF NOT EXISTS idx_profile_migration_log_source
  ON profile_migration_log(source_table, source_id);

-- 3. 待确认差异（人工值非空且与方案值不同：不覆盖人工资料，只生成差异等待人工确认）
CREATE TABLE IF NOT EXISTS profile_pending_diffs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id varchar(100) NOT NULL,
  client_id uuid,
  account_id uuid,
  plan_id uuid NOT NULL,
  field_key varchar(100) NOT NULL,
  field_label varchar(120) NOT NULL,
  target_table varchar(64) NOT NULL,
  target_column varchar(100) NOT NULL,
  source_value text NOT NULL DEFAULT '',
  current_value text NOT NULL DEFAULT '',
  status varchar(20) NOT NULL DEFAULT 'pending',
  resolution_note text NOT NULL DEFAULT '',
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_profile_pending_diffs_item
  ON profile_pending_diffs(plan_id, field_key);
CREATE INDEX IF NOT EXISTS idx_profile_pending_diffs_account
  ON profile_pending_diffs(account_id, status);
CREATE INDEX IF NOT EXISTS idx_profile_pending_diffs_client
  ON profile_pending_diffs(client_id, status);

-- 4. 兼容回填：仅将账号关联的“生效立项方案”字段合并进账号/客户档案
--    - 目标字段为空（NULL 或空白）才写入方案有效值；
--    - 目标字段已有人工内容：相同则保留，不同只记录待确认差异，绝不覆盖；
--    - 占位文本（（待补充）等）视为无有效内容，不写入、不生成差异；
--    - 历史非生效方案不参与合并，仅在日志记录 archived_only，原数据保留在 plans 表。

CREATE OR REPLACE FUNCTION _mig021_is_valid(t text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT t IS NOT NULL
     AND btrim(t) <> ''
     AND btrim(t) NOT IN ('（待补充）', '待补充', '(待补充)', '暂无', '无', '-', '—', '（暂无）', '(暂无)');
$$;

CREATE OR REPLACE FUNCTION _mig021_resolve_text(
  p_batch text, p_plan_id uuid, p_plan_title text, p_client_id uuid,
  p_source_field text, p_src text,
  p_table text, p_target_id uuid, p_column text, p_max int,
  p_field_key text, p_field_label text
) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  cur text;
  v text;
BEGIN
  IF NOT _mig021_is_valid(p_src) THEN
    INSERT INTO profile_migration_log(batch_id, source_table, source_id, source_field, target_table, target_id, target_field, action, note)
    VALUES (p_batch, 'plans', p_plan_id, p_source_field, p_table, p_target_id, p_column, 'skipped', '来源为空或为占位文本，未写入')
    ON CONFLICT (batch_id, source_table, source_id, source_field, target_table, target_field) DO NOTHING;
    RETURN;
  END IF;
  v := btrim(p_src);
  IF p_max IS NOT NULL THEN
    v := left(v, p_max);
  END IF;
  EXECUTE format('SELECT %I FROM %I WHERE id = $1', p_column, p_table) INTO cur USING p_target_id;
  IF cur IS NULL OR btrim(cur) = '' THEN
    EXECUTE format('UPDATE %I SET %I = $1, _updated_at = CURRENT_TIMESTAMP WHERE id = $2', p_table, p_column) USING v, p_target_id;
    INSERT INTO profile_migration_log(batch_id, source_table, source_id, source_field, target_table, target_id, target_field, action, note)
    VALUES (p_batch, 'plans', p_plan_id, p_source_field, p_table, p_target_id, p_column, 'filled', format('来自生效立项方案《%s》', COALESCE(p_plan_title, '')))
    ON CONFLICT (batch_id, source_table, source_id, source_field, target_table, target_field) DO NOTHING;
  ELSIF btrim(cur) = v THEN
    INSERT INTO profile_migration_log(batch_id, source_table, source_id, source_field, target_table, target_id, target_field, action, note)
    VALUES (p_batch, 'plans', p_plan_id, p_source_field, p_table, p_target_id, p_column, 'kept_manual', '人工内容与方案一致，保留原值')
    ON CONFLICT (batch_id, source_table, source_id, source_field, target_table, target_field) DO NOTHING;
  ELSE
    INSERT INTO profile_pending_diffs(batch_id, client_id, account_id, plan_id, field_key, field_label, target_table, target_column, source_value, current_value)
    VALUES (p_batch, p_client_id, CASE WHEN p_table = 'accounts' THEN p_target_id ELSE NULL END, p_plan_id, p_field_key, p_field_label, p_table, p_column, v, cur)
    ON CONFLICT (plan_id, field_key) DO NOTHING;
    INSERT INTO profile_migration_log(batch_id, source_table, source_id, source_field, target_table, target_id, target_field, action, note)
    VALUES (p_batch, 'plans', p_plan_id, p_source_field, p_table, p_target_id, p_column, 'pending_conflict', '目标已有人工内容且与方案不同，生成待确认差异，未覆盖')
    ON CONFLICT (batch_id, source_table, source_id, source_field, target_table, target_field) DO NOTHING;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION _mig021_resolve_strategy(
  p_batch text, p_plan_id uuid, p_plan_title text, p_client_id uuid,
  p_source_field text, p_src text, p_account_id uuid,
  p_strategy_key text, p_field_key text, p_field_label text
) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  cur text;
  v text;
BEGIN
  IF NOT _mig021_is_valid(p_src) THEN
    INSERT INTO profile_migration_log(batch_id, source_table, source_id, source_field, target_table, target_id, target_field, action, note)
    VALUES (p_batch, 'plans', p_plan_id, p_source_field, 'accounts', p_account_id, 'operation_strategy.' || p_strategy_key, 'skipped', '来源为空或为占位文本，未写入')
    ON CONFLICT (batch_id, source_table, source_id, source_field, target_table, target_field) DO NOTHING;
    RETURN;
  END IF;
  v := btrim(p_src);
  SELECT COALESCE(operation_strategy ->> p_strategy_key, '') INTO cur FROM accounts WHERE id = p_account_id;
  IF cur IS NULL OR btrim(cur) = '' THEN
    UPDATE accounts
    SET operation_strategy = COALESCE(operation_strategy, '{}'::jsonb) || jsonb_build_object(p_strategy_key, v),
        _updated_at = CURRENT_TIMESTAMP
    WHERE id = p_account_id;
    INSERT INTO profile_migration_log(batch_id, source_table, source_id, source_field, target_table, target_id, target_field, action, note)
    VALUES (p_batch, 'plans', p_plan_id, p_source_field, 'accounts', p_account_id, 'operation_strategy.' || p_strategy_key, 'filled', format('来自生效立项方案《%s》', COALESCE(p_plan_title, '')))
    ON CONFLICT (batch_id, source_table, source_id, source_field, target_table, target_field) DO NOTHING;
  ELSIF btrim(cur) = v THEN
    INSERT INTO profile_migration_log(batch_id, source_table, source_id, source_field, target_table, target_id, target_field, action, note)
    VALUES (p_batch, 'plans', p_plan_id, p_source_field, 'accounts', p_account_id, 'operation_strategy.' || p_strategy_key, 'kept_manual', '人工内容与方案一致，保留原值')
    ON CONFLICT (batch_id, source_table, source_id, source_field, target_table, target_field) DO NOTHING;
  ELSE
    INSERT INTO profile_pending_diffs(batch_id, client_id, account_id, plan_id, field_key, field_label, target_table, target_column, source_value, current_value)
    VALUES (p_batch, p_client_id, p_account_id, p_plan_id, p_field_key, p_field_label, 'accounts', 'operation_strategy.' || p_strategy_key, v, cur)
    ON CONFLICT (plan_id, field_key) DO NOTHING;
    INSERT INTO profile_migration_log(batch_id, source_table, source_id, source_field, target_table, target_id, target_field, action, note)
    VALUES (p_batch, 'plans', p_plan_id, p_source_field, 'accounts', p_account_id, 'operation_strategy.' || p_strategy_key, 'pending_conflict', '目标已有人工内容且与方案不同，生成待确认差异，未覆盖')
    ON CONFLICT (batch_id, source_table, source_id, source_field, target_table, target_field) DO NOTHING;
  END IF;
END $$;

DO $$
DECLARE
  r record;
  ap jsonb;
  cs jsonb;
  er jsonb;
  gb jsonb;
  v_target text;
  v_platform text;
  v_stages text;
  v_acc_client uuid;
  v_batch text := 'merge-plans-20261221';
  v_label text;
BEGIN
  -- 非生效历史方案：仅在日志留痕，不动原表
  INSERT INTO profile_migration_log(batch_id, source_table, source_id, source_field, target_table, target_id, target_field, action, note)
  SELECT v_batch, 'plans', p.id, '*', 'plans', p.id, '*', 'archived_only', '非生效历史方案，仅完整保留在历史方案表，不参与合并'
  FROM plans p
  WHERE p.is_active = false
  ON CONFLICT (batch_id, source_table, source_id, source_field, target_table, target_field) DO NOTHING;

  FOR r IN
    SELECT p.id, p.account_id, p.title, p.goal, p.summary, p.stages,
           p.goal_breakdown, p.audience_platform, p.content_system, p.execution_review,
           COALESCE(p.client_id, a.client_id) AS plan_client_id,
           a.client_id AS account_client_id
    FROM plans p
    JOIN accounts a ON a.id = p.account_id
    WHERE p.is_active = true
    ORDER BY p._updated_at ASC
  LOOP
    ap := COALESCE(r.audience_platform, '{}'::jsonb);
    cs := COALESCE(r.content_system, '{}'::jsonb);
    er := COALESCE(r.execution_review, '{}'::jsonb);
    gb := COALESCE(r.goal_breakdown, '{}'::jsonb);

    -- 账号定位：executionReview.accountPositioning 优先，回退 summary
    v_target := COALESCE(NULLIF(btrim(er ->> 'accountPositioning'), ''), r.summary);
    PERFORM _mig021_resolve_text(v_batch, r.id, r.title, r.account_client_id,
      'executionReview.accountPositioning', v_target,
      'accounts', r.account_id, 'account_positioning', 2000,
      'accounts.accountPositioning', '账号定位');

    -- 目标客群与受众
    PERFORM _mig021_resolve_text(v_batch, r.id, r.title, r.account_client_id,
      'audiencePlatform.targetAudience', ap ->> 'targetAudience',
      'accounts', r.account_id, 'target_audience', 2000,
      'accounts.targetAudience', '目标人群 / 目标用户及真实需求');

    -- 推广目标：goalBreakdown.goal 优先，回退 plan.goal
    v_target := COALESCE(NULLIF(btrim(gb ->> 'goal'), ''), r.goal);
    PERFORM _mig021_resolve_text(v_batch, r.id, r.title, r.account_client_id,
      'goalBreakdown.goal', v_target,
      'accounts', r.account_id, 'recent_promotion_goals', 2000,
      'accounts.recentPromotionGoals', '近期推广目标');

    -- 目标指标 KPI
    PERFORM _mig021_resolve_text(v_batch, r.id, r.title, r.account_client_id,
      'goalBreakdown.kpi', gb ->> 'kpi',
      'accounts', r.account_id, 'target_result', 2000,
      'accounts.targetResult', '目标结果');

    -- 内容方向：topicDirections 优先，回退 contentStrategy
    v_target := COALESCE(NULLIF(btrim(cs ->> 'topicDirections'), ''), cs ->> 'contentStrategy');
    PERFORM _mig021_resolve_text(v_batch, r.id, r.title, r.account_client_id,
      'contentSystem.topicDirections', v_target,
      'accounts', r.account_id, 'ai_topic_suggestions', 2000,
      'accounts.aiTopicSuggestions', '内容方向 / 栏目与选题建议');

    -- 内容形式侧重（varchar(100)）
    PERFORM _mig021_resolve_text(v_batch, r.id, r.title, r.account_client_id,
      'contentSystem.contentFormats', cs ->> 'contentFormats',
      'accounts', r.account_id, 'content_type_focus', 100,
      'accounts.contentTypeFocus', '内容类型侧重');

    -- 差异化特点与信任背书
    PERFORM _mig021_resolve_text(v_batch, r.id, r.title, r.account_client_id,
      'executionReview.trustEndorsement', er ->> 'trustEndorsement',
      'accounts', r.account_id, 'differentiation', 2000,
      'accounts.differentiation', '差异化特点与信任背书');

    -- 商业转化目标及引导方式
    PERFORM _mig021_resolve_text(v_batch, r.id, r.title, r.account_client_id,
      'executionReview.conversionPath', er ->> 'conversionPath',
      'accounts', r.account_id, 'conversion_guide', 2000,
      'accounts.conversionGuide', '商业转化目标及引导方式');

    -- 出镜与配合边界
    PERFORM _mig021_resolve_text(v_batch, r.id, r.title, r.account_client_id,
      'executionReview.appearanceBoundary', er ->> 'appearanceBoundary',
      'accounts', r.account_id, 'appearance_boundary', 2000,
      'accounts.appearanceBoundary', '出镜与配合边界');

    -- 竞争与趋势
    PERFORM _mig021_resolve_text(v_batch, r.id, r.title, r.account_client_id,
      'executionReview.competitionTrend', er ->> 'competitionTrend',
      'accounts', r.account_id, 'competition_trend', 2000,
      'accounts.competitionTrend', '竞争与趋势');

    -- 平台适配与运营策略：platformAdaptation 优先，否则合并抖音/视频号策略
    v_platform := NULLIF(btrim(ap ->> 'platformAdaptation'), '');
    IF v_platform IS NULL THEN
      v_platform := NULLIF(concat_ws(E'\n',
        CASE WHEN NULLIF(btrim(ap ->> 'douyinStrategy'), '') IS NOT NULL THEN '【抖音】' || btrim(ap ->> 'douyinStrategy') END,
        CASE WHEN NULLIF(btrim(ap ->> 'wechatStrategy'), '') IS NOT NULL THEN '【视频号】' || btrim(ap ->> 'wechatStrategy') END
      ), '');
    END IF;
    PERFORM _mig021_resolve_text(v_batch, r.id, r.title, r.account_client_id,
      'audiencePlatform.platformStrategy', v_platform,
      'accounts', r.account_id, 'platform_strategy', 4000,
      'accounts.platformStrategy', '平台适配与平台运营策略');

    -- 企业级事实：客户与业务 → 客户项目 business_product（仅当目标为空；冲突入待确认）
    IF r.plan_client_id IS NOT NULL THEN
      PERFORM _mig021_resolve_text(v_batch, r.id, r.title, r.plan_client_id,
        'executionReview.clientBusiness', er ->> 'clientBusiness',
        'clients', r.plan_client_id, 'business_product', 4000,
        'clients.businessProduct', '客户与业务（企业级事实）');
    END IF;

    -- 运营策略 A 块（内容创作策略）：栏目占比 / 形式配比
    PERFORM _mig021_resolve_strategy(v_batch, r.id, r.title, r.account_client_id,
      'contentSystem.contentMix', cs ->> 'contentMix', r.account_id,
      'pillarMix', 'operationStrategy.pillarMix', '内容创作策略 · 主力栏目与占比');
    PERFORM _mig021_resolve_strategy(v_batch, r.id, r.title, r.account_client_id,
      'contentSystem.contentFormats', cs ->> 'contentFormats', r.account_id,
      'formatMix', 'operationStrategy.formatMix', '内容创作策略 · 内容形式配比');

    -- 阶段性重点（stages 多阶段合并为可读文本）
    SELECT string_agg(
      format('阶段%s%s%s%s',
        ord,
        CASE WHEN NULLIF(btrim(COALESCE(s ->> 'duration', '')), '') IS NOT NULL THEN '（' || btrim(s ->> 'duration') || '）' ELSE '' END,
        CASE WHEN NULLIF(btrim(COALESCE(s ->> 'name', '')), '') IS NOT NULL THEN '：' || btrim(s ->> 'name') ELSE '' END,
        concat(
          CASE WHEN NULLIF(btrim(COALESCE(s ->> 'focus', '')), '') IS NOT NULL THEN '｜重点：' || btrim(s ->> 'focus') ELSE '' END,
          CASE WHEN NULLIF(btrim(COALESCE(s ->> 'kpi', '')), '') IS NOT NULL THEN '｜KPI：' || btrim(s ->> 'kpi') ELSE '' END
        )
      ), E'\n' ORDER BY ord)
    INTO v_stages
    FROM jsonb_array_elements(COALESCE(r.stages, '[]'::jsonb)) WITH ORDINALITY AS t(s, ord);
    PERFORM _mig021_resolve_strategy(v_batch, r.id, r.title, r.account_client_id,
      'stages', v_stages, r.account_id,
      'phaseFocus', 'operationStrategy.phaseFocus', '运营策略 · 阶段性重点');

    -- 目标周期（仅展示，不进入创作提示词）
    PERFORM _mig021_resolve_strategy(v_batch, r.id, r.title, r.account_client_id,
      'goalBreakdown.period', gb ->> 'period', r.account_id,
      'goalPeriod', 'operationStrategy.goalPeriod', '目标周期（仅展示）');

    -- 发布节奏说明（属于排期 B 块，仅展示保留，不进入创作提示词）
    PERFORM _mig021_resolve_strategy(v_batch, r.id, r.title, r.account_client_id,
      'contentSystem.publishRhythm', cs ->> 'publishRhythm', r.account_id,
      'publishRhythmNote', 'operationStrategy.publishRhythmNote', '发布节奏说明（排期规则 B 块，仅展示）');

    -- 历史 do-not-migrate 字段：plan 原文保留在 plans 表，不写入运行字段
    INSERT INTO profile_migration_log(batch_id, source_table, source_id, source_field, target_table, target_id, target_field, action, note)
    VALUES (v_batch, 'plans', r.id, 'stages.contentCount', 'plans', r.id, '*', 'history_only', '阶段内容条数随历史方案保留；发布频率与排期以账号发布规则为准，不迁移')
    ON CONFLICT (batch_id, source_table, source_id, source_field, target_table, target_field) DO NOTHING;
  END LOOP;
END $$;

DROP FUNCTION IF EXISTS _mig021_resolve_strategy(text, uuid, text, uuid, text, text, uuid, text, text, text);
DROP FUNCTION IF EXISTS _mig021_resolve_text(text, uuid, text, uuid, text, text, text, uuid, text, int, text, text);
DROP FUNCTION IF EXISTS _mig021_is_valid(text);
