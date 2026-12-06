-- 011 拆解回流：句式库 + 脚本关联
-- viral_phrases：拆解出的可复用句式，去重入库，供写作时引用
-- viral_works.script_id：记录这条作品是从哪篇脚本拆的

CREATE TABLE IF NOT EXISTS viral_phrases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  work_id uuid REFERENCES viral_works(id) ON DELETE CASCADE,
  text text NOT NULL,
  usage text NOT NULL DEFAULT '',
  hook_type varchar(50) NOT NULL DEFAULT '',
  enabled boolean NOT NULL DEFAULT true,
  _created_at timestamptz NOT NULL DEFAULT now(),
  _updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_viral_phrases_text ON viral_phrases (text);
CREATE INDEX IF NOT EXISTS idx_viral_phrases_created ON viral_phrases (_created_at DESC);

ALTER TABLE viral_works
  ADD COLUMN IF NOT EXISTS script_id uuid REFERENCES scripts(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_viral_works_script ON viral_works (script_id);
