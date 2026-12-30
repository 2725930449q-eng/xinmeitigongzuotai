-- 022 人物志归属客户项目：人物志 ↔ 账号 多对多关联（同一客户允许多人、同一账号可关联多人物、可设主要出镜人物）
-- 增量迁移：只做加法；保留 accounts.persona_id 旧列作为兼容镜像（以 persona_account_links 为准）；可重复执行。

CREATE TABLE IF NOT EXISTS persona_account_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  persona_id uuid NOT NULL REFERENCES personas(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  client_id uuid,
  is_primary boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS uniq_persona_account_links_pair
  ON persona_account_links(persona_id, account_id);
CREATE INDEX IF NOT EXISTS idx_persona_account_links_account
  ON persona_account_links(account_id);
CREATE INDEX IF NOT EXISTS idx_persona_account_links_persona
  ON persona_account_links(persona_id);
CREATE INDEX IF NOT EXISTS idx_persona_account_links_client
  ON persona_account_links(client_id);
-- 同一账号至多一个“主要出镜人物”
CREATE UNIQUE INDEX IF NOT EXISTS uniq_persona_account_primary
  ON persona_account_links(account_id) WHERE is_primary = true;

-- 历史归属兼容迁移：仅在客户归属明确（人物志与账号同客户）时自动建立关联并设为主要出镜人物；
-- 人物志未指定客户但账号有客户时可补齐（仅补空值，不覆盖人工数据）；
-- 无法明确（账号未归属客户 / 跨客户不一致 / 人物已不存在）不自动关联，保留旧列并在迁移日志记录待人工归属。
DO $$
DECLARE
  r record;
  v_persona_client uuid;
  v_batch text := 'persona-links-20261221';
BEGIN
  FOR r IN
    SELECT a.id AS account_id, a.client_id AS account_client_id, a.persona_id AS persona_id
    FROM accounts a
    WHERE a.persona_id IS NOT NULL
  LOOP
    SELECT client_id INTO v_persona_client FROM personas WHERE id = r.persona_id;
    IF NOT FOUND THEN
      INSERT INTO profile_migration_log(batch_id, source_table, source_id, source_field, target_table, target_id, target_field, action, note)
      VALUES (v_batch, 'accounts', r.account_id, 'persona_id', 'persona_account_links', r.account_id, 'link', 'pending_manual', '历史绑定的人物志已不存在，未建立关联，请人工重新指定')
      ON CONFLICT (batch_id, source_table, source_id, source_field, target_table, target_field) DO NOTHING;
      CONTINUE;
    END IF;

    -- Windows compatibility: several historical accounts may point to one
    -- unassigned persona. Never let loop ordering choose its customer.
    IF v_persona_client IS NULL AND (
      SELECT count(DISTINCT a.client_id) FROM accounts a
      WHERE a.persona_id = r.persona_id AND a.client_id IS NOT NULL
    ) > 1 THEN
      INSERT INTO profile_migration_log(batch_id, source_table, source_id, source_field, target_table, target_id, target_field, action, note)
      VALUES (v_batch, 'accounts', r.account_id, 'persona_id', 'persona_account_links', r.account_id, 'link', 'pending_manual',
        '历史绑定涉及多个客户，人物志归属不明确；保留原归属及旧绑定，禁止按遍历顺序自动选择客户')
      ON CONFLICT (batch_id, source_table, source_id, source_field, target_table, target_field) DO NOTHING;
      CONTINUE;
    END IF;

    IF v_persona_client IS NULL AND r.account_client_id IS NOT NULL THEN
      UPDATE personas SET client_id = r.account_client_id, _updated_at = CURRENT_TIMESTAMP
      WHERE id = r.persona_id AND client_id IS NULL;
      v_persona_client := r.account_client_id;
      INSERT INTO profile_migration_log(batch_id, source_table, source_id, source_field, target_table, target_id, target_field, action, note)
      VALUES (v_batch, 'accounts', r.account_id, 'persona_id.client', 'personas', r.persona_id, 'client_id', 'filled', '人物志原未指定客户，按唯一历史绑定账号所属客户补齐')
      ON CONFLICT (batch_id, source_table, source_id, source_field, target_table, target_field) DO NOTHING;
    END IF;

    IF r.account_client_id IS NULL OR v_persona_client IS DISTINCT FROM r.account_client_id THEN
      INSERT INTO profile_migration_log(batch_id, source_table, source_id, source_field, target_table, target_id, target_field, action, note)
      VALUES (v_batch, 'accounts', r.account_id, 'persona_id', 'persona_account_links', r.account_id, 'link', 'pending_manual',
        CASE WHEN r.account_client_id IS NULL THEN '账号尚未归属客户，无法确认人物志归属，保留待人工归属'
             ELSE '人物志所属客户与账号所属客户不一致，禁止跨客户自动关联，保留待人工归属' END)
      ON CONFLICT (batch_id, source_table, source_id, source_field, target_table, target_field) DO NOTHING;
      CONTINUE;
    END IF;

    INSERT INTO persona_account_links(persona_id, account_id, client_id, is_primary)
    SELECT r.persona_id, r.account_id, r.account_client_id,
           NOT EXISTS (
             SELECT 1 FROM persona_account_links l
             WHERE l.account_id = r.account_id AND l.is_primary = true
           )
    WHERE NOT EXISTS (
      SELECT 1 FROM persona_account_links l2
      WHERE l2.persona_id = r.persona_id AND l2.account_id = r.account_id
    );

    INSERT INTO profile_migration_log(batch_id, source_table, source_id, source_field, target_table, target_id, target_field, action, note)
    VALUES (v_batch, 'accounts', r.account_id, 'persona_id', 'persona_account_links', r.account_id, 'link', 'filled', '历史账号绑定迁移为主要出镜人物关联')
    ON CONFLICT (batch_id, source_table, source_id, source_field, target_table, target_field) DO NOTHING;
  END LOOP;
END $$;
