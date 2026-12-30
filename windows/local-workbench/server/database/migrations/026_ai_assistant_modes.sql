-- 026 AI 助手联网与思考模式：为现有会话增加三态联网和思考偏好。
-- 只扩展 AI 会话配置列，保留 web_search 兼容旧版客户端；可重复执行。
ALTER TABLE ai_conversations
  ADD COLUMN IF NOT EXISTS web_search_mode varchar(8);
ALTER TABLE ai_conversations
  ADD COLUMN IF NOT EXISTS thinking_mode varchar(12) NOT NULL DEFAULT 'auto';

UPDATE ai_conversations
SET web_search_mode = CASE WHEN web_search THEN 'on' ELSE 'off' END
WHERE web_search_mode IS NULL;
ALTER TABLE ai_conversations
  ALTER COLUMN web_search_mode SET DEFAULT 'off',
  ALTER COLUMN web_search_mode SET NOT NULL;
