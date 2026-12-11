-- 004 临时发布（不建客户/账号档案，扫码后发布，登录态不保留）
--
-- login_mode:  account = 绑定账号档案（原有流程）
--              guest   = 临时扫码发布，account_id 为空
-- guest_label: 扫码后读到的平台昵称，仅用于列表展示与追溯

ALTER TABLE publish_task_queue
  ADD COLUMN IF NOT EXISTS login_mode varchar(20) NOT NULL DEFAULT 'account';

ALTER TABLE publish_task_queue
  ADD COLUMN IF NOT EXISTS guest_label varchar(255);

CREATE INDEX IF NOT EXISTS idx_publish_task_queue_login_mode
  ON publish_task_queue (login_mode);
