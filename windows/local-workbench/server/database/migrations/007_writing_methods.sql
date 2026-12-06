-- 007 内容方法论：系统 / 客户 / 账号 三层配置
--
-- 每一层只存一份，解析时按「账号 > 客户 > 系统」优先级取最具体的一层。

CREATE TABLE IF NOT EXISTS writing_methods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope varchar(20) NOT NULL DEFAULT 'system',
  client_id uuid REFERENCES clients(id) ON DELETE CASCADE,
  account_id uuid REFERENCES accounts(id) ON DELETE CASCADE,
  name varchar(100) NOT NULL DEFAULT '',
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  enabled boolean NOT NULL DEFAULT true,
  _created_at timestamptz NOT NULL DEFAULT now(),
  _updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_writing_methods_system
  ON writing_methods ((scope)) WHERE scope = 'system';

CREATE UNIQUE INDEX IF NOT EXISTS idx_writing_methods_client
  ON writing_methods (client_id) WHERE scope = 'client';

CREATE UNIQUE INDEX IF NOT EXISTS idx_writing_methods_account
  ON writing_methods (account_id) WHERE scope = 'account';
