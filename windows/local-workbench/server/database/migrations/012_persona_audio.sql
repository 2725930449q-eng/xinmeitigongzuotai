-- 012 人物志素材：录音转写 + 说话人
-- speakers: [{ speaker, durationMs, count, preview }]
ALTER TABLE persona_sources
  ADD COLUMN IF NOT EXISTS speakers jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE persona_sources
  ADD COLUMN IF NOT EXISTS audio_path text;
