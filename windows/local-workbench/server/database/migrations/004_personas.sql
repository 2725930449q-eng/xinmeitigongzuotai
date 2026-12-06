-- 004 人物志（Persona）：把真实录音/转写蒸成人格卡、事件库与原话库
--
-- 设计要点：
-- 1. 每条结论都要能追溯到原话（evidence 字段）
-- 2. 事件带「可公开度」，避免把客户合同细节写进内容
-- 3. 账号可绑定一个人物，脚本生成时默认用这个人物

CREATE TABLE IF NOT EXISTS personas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid REFERENCES clients(id) ON DELETE SET NULL,
  name varchar(100) NOT NULL,
  role varchar(100) NOT NULL DEFAULT '',
  positioning text NOT NULL DEFAULT '',
  summary text NOT NULL DEFAULT '',
  values_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  patterns_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  style_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  status varchar(20) NOT NULL DEFAULT 'active',
  card_updated_at timestamptz,
  _created_at timestamptz NOT NULL DEFAULT now(),
  _updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS persona_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  persona_id uuid NOT NULL REFERENCES personas(id) ON DELETE CASCADE,
  title varchar(200) NOT NULL,
  kind varchar(20) NOT NULL DEFAULT 'text',
  main_speaker varchar(50) NOT NULL DEFAULT '',
  occurred_at timestamptz,
  raw_text text NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'pending',
  progress varchar(200) NOT NULL DEFAULT '',
  error text,
  distilled_at timestamptz,
  _created_at timestamptz NOT NULL DEFAULT now(),
  _updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS persona_episodes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  persona_id uuid NOT NULL REFERENCES personas(id) ON DELETE CASCADE,
  source_id uuid REFERENCES persona_sources(id) ON DELETE CASCADE,
  occurred_at timestamptz,
  scene varchar(200) NOT NULL DEFAULT '',
  problem text NOT NULL DEFAULT '',
  action text NOT NULL DEFAULT '',
  basis text NOT NULL DEFAULT '',
  result text NOT NULL DEFAULT '',
  lesson text NOT NULL DEFAULT '',
  visibility varchar(20) NOT NULL DEFAULT 'abstract',
  evidence text NOT NULL DEFAULT '',
  tags jsonb NOT NULL DEFAULT '[]'::jsonb,
  _created_at timestamptz NOT NULL DEFAULT now(),
  _updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS persona_quotes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  persona_id uuid NOT NULL REFERENCES personas(id) ON DELETE CASCADE,
  source_id uuid REFERENCES persona_sources(id) ON DELETE CASCADE,
  quote text NOT NULL,
  context text NOT NULL DEFAULT '',
  tags jsonb NOT NULL DEFAULT '[]'::jsonb,
  uses integer NOT NULL DEFAULT 0,
  _created_at timestamptz NOT NULL DEFAULT now(),
  _updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE accounts
  ADD COLUMN IF NOT EXISTS persona_id uuid REFERENCES personas(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_personas_client ON personas (client_id);
CREATE INDEX IF NOT EXISTS idx_persona_sources_persona ON persona_sources (persona_id, _created_at DESC);
CREATE INDEX IF NOT EXISTS idx_persona_episodes_persona ON persona_episodes (persona_id, _created_at DESC);
CREATE INDEX IF NOT EXISTS idx_persona_quotes_persona ON persona_quotes (persona_id, _created_at DESC);
CREATE INDEX IF NOT EXISTS idx_accounts_persona ON accounts (persona_id);
