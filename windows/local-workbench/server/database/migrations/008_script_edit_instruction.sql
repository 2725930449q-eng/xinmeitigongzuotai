-- 008 剪辑指令结构化 + 钩子记录
-- edit_instruction：把【剪映指令】按素材/字幕/强调/声音/节奏拆成 JSON
-- hook：记录本篇用了哪个开场钩子（用于效果复盘时对比）

ALTER TABLE scripts
  ADD COLUMN IF NOT EXISTS edit_instruction jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE scripts
  ADD COLUMN IF NOT EXISTS hook varchar(255);

CREATE INDEX IF NOT EXISTS idx_scripts_hook ON scripts (hook);
