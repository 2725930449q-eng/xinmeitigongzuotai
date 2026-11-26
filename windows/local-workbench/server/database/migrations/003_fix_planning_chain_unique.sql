-- 003 修复策划文档版本链约束
--
-- 原问题：planning_chain_id 上有「单列唯一」约束与索引，
-- 导致同一条版本链只能存一行，生成第二个版本必然触发唯一冲突。
-- 正确语义：同一链可有多条历史版本，但最多一条 is_current = true。

ALTER TABLE planning_documents
  DROP CONSTRAINT IF EXISTS planning_documents_planning_chain_id_unique;

DROP INDEX IF EXISTS idx_planning_docs_chain_current;

CREATE UNIQUE INDEX IF NOT EXISTS idx_planning_docs_chain_current
  ON planning_documents (planning_chain_id)
  WHERE is_current = true;
