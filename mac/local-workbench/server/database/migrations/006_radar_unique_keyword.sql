-- 006 热点雷达：关键词唯一约束
-- 代码层已做重复校验，这里再加数据库唯一索引兜底。
-- 先清理历史重复（保留最早一条），避免建索引失败。

DELETE FROM radar_keywords a
USING radar_keywords b
WHERE a.keyword = b.keyword
  AND a._created_at > b._created_at;

CREATE UNIQUE INDEX IF NOT EXISTS idx_radar_keywords_keyword
  ON radar_keywords (keyword);

CREATE INDEX IF NOT EXISTS idx_radar_items_published
  ON radar_items (published_at DESC);
