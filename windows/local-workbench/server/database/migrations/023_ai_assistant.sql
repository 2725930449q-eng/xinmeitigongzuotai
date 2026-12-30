-- 023 良策AI助手：会话 / 消息 / 权限授权 / 修改建议与修改记录
-- 增量迁移：只做加法，可重复执行；不触碰任何已有业务表。

CREATE TABLE IF NOT EXISTS ai_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title varchar(200) NOT NULL DEFAULT '新对话',
  permission_mode varchar(20) NOT NULL DEFAULT 'advanced',
  permission_changed_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  web_search boolean NOT NULL DEFAULT false,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_ai_conversations_active
  ON ai_conversations(updated_at DESC) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS ai_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
  role varchar(20) NOT NULL,
  content text NOT NULL DEFAULT '',
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_ai_messages_conversation
  ON ai_messages(conversation_id, created_at);

-- 读取权限临时授权：basic 模式可按“本次查询 / 本次会话”授权；
-- advanced 模式对敏感隐私/重要商业资料需授权；open_max 不需要授权。
-- 权限切换（conversation.permission_changed_at 更新）或切换会话后，旧授权不再有效。
CREATE TABLE IF NOT EXISTS ai_permission_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
  mode varchar(20) NOT NULL DEFAULT 'basic',
  scope varchar(20) NOT NULL DEFAULT 'session',
  grant_key varchar(120) NOT NULL DEFAULT '',
  resource varchar(120) NOT NULL DEFAULT '',
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_ai_permission_grants_conv
  ON ai_permission_grants(conversation_id, mode, scope);

-- AI 授权修改建议：展示前后差异→用户确认→后端执行；状态：pending / executed / cancelled / failed / undone / stale
CREATE TABLE IF NOT EXISTS ai_change_proposals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
  message_id uuid,
  title varchar(200) NOT NULL DEFAULT '',
  summary text NOT NULL DEFAULT '',
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  status varchar(20) NOT NULL DEFAULT 'pending',
  idempotency_key varchar(120),
  result jsonb NOT NULL DEFAULT '{}'::jsonb,
  error text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  resolved_at timestamptz,
  undone_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_ai_change_proposals_conv
  ON ai_change_proposals(conversation_id, created_at);
CREATE INDEX IF NOT EXISTS idx_ai_change_proposals_status
  ON ai_change_proposals(conversation_id, status);

-- AI 修改执行记录（支持查看与合理撤销）
CREATE TABLE IF NOT EXISTS ai_change_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  proposal_id uuid NOT NULL REFERENCES ai_change_proposals(id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL,
  item_index integer NOT NULL DEFAULT 0,
  target_type varchar(40) NOT NULL,
  target_id uuid NOT NULL,
  target_label varchar(255) NOT NULL DEFAULT '',
  client_name varchar(255) NOT NULL DEFAULT '',
  account_name varchar(255) NOT NULL DEFAULT '',
  field_key varchar(100) NOT NULL DEFAULT '',
  field_label varchar(120) NOT NULL DEFAULT '',
  before_value text NOT NULL DEFAULT '',
  after_value text NOT NULL DEFAULT '',
  status varchar(20) NOT NULL DEFAULT 'applied',
  undone_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_ai_change_logs_proposal
  ON ai_change_logs(proposal_id, item_index);
CREATE INDEX IF NOT EXISTS idx_ai_change_logs_conv
  ON ai_change_logs(conversation_id, created_at);

CREATE TABLE IF NOT EXISTS ai_uploads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid REFERENCES ai_conversations(id) ON DELETE SET NULL,
  file_name varchar(255) NOT NULL,
  mime_type varchar(120) NOT NULL DEFAULT '',
  file_size integer NOT NULL DEFAULT 0,
  file_path text,
  parsed_text text NOT NULL DEFAULT '',
  parse_status varchar(20) NOT NULL DEFAULT 'success',
  parse_error text NOT NULL DEFAULT '',
  char_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_ai_uploads_conv ON ai_uploads(conversation_id, created_at);
