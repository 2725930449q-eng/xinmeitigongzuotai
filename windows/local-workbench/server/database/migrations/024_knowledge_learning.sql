-- 024 知识学习（内容方法论子导航）：上传资料 → 自动学习 → 自动分类与方法沉淀 → 全局调用
-- 增量迁移：只做加法，可重复执行；不触碰任何已有业务表（尤其不写人物志表）。

CREATE TABLE IF NOT EXISTS knowledge_docs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title varchar(300) NOT NULL DEFAULT '',
  -- 资料类型：pdf / word / excel / csv / markdown / txt / audio / video(预留) / text(直接粘贴)
  source_type varchar(20) NOT NULL DEFAULT 'txt',
  file_name varchar(255) NOT NULL DEFAULT '',
  mime_type varchar(120) NOT NULL DEFAULT '',
  file_size integer NOT NULL DEFAULT 0,
  -- 原文件保存路径（相对 LOCAL_STORAGE_DIR），删除资料时一并清理
  file_path text,
  -- 内容指纹：用于避免同一文件重复上传、重复学习（产生重复费用）
  file_hash varchar(64),
  char_count integer NOT NULL DEFAULT 0,
  -- 提取原文 / 转写文本（用于查看与检索）
  raw_text text NOT NULL DEFAULT '',
  -- 带来源定位的文本块：[{ locator: "第3页"/"04:12", text }]，供引用时给出页码或时间点
  text_blocks jsonb NOT NULL DEFAULT '[]'::jsonb,
  -- 作用范围：global 全局（默认）/ client 客户专属 / account 账号专属 / persona 个人私密
  scope varchar(20) NOT NULL DEFAULT 'global',
  -- 客户/私密/账号专属资料默认不转全局；须经人工确认才允许进入全局调用
  scope_confirmed boolean NOT NULL DEFAULT true,
  client_id uuid,
  account_id uuid,
  persona_id uuid,
  -- 来源性质：platform_rule 平台官方规则 / course_view 课程观点 / personal_experience 个人经验 / unknown 未知
  source_origin varchar(30) NOT NULL DEFAULT 'unknown',
  publisher varchar(200) NOT NULL DEFAULT '',
  -- 资料本身发布/发布日期（用于提示冲突与过时）
  source_date date,
  -- 状态：pending 排队 / processing 学习中 / completed 已完成 / failed 失败 / disabled 已停用
  status varchar(20) NOT NULL DEFAULT 'pending',
  progress varchar(200) NOT NULL DEFAULT '',
  error text NOT NULL DEFAULT '',
  -- 扫描件等解析能力提示（不阻断，明确告知原因）
  parse_note text NOT NULL DEFAULT '',
  -- 自动学习结果
  summary text NOT NULL DEFAULT '',
  -- 自动分类：[{ name, description }]
  categories jsonb NOT NULL DEFAULT '[]'::jsonb,
  -- 识别到的冲突/过时提示：[{ topic, detail, sources }]
  conflicts jsonb NOT NULL DEFAULT '[]'::jsonb,
  -- 视频学习预留
  duration_seconds integer NOT NULL DEFAULT 0,
  -- 通用/私有：失败重试次数
  attempts integer NOT NULL DEFAULT 0,
  learned_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  deleted_at timestamptz
);
CREATE INDEX IF NOT EXISTS idx_knowledge_docs_active
  ON knowledge_docs(created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_knowledge_docs_status
  ON knowledge_docs(status);
CREATE INDEX IF NOT EXISTS idx_knowledge_docs_scope
  ON knowledge_docs(scope, client_id, account_id);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_knowledge_docs_hash
  ON knowledge_docs(file_hash) WHERE file_hash IS NOT NULL AND deleted_at IS NULL;

-- 自动沉淀的「可应用方法 / 知识点」条目（不要求人工逐条建卡片，由学习任务自动生成）
CREATE TABLE IF NOT EXISTS knowledge_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  doc_id uuid NOT NULL REFERENCES knowledge_docs(id) ON DELETE CASCADE,
  -- 自动分类
  category varchar(100) NOT NULL DEFAULT '',
  title varchar(300) NOT NULL DEFAULT '',
  content text NOT NULL DEFAULT '',
  applicable_scene text NOT NULL DEFAULT '',
  -- 来源定位：页码 / 时间点 / 章节
  source_locator varchar(200) NOT NULL DEFAULT '',
  -- 来源性质（继承或细化资料）：platform_rule / course_view / personal_experience / unknown
  origin_type varchar(30) NOT NULL DEFAULT 'unknown',
  -- 资料日期（冗余，便于检索结果提示新旧）
  source_date date,
  tags jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_knowledge_items_doc
  ON knowledge_items(doc_id);
CREATE INDEX IF NOT EXISTS idx_knowledge_items_category
  ON knowledge_items(category);
