-- 002 加宽标签数组元素长度：50 -> 120
-- 原因：前端可能把多个标签放到一个字符串里，50 字符容易被截断报错。
-- 该操作只是放宽限制，不删除数据，旧版本代码不受影响。
ALTER TABLE publish_task_queue
  ALTER COLUMN hashtags TYPE varchar(120)[];

ALTER TABLE account_posts
  ALTER COLUMN tags TYPE varchar(120)[];
