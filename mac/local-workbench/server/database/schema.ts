/* eslint-disable */
/** auto generated, do not edit */
import { sql } from 'drizzle-orm';
import { bigint, boolean, date, foreignKey, index, integer, jsonb, numeric, pgTable, text, uniqueIndex, uuid, varchar, customType } from "drizzle-orm/pg-core"

export const customTimestamptz = customType<{
  data: Date;
  driverData: string;
  config: { precision?: number };
}>({
  dataType(config) {
    const precision = typeof config?.precision !== 'undefined'
      ? ` (${config.precision})`
      : '';
    return `timestamptz${precision}`;
  },
  toDriver(value: Date | string | number) {
    if (value == null) return value as any;
    if (typeof value === 'number') return new Date(value).toISOString();
    if (typeof value === 'string') return value;
    if (value instanceof Date) return value.toISOString();
    throw new Error('Invalid timestamp value');
  },
  fromDriver(value: string | Date): Date {
    if (value instanceof Date) return value;
    return new Date(value);
  },
});

export const userProfile = customType<{
  data: string;
  driverData: string;
}>({
  dataType() {
    return 'user_profile';
  },
  toDriver(value: string) {
    return sql`ROW(${value})::user_profile`;
  },
  fromDriver(value: string) {
    const [userId] = value.slice(1, -1).split(',');
    return userId.trim();
  },
});

export type FileAttachment = {
  bucket_id: string;
  file_path: string;
};

export const fileAttachment = customType<{
  data: FileAttachment;
  driverData: string;
}>({
  dataType() {
    return 'file_attachment';
  },
  toDriver(value: FileAttachment) {
    return sql`ROW(${value.bucket_id},${value.file_path})::file_attachment`;
  },
  fromDriver(value: string): FileAttachment {
    const [bucketId, filePath] = value.slice(1, -1).split(',');
    return { bucket_id: bucketId.trim(), file_path: filePath.trim() };
  },
});

export function escapeLiteral(str: string): string {
  return "'" + str.replace(/'/g, "''") + "'";
}

export const userProfileArray = customType<{
  data: string[];
  driverData: string;
}>({
  dataType() {
    return 'user_profile[]';
  },
  toDriver(value: string[]) {
    if (!value || value.length === 0) {
      return sql`'{}'::user_profile[]`;
    }
    const elements = value.map(id => `ROW(${escapeLiteral(id)})::user_profile`).join(',');
    return sql.raw(`ARRAY[${elements}]::user_profile[]`);
  },
  fromDriver(value: string): string[] {
    if (!value || value === '{}') return [];
    const inner = value.slice(1, -1);
    const matches = inner.match(/\([^)]*\)/g) || [];
    return matches.map(m => m.slice(1, -1).split(',')[0].trim());
  },
});

export const fileAttachmentArray = customType<{
  data: FileAttachment[];
  driverData: string;
}>({
  dataType() {
    return 'file_attachment[]';
  },
  toDriver(value: FileAttachment[]) {
    if (!value || value.length === 0) {
      return sql`'{}'::file_attachment[]`;
    }
    const elements = value.map(f =>
      `ROW(${escapeLiteral(f.bucket_id)},${escapeLiteral(f.file_path)})::file_attachment`
    ).join(',');
    return sql.raw(`ARRAY[${elements}]::file_attachment[]`);
  },
  fromDriver(value: string): FileAttachment[] {
    if (!value || value === '{}') return [];
    const inner = value.slice(1, -1);
    const matches = inner.match(/\([^)]*\)/g) || [];
    return matches.map(m => {
      const [bucketId, filePath] = m.slice(1, -1).split(',');
      return { bucket_id: bucketId.trim(), file_path: filePath.trim() };
    });
  },
});

export const accountLoginStatus = pgTable("account_login_status", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: uuid("account_id"),
  platform: varchar("platform", { length: 20 }).notNull().default('douyin'),
  status: varchar("status", { length: 20 }).notNull().default('unknown'),
  detectedAt: customTimestamptz("detected_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  remark: text("remark"),
  // 该账号在该平台使用的独立浏览器 profile 目录，避免与其他账号串号
  profileDir: varchar("profile_dir", { length: 255 }),
  // 网页端点击「登录检测」后置为 true，本地代理下次轮询时执行检测并清除
  checkRequested: boolean("check_requested").notNull().default(false),
  // System field: Creation time (auto-filled, do not modify)
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Creator (auto-filled, do not modify)
  createdBy: userProfile("_created_by").default(sql`NULL::user_profile`),
  // System field: Update time (auto-filled, do not modify)
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Updater (auto-filled, do not modify)
  updatedBy: userProfile("_updated_by").default(sql`NULL::user_profile`),
}, (table) => [
  uniqueIndex("idx_account_login_status_account_platform").on(table.accountId, table.platform),
  index("idx_account_login_status_platform").on(table.platform),
  index("idx_account_login_status_status").on(table.status),
]);

/** 本地采集任务队列：工作台发起，本地代理用登录态执行。 */
export const reviewCollectJobs = pgTable("review_collect_jobs", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: uuid("account_id").notNull(),
  platform: varchar("platform", { length: 20 }).notNull().default('douyin'),
  mode: varchar("mode", { length: 20 }).notNull().default('full'),
  rangeStart: date("range_start"),
  rangeEnd: date("range_end"),
  status: varchar("status", { length: 20 }).notNull().default('pending'),
  message: text("message").notNull().default(''),
  logs: jsonb("logs").notNull().default([]),
  postsAdded: integer("posts_added").notNull().default(0),
  postsUpdated: integer("posts_updated").notNull().default(0),
  claimedAt: customTimestamptz("claimed_at", { precision: 3 }),
  startedAt: customTimestamptz("started_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  finishedAt: customTimestamptz("finished_at", { precision: 3 }),
}, (table) => [
  index("idx_review_collect_jobs_status").on(table.status, table.startedAt),
]);

/** 采集任务记录：用于展示进度与历史日志。 */
export const reviewSyncJobs = pgTable("review_sync_jobs", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: uuid("account_id").notNull(),
  platform: varchar("platform", { length: 20 }).notNull(),
  rangeStart: date("range_start"),
  rangeEnd: date("range_end"),
  status: varchar("status", { length: 20 }).notNull().default('running'),
  phase: varchar("phase", { length: 40 }).notNull().default(''),
  message: text("message").notNull().default(''),
  logs: jsonb("logs").notNull().default([]),
  postsFetched: integer("posts_fetched").notNull().default(0),
  postsInRange: integer("posts_in_range").notNull().default(0),
  postsAdded: integer("posts_added").notNull().default(0),
  postsSkipped: integer("posts_skipped").notNull().default(0),
  cost: numeric("cost", { precision: 10, scale: 4 }),
  startedAt: customTimestamptz("started_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  finishedAt: customTimestamptz("finished_at", { precision: 3 }),
}, (table) => [
  index("idx_review_sync_jobs_account").on(table.accountId, table.startedAt),
]);

/** 第三方数据 API 配置（单行）。 */
export const reviewApiConfig = pgTable("review_api_config", {
  id: varchar("id", { length: 32 }).primaryKey().default('default'),
  provider: varchar("provider", { length: 40 }).notNull().default('guaikei'),
  baseUrl: text("base_url").notNull().default(''),
  token: text("token").notNull().default(''),
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
});

/** 采集到的作品数据。 */
export const accountPosts = pgTable("account_posts", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: uuid("account_id").notNull(),
  platform: varchar("platform", { length: 20 }).notNull(),
  platformPostId: varchar("platform_post_id", { length: 128 }).notNull(),
  title: text("title").notNull().default(''),
  content: text("content").notNull().default(''),
  tags: varchar("tags", { length: 80 }).array().notNull().default([]),
  coverUrl: text("cover_url"),
  publishedAt: customTimestamptz("published_at", { precision: 6 }),
  plays: bigint("plays", { mode: "number" }).notNull().default(sql`0`),
  likes: bigint("likes", { mode: "number" }).notNull().default(sql`0`),
  comments: bigint("comments", { mode: "number" }).notNull().default(sql`0`),
  shares: bigint("shares", { mode: "number" }).notNull().default(sql`0`),
  collects: bigint("collects", { mode: "number" }).notNull().default(sql`0`),
  topicId: uuid("topic_id"),
  scriptId: uuid("script_id"),
  linkStatus: varchar("link_status", { length: 20 }).notNull().default('unlinked'),
  raw: jsonb("raw"),
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  uniqueIndex("uniq_account_post").on(table.accountId, table.platform, table.platformPostId),
  index("idx_account_posts_account").on(table.accountId, table.platform, table.publishedAt),
]);

/**
 * 复盘模块的平台账号绑定：把「账号档案」映射到真实的抖音/视频号账号，
 * 记录主页链接与采集到的平台侧信息。
 */
export const reviewAccountBindings = pgTable("review_account_bindings", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: uuid("account_id").notNull(),
  clientId: uuid("client_id"),
  platform: varchar("platform", { length: 20 }).notNull(),
  profileUrl: text("profile_url").notNull(),
  platformAccountId: varchar("platform_account_id", { length: 128 }),
  nickname: varchar("nickname", { length: 128 }),
  avatar: text("avatar"),
  followers: integer("followers").notNull().default(0),
  lastSyncedAt: customTimestamptz("last_synced_at", { precision: 6 }),
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  uniqueIndex("uniq_review_binding_account_platform").on(table.accountId, table.platform),
  index("idx_review_binding_client").on(table.clientId),
]);

export const publishTaskQueue = pgTable("publish_task_queue", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: uuid("account_id"),
  // account = 绑定账号档案；guest = 临时扫码发布（不建档案，登录态不保留）
  loginMode: varchar("login_mode", { length: 20 }).notNull().default('account'),
  // 扫码后读到的平台昵称，仅用于展示与追溯
  guestLabel: varchar("guest_label", { length: 255 }),
  platform: varchar("platform", { length: 20 }).notNull().default('douyin'),
  videoPath: text("video_path").notNull(),
  title: varchar("title", { length: 255 }).notNull(),
  description: text("description").notNull(),
  hashtags: varchar("hashtags", { length: 50 }).array().notNull().default([]),
  visibility: varchar("visibility", { length: 20 }).notNull().default('public'),
  scheduledTime: customTimestamptz("scheduled_time", { precision: 6 }),
  status: varchar("status", { length: 20 }).notNull().default('pending'),
  /**
   * @type { workTitle?: string; workUrl?: string; workId?: string; extra?: Record<string, unknown> }
   */
  result: jsonb("result").notNull().default('{}'),
  failureReason: text("failure_reason"),
  // 主任务/子任务：parentId 为空表示主任务（或历史单平台任务）
  parentId: uuid("parent_id"),
  // 主任务记录本次要发的平台集合；子任务只用 platform 单值
  platforms: varchar("platforms", { length: 20 }).array().notNull().default([]),
  // 关联选题与脚本，用于发布成功后回写发布管理
  topicId: uuid("topic_id"),
  scriptId: uuid("script_id"),
  // 演练模式：走完整流程但不真正点发布
  drill: boolean("drill").notNull().default(false),
  workGroupId: uuid("work_group_id"),
  attempts: integer("attempts").notNull().default(0),
  startedAt: customTimestamptz("started_at", { precision: 6 }),
  finishedAt: customTimestamptz("finished_at", { precision: 6 }),
  // System field: Creation time (auto-filled, do not modify)
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Creator (auto-filled, do not modify)
  createdBy: userProfile("_created_by").default(sql`NULL::user_profile`),
  // System field: Update time (auto-filled, do not modify)
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Updater (auto-filled, do not modify)
  updatedBy: userProfile("_updated_by").default(sql`NULL::user_profile`),
}, (table) => [
  index("idx_publish_task_queue_status").on(table.status),
  index("idx_publish_task_queue_platform").on(table.platform),
  index("idx_publish_task_queue_account_id").on(table.accountId),
  index("idx_publish_task_queue_scheduled_time").on(table.scheduledTime),
]);

export const accountDocuments = pgTable("account_documents", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: uuid("account_id").notNull(),
  fileName: varchar("file_name", { length: 255 }).notNull(),
  fileType: varchar("file_type", { length: 50 }).notNull().default('other'),
  fileSize: integer("file_size").notNull().default(0),
  fileUrl: text("file_url"),
  filePath: text("file_path"),
  bucketId: varchar("bucket_id", { length: 100 }),
  parsedText: text("parsed_text"),
  parseStatus: varchar("parse_status", { length: 20 }).notNull().default('pending'),
  parseError: text("parse_error"),
  // System field: Creation time (auto-filled, do not modify)
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Creator (auto-filled, do not modify)
  createdBy: userProfile("_created_by").default(sql`NULL::user_profile`),
  // System field: Update time (auto-filled, do not modify)
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Updater (auto-filled, do not modify)
  updatedBy: userProfile("_updated_by").default(sql`NULL::user_profile`),
}, (table) => [
  index("idx_account_documents_account_id").on(table.accountId),
  index("idx_account_documents_account_created").on(table.accountId, table.createdAt),
  foreignKey({
    columns: [table.accountId],
    foreignColumns: [accounts.id],
    name: "account_documents_account_id_fkey",
  }).onDelete("cascade"),
]);

export const clientDocuments = pgTable("client_documents", {
  id: uuid("id").primaryKey().defaultRandom(),
  clientId: uuid("client_id").notNull(),
  fileName: varchar("file_name", { length: 255 }).notNull(),
  fileType: varchar("file_type", { length: 50 }).notNull().default('other'),
  fileSize: integer("file_size").notNull().default(0),
  fileUrl: text("file_url"),
  filePath: text("file_path"),
  bucketId: varchar("bucket_id", { length: 100 }),
  parsedText: text("parsed_text"),
  parseStatus: varchar("parse_status", { length: 20 }).notNull().default('pending'),
  parseError: text("parse_error"),
  // System field: Creation time (auto-filled, do not modify)
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Creator (auto-filled, do not modify)
  createdBy: userProfile("_created_by").default(sql`NULL::user_profile`),
  // System field: Update time (auto-filled, do not modify)
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Updater (auto-filled, do not modify)
  updatedBy: userProfile("_updated_by").default(sql`NULL::user_profile`),
}, (table) => [
  index("idx_client_documents_client_id").on(table.clientId),
  index("idx_client_documents_client_created").on(table.clientId, table.createdAt),
  foreignKey({
    columns: [table.clientId],
    foreignColumns: [clients.id],
    name: "client_documents_client_id_fkey",
  }).onDelete("cascade"),
]);

export const planConversationMessages = pgTable("plan_conversation_messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  planId: uuid("plan_id").notNull(),
  role: varchar("role", { length: 20 }).notNull(),
  content: text("content").notNull(),
  // System field: Creation time (auto-filled, do not modify)
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Creator (auto-filled, do not modify)
  createdBy: userProfile("_created_by").default(sql`NULL::user_profile`),
  // System field: Update time (auto-filled, do not modify)
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Updater (auto-filled, do not modify)
  updatedBy: userProfile("_updated_by").default(sql`NULL::user_profile`),
}, (table) => [
  index("idx_plan_conversation_messages_plan_id").on(table.planId),
  index("idx_plan_conversation_messages_plan_created").on(table.planId, table.createdAt),
  foreignKey({
    columns: [table.planId],
    foreignColumns: [plans.id],
    name: "plan_conversation_messages_plan_id_fkey",
  }).onDelete("cascade"),
]);

export const reviews = pgTable("reviews", {
  id: uuid("id").primaryKey().defaultRandom(),
  publishId: uuid("publish_id"),
  accountId: uuid("account_id").notNull(),
  period: varchar("period", { length: 100 }).notNull(),
  summary: text("summary").notNull(),
  /**
   * @type { totalViews: number; totalLikes: number; totalComments: number; totalShares: number; followersGained: number; avgCompletionRate: number; hitCount: number; contentCount: number }
   */
  dataAnalysis: jsonb("data_analysis").notNull().default('{}'),
  insights: text("insights").array().notNull().default([]),
  suggestions: text("suggestions").array().notNull().default([]),
  aiGenerated: boolean("ai_generated").notNull().default(false),
  // System field: Creation time (auto-filled, do not modify)
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Creator (auto-filled, do not modify)
  createdBy: userProfile("_created_by").default(sql`NULL::user_profile`),
  // System field: Update time (auto-filled, do not modify)
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Updater (auto-filled, do not modify)
  updatedBy: userProfile("_updated_by").default(sql`NULL::user_profile`),
}, (table) => [
  foreignKey({
    columns: [table.accountId],
    foreignColumns: [accounts.id],
    name: "reviews_account_id_fkey",
  }).onDelete("cascade"),
  foreignKey({
    columns: [table.publishId],
    foreignColumns: [publishItems.id],
    name: "reviews_publish_id_fkey",
  }).onDelete("set null"),
]);

export const publishItems = pgTable("publish_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  scriptId: uuid("script_id"),
  topicId: uuid("topic_id"),
  accountId: uuid("account_id").notNull(),
  platforms: varchar("platforms", { length: 50 }).array().notNull().default([]),
  scheduledTime: customTimestamptz("scheduled_time", { precision: 6 }),
  publishedTime: customTimestamptz("published_time", { precision: 6 }),
  status: varchar("status", { length: 50 }).notNull().default('draft'),
  /**
   * @type { views: number; likes: number; comments: number; shares: number; followersGained: number; completionRate: number }
   */
  publishData: jsonb("publish_data"),
  // 来源发布任务，用于避免重复回写日历
  sourceTaskId: uuid("source_task_id"),
  /** 各平台独立发布状态（platform -> status） */
  platformStatus: jsonb("platform_status").notNull().default('{}'),
  // System field: Creation time (auto-filled, do not modify)
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Creator (auto-filled, do not modify)
  createdBy: userProfile("_created_by").default(sql`NULL::user_profile`),
  // System field: Update time (auto-filled, do not modify)
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Updater (auto-filled, do not modify)
  updatedBy: userProfile("_updated_by").default(sql`NULL::user_profile`),
}, (table) => [
  foreignKey({
    columns: [table.accountId],
    foreignColumns: [accounts.id],
    name: "publish_items_account_id_fkey",
  }).onDelete("cascade"),
  foreignKey({
    columns: [table.topicId],
    foreignColumns: [topics.id],
    name: "publish_items_topic_id_fkey",
  }).onDelete("set null"),
  foreignKey({
    columns: [table.scriptId],
    foreignColumns: [scripts.id],
    name: "publish_items_script_id_fkey",
  }).onDelete("set null"),
]);

export const editingTasks = pgTable("editing_tasks", {
  id: uuid("id").primaryKey().defaultRandom(),
  scriptId: uuid("script_id").notNull(),
  accountId: uuid("account_id").notNull(),
  taskName: varchar("task_name", { length: 255 }).notNull(),
  assignee: varchar("assignee", { length: 255 }),
  deadline: customTimestamptz("deadline", { precision: 6 }),
  status: varchar("status", { length: 50 }).notNull().default('pending'),
  remark: text("remark"),
  // System field: Creation time (auto-filled, do not modify)
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Creator (auto-filled, do not modify)
  createdBy: userProfile("_created_by").default(sql`NULL::user_profile`),
  // System field: Update time (auto-filled, do not modify)
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Updater (auto-filled, do not modify)
  updatedBy: userProfile("_updated_by").default(sql`NULL::user_profile`),
}, (table) => [
  foreignKey({
    columns: [table.accountId],
    foreignColumns: [accounts.id],
    name: "editing_tasks_account_id_fkey",
  }).onDelete("cascade"),
  foreignKey({
    columns: [table.scriptId],
    foreignColumns: [scripts.id],
    name: "editing_tasks_script_id_fkey",
  }).onDelete("cascade"),
]);

export const materials = pgTable("materials", {
  id: uuid("id").primaryKey().defaultRandom(),
  scriptId: uuid("script_id"),
  topicId: uuid("topic_id"),
  accountId: uuid("account_id").notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  type: varchar("type", { length: 50 }).notNull().default('image'),
  url: text("url"),
  description: text("description"),
  status: varchar("status", { length: 50 }).notNull().default('pending'),
  // System field: Creation time (auto-filled, do not modify)
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Creator (auto-filled, do not modify)
  createdBy: userProfile("_created_by").default(sql`NULL::user_profile`),
  // System field: Update time (auto-filled, do not modify)
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Updater (auto-filled, do not modify)
  updatedBy: userProfile("_updated_by").default(sql`NULL::user_profile`),
}, (table) => [
  foreignKey({
    columns: [table.accountId],
    foreignColumns: [accounts.id],
    name: "materials_account_id_fkey",
  }).onDelete("cascade"),
  foreignKey({
    columns: [table.topicId],
    foreignColumns: [topics.id],
    name: "materials_topic_id_fkey",
  }).onDelete("set null"),
  foreignKey({
    columns: [table.scriptId],
    foreignColumns: [scripts.id],
    name: "materials_script_id_fkey",
  }).onDelete("set null"),
]);

export const scripts = pgTable("scripts", {
  id: uuid("id").primaryKey().defaultRandom(),
  topicId: uuid("topic_id"),
  accountId: uuid("account_id").notNull(),
  scriptType: varchar("script_type", { length: 50 }).notNull().default('video_on_camera'),
  title: varchar("title", { length: 255 }).notNull(),
  content: text("content").notNull(),
  durationSeconds: integer("duration_seconds"),
  shotCount: integer("shot_count"),
  /** @type {{ material: string; subtitle: string; emphasis: string; audio: string; rhythm: string; raw: string }} */
  editInstruction: jsonb("edit_instruction").notNull().default('{}'),
  hook: varchar("hook", { length: 255 }),
  /** @type {{ plays: number; likes: number; comments: number; shares: number; collects: number; score: number; postId: string | null; platform: string | null; publishedAt: string | null; syncedAt: string }} */
  performance: jsonb("performance").notNull().default('{}'),
  performanceUpdatedAt: customTimestamptz("performance_updated_at", { precision: 3 }),
  status: varchar("status", { length: 50 }).notNull().default('pending'),
  aiGenerated: boolean("ai_generated").notNull().default(false),
  /** AI 生成完成并定稿入库时的原始初稿快照（只写一次；人工编辑/AI 改稿不得覆盖） */
  aiDraftContent: text("ai_draft_content"),
  /** 结构化摘要（≤120 字，用于近 30 天滚动台账去重与防撞梗） */
  summary: text("summary"),
  /** 五维去 AI 味评分、命中项、是否触发修补、合规词提醒、最终采纳版本 */
  qualityReport: jsonb("quality_report").notNull().default('{}'),
  // System field: Creation time (auto-filled, do not modify)
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Creator (auto-filled, do not modify)
  createdBy: userProfile("_created_by").default(sql`NULL::user_profile`),
  // System field: Update time (auto-filled, do not modify)
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Updater (auto-filled, do not modify)
  updatedBy: userProfile("_updated_by").default(sql`NULL::user_profile`),
}, (table) => [
  foreignKey({
    columns: [table.accountId],
    foreignColumns: [accounts.id],
    name: "scripts_account_id_fkey",
  }).onDelete("cascade"),
  foreignKey({
    columns: [table.topicId],
    foreignColumns: [topics.id],
    name: "scripts_topic_id_fkey",
  }).onDelete("set null"),
]);

export const accountMemories = pgTable("account_memories", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: uuid("account_id").notNull(),
  /** strategy 阶段策略 / preference 表达偏好 / taboo 禁用话题或词 / fact 业务事实补充 / diff_learning 改稿沉淀 */
  category: varchar("category", { length: 32 }).notNull(),
  content: text("content").notNull(),
  /** manual 人工新增 / script_diff 改稿沉淀 / review 复盘沉淀 */
  source: varchar("source", { length: 32 }).notNull().default('manual'),
  /** 可选，关联脚本 ID 或复盘 ID */
  sourceId: uuid("source_id"),
  /** pending 待人工确认 / active 生效中 / disabled 已停用 */
  status: varchar("status", { length: 20 }).notNull().default('active'),
  pinned: boolean("pinned").notNull().default(false),
  // System field: Creation time (auto-filled, do not modify)
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Update time (auto-filled, do not modify)
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_account_memories_account_status").on(table.accountId, table.status, table.pinned),
  foreignKey({
    columns: [table.accountId],
    foreignColumns: [accounts.id],
    name: "account_memories_account_id_fkey",
  }).onDelete("cascade"),
]);

export const topics = pgTable("topics", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: uuid("account_id").notNull(),
  title: varchar("title", { length: 255 }).notNull(),
  contentFormat: varchar("content_format", { length: 50 }).notNull().default('video_on_camera'),
  coreHook: text("core_hook").notNull(),
  suggestedPublishTime: customTimestamptz("suggested_publish_time", { precision: 6 }),
  status: varchar("status", { length: 50 }).notNull().default('pending'),
  aiGenerated: boolean("ai_generated").notNull().default(false),
  // System field: Creation time (auto-filled, do not modify)
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Creator (auto-filled, do not modify)
  createdBy: userProfile("_created_by").default(sql`NULL::user_profile`),
  // System field: Update time (auto-filled, do not modify)
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Updater (auto-filled, do not modify)
  updatedBy: userProfile("_updated_by").default(sql`NULL::user_profile`),
}, (table) => [
  foreignKey({
    columns: [table.accountId],
    foreignColumns: [accounts.id],
    name: "topics_account_id_fkey",
  }).onDelete("cascade"),
]);

export const plans = pgTable("plans", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: uuid("account_id").notNull(),
  clientId: uuid("client_id"),
  title: varchar("title", { length: 255 }).notNull(),
  goal: text("goal").notNull(),
  /**
   * @type { name: string; duration: string; focus: string; contentCount: number; kpi: string }[]
   */
  stages: jsonb("stages").notNull().default('[]'),
  status: varchar("status", { length: 50 }).notNull().default('pending'),
  aiGenerated: boolean("ai_generated").notNull().default(false),
  // 同一账号同一时刻仅一份生效方案；version 用于保存乐观锁冲突检测
  isActive: boolean("is_active").notNull().default(false),
  version: integer("version").notNull().default(1),
  summary: text("summary").notNull(),
  /**
   * @type { goal: string; period: string; kpi: string }
   */
  goalBreakdown: jsonb("goal_breakdown").notNull().default('{}'),
  /**
   * @type { wechatStrategy: string; douyinStrategy: string }
   */
  audiencePlatform: jsonb("audience_platform").notNull().default('{}'),
  /**
   * @type { topicDirections: string; contentFormats: string; contentMix: string; publishRhythm: string }
   */
  contentSystem: jsonb("content_system").notNull().default('{}'),
  /**
   * @type { executionChain: string; metricBaseline: string; reviewCycle: string }
   */
  executionReview: jsonb("execution_review").notNull().default('{}'),
  // System field: Creation time (auto-filled, do not modify)
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Creator (auto-filled, do not modify)
  createdBy: userProfile("_created_by").default(sql`NULL::user_profile`),
  // System field: Update time (auto-filled, do not modify)
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Updater (auto-filled, do not modify)
  updatedBy: userProfile("_updated_by").default(sql`NULL::user_profile`),
}, (table) => [
  foreignKey({
    columns: [table.clientId],
    foreignColumns: [clients.id],
    name: "plans_client_id_fkey",
  }).onDelete("set null"),
  foreignKey({
    columns: [table.accountId],
    foreignColumns: [accounts.id],
    name: "plans_account_id_fkey",
  }).onDelete("cascade"),
]);

export const clients = pgTable("clients", {
  id: uuid("id").primaryKey().defaultRandom(),
  clientName: varchar("client_name", { length: 255 }).notNull(),
  industry: varchar("industry", { length: 255 }).notNull(),
  businessProduct: text("business_product").notNull(),
  targetAudience: text("target_audience").notNull(),
  coreSellingPoints: text("core_selling_points").notNull(),
  recentPromotionGoals: text("recent_promotion_goals").notNull(),
  budgetResources: text("budget_resources").notNull(),
  complianceTaboos: text("compliance_taboos").notNull(),
  contactPerson: varchar("contact_person", { length: 255 }).notNull(),
  remark: text("remark").notNull(),
  currentSituation: text("current_situation").notNull(),
  targetResult: text("target_result").notNull(),
  clientThoughts: text("client_thoughts").notNull(),
  /**
   * @type { overview: string; business: string; targets: string; keyInfo: string; todoList: string[] }
   */
  kbSummary: jsonb("kb_summary").notNull().default('{}'),
  kbSynced: boolean("kb_synced").notNull().default(false),
  kbUpdatedAt: customTimestamptz("kb_updated_at", { precision: 6 }),
  // System field: Creation time (auto-filled, do not modify)
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Creator (auto-filled, do not modify)
  createdBy: userProfile("_created_by").default(sql`NULL::user_profile`),
  // System field: Update time (auto-filled, do not modify)
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Updater (auto-filled, do not modify)
  updatedBy: userProfile("_updated_by").default(sql`NULL::user_profile`),
});

// ===== 人物志（Persona）：录音/转写蒸馏出的人格卡、事件与原话 =====

export const personas = pgTable("personas", {
  id: uuid("id").primaryKey().defaultRandom(),
  clientId: uuid("client_id"),
  name: varchar("name", { length: 100 }).notNull(),
  role: varchar("role", { length: 100 }).notNull().default(''),
  positioning: text("positioning").notNull().default(''),
  summary: text("summary").notNull().default(''),
  /** @type {{ point: string; evidence: string }[]} */
  valuesJson: jsonb("values_json").notNull().default('[]'),
  /** @type {{ name: string; situation: string; action: string; basis: string; evidence: string }[]} */
  patternsJson: jsonb("patterns_json").notNull().default('[]'),
  /** @type {{ sentence: string; words: string[]; catchphrases: string[]; taboo: string[] }} */
  styleJson: jsonb("style_json").notNull().default('{}'),
  status: varchar("status", { length: 20 }).notNull().default('active'),
  cardUpdatedAt: customTimestamptz("card_updated_at", { precision: 3 }),
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [index("idx_personas_client").on(table.clientId)]);

export const personaSources = pgTable("persona_sources", {
  id: uuid("id").primaryKey().defaultRandom(),
  personaId: uuid("persona_id").notNull(),
  title: varchar("title", { length: 200 }).notNull(),
  kind: varchar("kind", { length: 20 }).notNull().default('text'),
  mainSpeaker: varchar("main_speaker", { length: 50 }).notNull().default(''),
  occurredAt: customTimestamptz("occurred_at", { precision: 3 }),
  rawText: text("raw_text").notNull(),
  /** @type {{ speaker: string; durationMs: number; count: number; preview: string }[]} */
  speakers: jsonb("speakers").notNull().default('[]'),
  audioPath: text("audio_path"),
  status: varchar("status", { length: 20 }).notNull().default('pending'),
  progress: varchar("progress", { length: 200 }).notNull().default(''),
  error: text("error"),
  distilledAt: customTimestamptz("distilled_at", { precision: 3 }),
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_persona_sources_persona").on(table.personaId, table.createdAt),
  foreignKey({
    columns: [table.personaId],
    foreignColumns: [personas.id],
    name: "persona_sources_persona_id_fkey",
  }).onDelete("cascade"),
]);

export const personaEpisodes = pgTable("persona_episodes", {
  id: uuid("id").primaryKey().defaultRandom(),
  personaId: uuid("persona_id").notNull(),
  sourceId: uuid("source_id"),
  occurredAt: customTimestamptz("occurred_at", { precision: 3 }),
  scene: varchar("scene", { length: 200 }).notNull().default(''),
  problem: text("problem").notNull().default(''),
  action: text("action").notNull().default(''),
  basis: text("basis").notNull().default(''),
  result: text("result").notNull().default(''),
  lesson: text("lesson").notNull().default(''),
  visibility: varchar("visibility", { length: 20 }).notNull().default('abstract'),
  evidence: text("evidence").notNull().default(''),
  tags: jsonb("tags").notNull().default('[]'),
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_persona_episodes_persona").on(table.personaId, table.createdAt),
  foreignKey({
    columns: [table.personaId],
    foreignColumns: [personas.id],
    name: "persona_episodes_persona_id_fkey",
  }).onDelete("cascade"),
  foreignKey({
    columns: [table.sourceId],
    foreignColumns: [personaSources.id],
    name: "persona_episodes_source_id_fkey",
  }).onDelete("cascade"),
]);

export const personaQuotes = pgTable("persona_quotes", {
  id: uuid("id").primaryKey().defaultRandom(),
  personaId: uuid("persona_id").notNull(),
  sourceId: uuid("source_id"),
  quote: text("quote").notNull(),
  context: text("context").notNull().default(''),
  tags: jsonb("tags").notNull().default('[]'),
  uses: integer("uses").notNull().default(0),
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_persona_quotes_persona").on(table.personaId, table.createdAt),
  foreignKey({
    columns: [table.personaId],
    foreignColumns: [personas.id],
    name: "persona_quotes_persona_id_fkey",
  }).onDelete("cascade"),
  foreignKey({
    columns: [table.sourceId],
    foreignColumns: [personaSources.id],
    name: "persona_quotes_source_id_fkey",
  }).onDelete("cascade"),
]);

export const accounts = pgTable("accounts", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountName: varchar("account_name", { length: 255 }).notNull(),
  monetizationType: varchar("monetization_type", { length: 50 }).notNull().default('ecommerce'),
  platform: varchar("platform", { length: 50 }).notNull().default('douyin'),
  accountPositioning: text("account_positioning").notNull(),
  contentCategory: varchar("content_category", { length: 255 }).notNull(),
  contentTypeFocus: varchar("content_type_focus", { length: 100 }).notNull(),
  targetAudience: text("target_audience").notNull(),
  remark: text("remark").notNull(),
  currentFollowers: integer("current_followers").notNull().default(0),
  updateFrequency: varchar("update_frequency", { length: 100 }).notNull(),
  personaStyle: text("persona_style").notNull(),
  historicalHits: text("historical_hits").notNull(),
  competitorAccounts: text("competitor_accounts").notNull(),
  aiTopicSuggestions: text("ai_topic_suggestions").notNull(),
  clientId: uuid("client_id"),
  personaId: uuid("persona_id"),
  recentPromotionGoals: text("recent_promotion_goals").notNull(),
  targetResult: text("target_result").notNull(),
  clientThoughts: text("client_thoughts").notNull(),
  complianceTaboos: text("compliance_taboos").notNull(),
  /**
   * @type { overview: string; positioning: string; audience: string; goals: string; compliance: string; todoList: { item: string; priority: string }[] }
   */
  kbSummary: jsonb("kb_summary").notNull().default('{}'),
  /**
   * 5参数节奏与策略卡（活参数，选题与脚本生成自动读取）
   * @type { publishFrequency?: string; publishTimeSlots?: string; pillarMix?: string; formatMix?: string; validationFocus?: string }
   */
  operationStrategy: jsonb("operation_strategy").notNull().default('{}'),
  /** 结构化发布排期规则（频率模式/偏好时间/生效日期/平台/提醒开关/暂停） */
  publishRule: jsonb("publish_rule").notNull().default('{}'),
  /** 差异化特点与信任背书（原立项方案 4 项迁入） */
  differentiation: text("differentiation").notNull().default(''),
  /** 商业转化目标及引导方式（原立项方案转化承接路径迁入） */
  conversionGuide: text("conversion_guide").notNull().default(''),
  /** 出镜与配合边界（原立项方案迁入） */
  appearanceBoundary: text("appearance_boundary").notNull().default(''),
  /** 竞争与趋势（原立项方案迁入） */
  competitionTrend: text("competition_trend").notNull().default(''),
  /** 平台适配与平台运营策略（原立项方案双平台策略迁入） */
  platformStrategy: text("platform_strategy").notNull().default(''),
  kbSynced: boolean("kb_synced").notNull().default(false),
  kbUpdatedAt: customTimestamptz("kb_updated_at", { precision: 6 }),
  // System field: Creation time (auto-filled, do not modify)
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Creator (auto-filled, do not modify)
  createdBy: userProfile("_created_by").default(sql`NULL::user_profile`),
  // System field: Update time (auto-filled, do not modify)
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Updater (auto-filled, do not modify)
  updatedBy: userProfile("_updated_by").default(sql`NULL::user_profile`),
}, (table) => [
  index("idx_accounts_client_id").on(table.clientId),
  index("idx_accounts_persona").on(table.personaId),
  foreignKey({
    columns: [table.personaId],
    foreignColumns: [personas.id],
    name: "accounts_persona_id_fkey",
  }).onDelete("set null"),
  foreignKey({
    columns: [table.clientId],
    foreignColumns: [clients.id],
    name: "accounts_client_id_fkey",
  }).onDelete("set null"),
]);

// ===== 热点雷达：关键词订阅 + 抓取结果 =====

export const radarKeywords = pgTable("radar_keywords", {
  id: uuid("id").primaryKey().defaultRandom(),
  keyword: varchar("keyword", { length: 100 }).notNull(),
  clientId: uuid("client_id"),
  accountId: uuid("account_id"),
  enabled: boolean("enabled").notNull().default(true),
  lastRunAt: customTimestamptz("last_run_at", { precision: 3 }),
  lastRunCount: integer("last_run_count").notNull().default(0),
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_radar_keywords_enabled").on(table.enabled),
  foreignKey({
    columns: [table.clientId],
    foreignColumns: [clients.id],
    name: "radar_keywords_client_id_fkey",
  }).onDelete("set null"),
  foreignKey({
    columns: [table.accountId],
    foreignColumns: [accounts.id],
    name: "radar_keywords_account_id_fkey",
  }).onDelete("set null"),
]);

export const radarItems = pgTable("radar_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  keywordId: uuid("keyword_id"),
  clientId: uuid("client_id"),
  accountId: uuid("account_id"),
  title: varchar("title", { length: 500 }).notNull(),
  url: text("url").notNull(),
  urlHash: varchar("url_hash", { length: 64 }).notNull(),
  snippet: text("snippet").notNull().default(''),
  summary: text("summary").notNull().default(''),
  siteName: varchar("site_name", { length: 200 }).notNull().default(''),
  publishedAt: customTimestamptz("published_at", { precision: 3 }),
  rerankScore: numeric("rerank_score", { precision: 4, scale: 2 }),
  authority: integer("authority"),
  relevance: numeric("relevance", { precision: 4, scale: 2 }).notNull().default('0'),
  status: varchar("status", { length: 20 }).notNull().default('new'),
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  uniqueIndex("idx_radar_items_url_hash").on(table.urlHash),
  index("idx_radar_items_status").on(table.status, table.createdAt),
  index("idx_radar_items_keyword").on(table.keywordId, table.createdAt),
  foreignKey({
    columns: [table.keywordId],
    foreignColumns: [radarKeywords.id],
    name: "radar_items_keyword_id_fkey",
  }).onDelete("set null"),
  foreignKey({
    columns: [table.clientId],
    foreignColumns: [clients.id],
    name: "radar_items_client_id_fkey",
  }).onDelete("set null"),
  foreignKey({
    columns: [table.accountId],
    foreignColumns: [accounts.id],
    name: "radar_items_account_id_fkey",
  }).onDelete("set null"),
]);

// ===== 内容方法论：系统 / 客户 / 账号 三层 =====

export const writingMethods = pgTable("writing_methods", {
  id: uuid("id").primaryKey().defaultRandom(),
  scope: varchar("scope", { length: 20 }).notNull().default('system'),
  clientId: uuid("client_id"),
  accountId: uuid("account_id"),
  name: varchar("name", { length: 100 }).notNull().default(''),
  config: jsonb("config").notNull().default('{}'),
  enabled: boolean("enabled").notNull().default(true),
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  foreignKey({
    columns: [table.clientId],
    foreignColumns: [clients.id],
    name: "writing_methods_client_id_fkey",
  }).onDelete("cascade"),
  foreignKey({
    columns: [table.accountId],
    foreignColumns: [accounts.id],
    name: "writing_methods_account_id_fkey",
  }).onDelete("cascade"),
]);

// ===== 爆款拆解：作品库 + 拆解卡 =====

export const viralWorks = pgTable("viral_works", {
  id: uuid("id").primaryKey().defaultRandom(),
  title: varchar("title", { length: 300 }).notNull().default(''),
  platform: varchar("platform", { length: 20 }).notNull().default(''),
  sourceType: varchar("source_type", { length: 20 }).notNull().default('text'),
  accountId: uuid("account_id"),
  filePath: text("file_path"),
  scriptId: uuid("script_id"),
  transcript: text("transcript").notNull().default(''),
  metrics: jsonb("metrics").notNull().default('{}'),
  status: varchar("status", { length: 20 }).notNull().default('pending'),
  progress: varchar("progress", { length: 200 }).notNull().default(''),
  error: text("error"),
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_viral_works_status").on(table.status, table.createdAt),
  index("idx_viral_works_account").on(table.accountId),
  foreignKey({
    columns: [table.accountId],
    foreignColumns: [accounts.id],
    name: "viral_works_account_id_fkey",
  }).onDelete("set null"),
]);

export const viralBreakdowns = pgTable("viral_breakdowns", {
  id: uuid("id").primaryKey().defaultRandom(),
  workId: uuid("work_id").notNull(),
  hookType: varchar("hook_type", { length: 50 }).notNull().default(''),
  hookText: text("hook_text").notNull().default(''),
  hookWhy: text("hook_why").notNull().default(''),
  structure: jsonb("structure").notNull().default('[]'),
  painPoints: jsonb("pain_points").notNull().default('[]'),
  evidence: jsonb("evidence").notNull().default('[]'),
  emotions: jsonb("emotions").notNull().default('[]'),
  phrases: jsonb("phrases").notNull().default('[]'),
  whyViral: text("why_viral").notNull().default(''),
  model: varchar("model", { length: 100 }),
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_viral_breakdowns_work").on(table.workId),
  foreignKey({
    columns: [table.workId],
    foreignColumns: [viralWorks.id],
    name: "viral_breakdowns_work_id_fkey",
  }).onDelete("cascade"),
]);

export const viralPhrases = pgTable("viral_phrases", {
  id: uuid("id").primaryKey().defaultRandom(),
  workId: uuid("work_id"),
  text: text("text").notNull(),
  usage: text("usage").notNull().default(''),
  hookType: varchar("hook_type", { length: 50 }).notNull().default(''),
  enabled: boolean("enabled").notNull().default(true),
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  uniqueIndex("idx_viral_phrases_text").on(table.text),
  index("idx_viral_phrases_created").on(table.createdAt),
  foreignKey({
    columns: [table.workId],
    foreignColumns: [viralWorks.id],
    name: "viral_phrases_work_id_fkey",
  }).onDelete("cascade"),
]);

export const feishuConfig = pgTable("feishu_config", {
  id: uuid("id").primaryKey().defaultRandom(),
  appId: varchar("app_id", { length: 100 }).notNull(),
  appSecret: varchar("app_secret", { length: 255 }).notNull(),
  baseToken: varchar("base_token", { length: 100 }).notNull(),
  isConfigured: boolean("is_configured").notNull().default(false),
  // System field: Creation time (auto-filled, do not modify)
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Creator (auto-filled, do not modify)
  createdBy: userProfile("_created_by").default(sql`NULL::user_profile`),
  // System field: Update time (auto-filled, do not modify)
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Updater (auto-filled, do not modify)
  updatedBy: userProfile("_updated_by").default(sql`NULL::user_profile`),
});

// ===== 本地发布代理扩展表 =====

/** 发布任务执行日志：按任务分片保存，供网页实时查看与事后排查。 */
export const publishTaskLogs = pgTable("publish_task_logs", {
  id: uuid("id").primaryKey().defaultRandom(),
  taskId: uuid("task_id").notNull(),
  level: varchar("level", { length: 16 }).notNull().default('info'),
  message: text("message").notNull(),
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_publish_task_logs_task_created").on(table.taskId, table.createdAt),
]);

// table aliases
export const accountDocumentsTable = accountDocuments;
export const accountLoginStatusTable = accountLoginStatus;
export const accountsTable = accounts;
export const personasTable = personas;

// ==================== 热点采集（采集端推送） ====================

export const hotSources = pgTable("hot_sources", {
  id: uuid("id").primaryKey().defaultRandom(),
  platform: varchar("platform", { length: 32 }).notNull(),
  listType: varchar("list_type", { length: 32 }).notNull().default("hot"),
  enabled: boolean("enabled").notNull().default(true),
  topN: integer("top_n").notNull().default(100),
  intervalMinutes: integer("interval_minutes").notNull().default(30),
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  uniqueIndex("idx_hot_sources_platform_list").on(table.platform, table.listType),
]);

export const hotRuns = pgTable("hot_runs", {
  id: uuid("id").primaryKey().defaultRandom(),
  agentId: varchar("agent_id", { length: 100 }).notNull().default(""),
  platform: varchar("platform", { length: 32 }).notNull(),
  listType: varchar("list_type", { length: 32 }).notNull().default("hot"),
  startedAt: customTimestamptz("started_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  finishedAt: customTimestamptz("finished_at", { precision: 3 }),
  itemCount: integer("item_count").notNull().default(0),
  status: varchar("status", { length: 20 }).notNull().default("running"),
  error: text("error").notNull().default(""),
}, (table) => [
  index("idx_hot_runs_platform_time").on(table.platform, table.startedAt),
]);

export const hotItems = pgTable("hot_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  platform: varchar("platform", { length: 32 }).notNull(),
  listType: varchar("list_type", { length: 32 }).notNull().default("hot"),
  externalId: varchar("external_id", { length: 200 }).notNull(),
  rank: integer("rank"),
  title: varchar("title", { length: 500 }).notNull(),
  url: text("url").notNull().default(""),
  heat: integer("heat"),
  summary: text("summary").notNull().default(""),
  author: varchar("author", { length: 200 }),
  publishedAt: customTimestamptz("published_at", { precision: 3 }),
  firstSeenAt: customTimestamptz("first_seen_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  lastSeenAt: customTimestamptz("last_seen_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  tags: jsonb("tags").notNull().default(sql`'[]'::jsonb`),
  // content = 作品；topic = 话题（热榜里的 #话题#）
  itemKind: varchar("item_kind", { length: 20 }).notNull().default("content"),
  // 话题量：{ read_count?: number, discuss_count?: number, ... }，暂无则 null
  topicStats: jsonb("topic_stats"),
  raw: jsonb("raw").notNull().default(sql`'{}'::jsonb`),
}, (table) => [
  uniqueIndex("idx_hot_items_platform_external").on(table.platform, table.externalId),
  index("idx_hot_items_kind").on(table.itemKind),
  index("idx_hot_items_platform_rank").on(table.platform, table.lastSeenAt, table.rank),
  index("idx_hot_items_title").on(table.title),
]);

export const hotItemMetrics = pgTable("hot_item_metrics", {
  id: uuid("id").primaryKey().defaultRandom(),
  platform: varchar("platform", { length: 32 }).notNull(),
  externalId: varchar("external_id", { length: 200 }).notNull(),
  capturedAt: customTimestamptz("captured_at", { precision: 3 }).notNull(),
  likeCount: integer("like_count"),
  collectCount: integer("collect_count"),
  commentCount: integer("comment_count"),
  shareCount: integer("share_count"),
  playCount: integer("play_count"),
  readCount: integer("read_count"),
  // 爆款评分：{ score, level, components }，阶段 9 前为 null
  viralScore: jsonb("viral_score"),
}, (table) => [
  uniqueIndex("idx_hot_metrics_unique").on(table.platform, table.externalId, table.capturedAt),
  index("idx_hot_metrics_item").on(table.platform, table.externalId, table.capturedAt),
]);

export const hotDetails = pgTable("hot_details", {
  id: uuid("id").primaryKey().defaultRandom(),
  platform: varchar("platform", { length: 32 }).notNull(),
  externalId: varchar("external_id", { length: 200 }).notNull(),
  contentMarkdown: text("content_markdown").notNull().default(""),
  contentHash: varchar("content_hash", { length: 80 }).notNull().default(""),
  author: varchar("author", { length: 200 }),
  publishedAt: customTimestamptz("published_at", { precision: 3 }),
  images: jsonb("images").notNull().default(sql`'[]'::jsonb`),
  // 话题型条目的代表作：{ title, url, externalId, ... }
  topWork: jsonb("top_work"),
  fetchedAt: customTimestamptz("fetched_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  uniqueIndex("idx_hot_details_platform_external").on(table.platform, table.externalId),
]);

export const hotArchive = pgTable("hot_archive", {
  id: uuid("id").primaryKey().defaultRandom(),
  platform: varchar("platform", { length: 32 }).notNull(),
  externalId: varchar("external_id", { length: 200 }).notNull(),
  // html | markdown | json（image 预留，暂不收）
  kind: varchar("kind", { length: 20 }).notNull().default("html"),
  path: text("path").notNull(),
  bytes: integer("bytes").notNull().default(0),
  // 兼容旧列：sha256 保留，content_sha256 为新契约字段
  sha256: varchar("sha256", { length: 80 }).notNull().default(""),
  contentSha256: varchar("content_sha256", { length: 80 }).notNull().default(""),
  capturedAt: customTimestamptz("captured_at", { precision: 3 }),
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_hot_archive_item").on(table.platform, table.externalId),
  uniqueIndex("idx_hot_archive_idem").on(
    table.platform,
    table.externalId,
    table.kind,
    table.capturedAt,
  ),
]);

export const collectorAgents = pgTable("collector_agents", {
  id: uuid("id").primaryKey().defaultRandom(),
  agentId: varchar("agent_id", { length: 100 }).notNull(),
  version: varchar("version", { length: 50 }).notNull().default(""),
  lastSeenAt: customTimestamptz("last_seen_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // 采集端配置版本 "cfg-<sha256 前 12 位>"，变了说明采集端配置改过
  configVersion: varchar("config_version", { length: 64 }).notNull().default(""),
  stats: jsonb("stats").notNull().default(sql`'{}'::jsonb`),
}, (table) => [
  uniqueIndex("idx_collector_agents_agent").on(table.agentId),
]);

export const industries = pgTable("industries", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: varchar("name", { length: 100 }).notNull(),
  keywords: jsonb("keywords").notNull().default(sql`'[]'::jsonb`),
  enabled: boolean("enabled").notNull().default(true),
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  uniqueIndex("idx_industries_name").on(table.name),
]);

export const hotKeywords = pgTable("hot_keywords", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: varchar("name", { length: 100 }).notNull(),
  industryId: uuid("industry_id"),
  platforms: jsonb("platforms").notNull().default(sql`'[]'::jsonb`),
  intervalHours: integer("interval_hours").notNull().default(6),
  maxItems: integer("max_items").notNull().default(30),
  enabled: boolean("enabled").notNull().default(true),
  lastRunAt: customTimestamptz("last_run_at", { precision: 3 }),
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  uniqueIndex("idx_hot_keywords_name").on(table.name),
  index("idx_hot_keywords_industry").on(table.industryId),
]);

export const personaSourcesTable = personaSources;
export const personaEpisodesTable = personaEpisodes;
export const personaQuotesTable = personaQuotes;
export const clientDocumentsTable = clientDocuments;
export const clientsTable = clients;
export const radarKeywordsTable = radarKeywords;
export const writingMethodsTable = writingMethods;
export const viralWorksTable = viralWorks;
export const viralBreakdownsTable = viralBreakdowns;
export const viralPhrasesTable = viralPhrases;
export const radarItemsTable = radarItems;
export const editingTasksTable = editingTasks;
export const feishuConfigTable = feishuConfig;
export const materialsTable = materials;
export const planConversationMessagesTable = planConversationMessages;
export const plansTable = plans;
export const topicAdoptionRecords = pgTable("topic_adoption_records", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: uuid("account_id").notNull(),
  clientId: uuid("client_id"),
  topicId: uuid("topic_id"),
  title: text("title").notNull(),
  normalizedTitle: text("normalized_title").notNull(),
  status: varchar("status", { length: 50 }).notNull().default('approved'),
  source: varchar("source", { length: 50 }).notNull().default('topic'),
  createdAt: customTimestamptz("created_at", { precision: 6 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: customTimestamptz("updated_at", { precision: 6 }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_topic_adoption_account_norm").on(table.accountId, table.normalizedTitle),
]);

export const topicDislikes = pgTable("topic_dislikes", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: uuid("account_id").notNull(),
  clientId: uuid("client_id"),
  topicId: uuid("topic_id"),
  title: text("title").notNull(),
  normalizedTitle: text("normalized_title").notNull(),
  rawTopic: jsonb("raw_topic").notNull().default('{}'),
  reasons: jsonb("reasons").notNull().default('[]'),
  customNote: text("custom_note").notNull().default(''),
  source: varchar("source", { length: 50 }).notNull().default('manual'),
  active: boolean("active").notNull().default(true),
  revokedAt: customTimestamptz("revoked_at", { precision: 6 }),
  createdAt: customTimestamptz("created_at", { precision: 6 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: customTimestamptz("updated_at", { precision: 6 }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_topic_dislikes_account_norm").on(table.accountId, table.normalizedTitle),
]);

export const publishScheduleSkips = pgTable("publish_schedule_skips", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: uuid("account_id").notNull(),
  slotDate: date("slot_date").notNull(),
  slotIndex: integer("slot_index").notNull().default(0),
  createdAt: customTimestamptz("created_at", { precision: 6 }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  uniqueIndex("uniq_publish_schedule_skips").on(table.accountId, table.slotDate, table.slotIndex),
]);

export const publishWorkGroups = pgTable("publish_work_groups", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: uuid("account_id").notNull(),
  clientId: uuid("client_id"),
  title: text("title").notNull().default(''),
  scriptId: uuid("script_id"),
  topicId: uuid("topic_id"),
  taskId: uuid("task_id"),
  slotDate: date("slot_date"),
  slotIndex: integer("slot_index").notNull().default(0),
  platforms: jsonb("platforms").notNull().default('[]'),
  isExtra: boolean("is_extra").notNull().default(false),
  createKey: varchar("create_key", { length: 200 }),
  createdAt: customTimestamptz("created_at", { precision: 6 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: customTimestamptz("updated_at", { precision: 6 }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_publish_work_groups_account_date").on(table.accountId, table.slotDate),
  index("idx_publish_work_groups_task").on(table.taskId),
]);

export const publishItemsTable = publishItems;
export const publishTaskLogsTable = publishTaskLogs;
export const publishTaskQueueTable = publishTaskQueue;
export const reviewsTable = reviews;
export const scriptsTable = scripts;
export const topicsTable = topics;
export const accountMemoriesTable = accountMemories;

export const hotSourcesTable = hotSources;
export const hotRunsTable = hotRuns;
export const hotItemsTable = hotItems;
export const hotItemMetricsTable = hotItemMetrics;
export const hotDetailsTable = hotDetails;
export const hotArchiveTable = hotArchive;
export const collectorAgentsTable = collectorAgents;
export const industriesTable = industries;
export const hotKeywordsTable = hotKeywords;


// ==================== 021 取消独立立项方案：迁移日志与待确认差异 ====================

export const profileMigrationLog = pgTable("profile_migration_log", {
  id: uuid("id").primaryKey().defaultRandom(),
  batchId: varchar("batch_id", { length: 100 }).notNull(),
  sourceTable: varchar("source_table", { length: 64 }).notNull(),
  sourceId: uuid("source_id").notNull(),
  sourceField: text("source_field").notNull(),
  targetTable: varchar("target_table", { length: 64 }).notNull(),
  targetId: uuid("target_id"),
  targetField: varchar("target_field", { length: 100 }).notNull(),
  action: varchar("action", { length: 40 }).notNull(),
  note: text("note").notNull().default(''),
  createdAt: customTimestamptz("created_at", { precision: 6 }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  uniqueIndex("uniq_profile_migration_log_item").on(table.batchId, table.sourceTable, table.sourceId, table.sourceField, table.targetTable, table.targetField),
  index("idx_profile_migration_log_source").on(table.sourceTable, table.sourceId),
]);

export const profilePendingDiffs = pgTable("profile_pending_diffs", {
  id: uuid("id").primaryKey().defaultRandom(),
  batchId: varchar("batch_id", { length: 100 }).notNull(),
  clientId: uuid("client_id"),
  accountId: uuid("account_id"),
  planId: uuid("plan_id").notNull(),
  fieldKey: varchar("field_key", { length: 100 }).notNull(),
  fieldLabel: varchar("field_label", { length: 120 }).notNull(),
  targetTable: varchar("target_table", { length: 64 }).notNull(),
  targetColumn: varchar("target_column", { length: 100 }).notNull(),
  sourceValue: text("source_value").notNull().default(''),
  currentValue: text("current_value").notNull().default(''),
  status: varchar("status", { length: 20 }).notNull().default('pending'),
  resolutionNote: text("resolution_note").notNull().default(''),
  resolvedAt: customTimestamptz("resolved_at", { precision: 6 }),
  createdAt: customTimestamptz("created_at", { precision: 6 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: customTimestamptz("updated_at", { precision: 6 }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  uniqueIndex("uniq_profile_pending_diffs_item").on(table.planId, table.fieldKey),
  index("idx_profile_pending_diffs_account").on(table.accountId, table.status),
  index("idx_profile_pending_diffs_client").on(table.clientId, table.status),
]);

// ==================== 022 人物志归属客户项目：人物志 ↔ 账号 多对多关联 ====================

export const personaAccountLinks = pgTable("persona_account_links", {
  id: uuid("id").primaryKey().defaultRandom(),
  personaId: uuid("persona_id").notNull(),
  accountId: uuid("account_id").notNull(),
  clientId: uuid("client_id"),
  isPrimary: boolean("is_primary").notNull().default(false),
  createdAt: customTimestamptz("created_at", { precision: 6 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: customTimestamptz("updated_at", { precision: 6 }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  uniqueIndex("uniq_persona_account_links_pair").on(table.personaId, table.accountId),
  index("idx_persona_account_links_account").on(table.accountId),
  index("idx_persona_account_links_persona").on(table.personaId),
  index("idx_persona_account_links_client").on(table.clientId),
  foreignKey({ columns: [table.personaId], foreignColumns: [personas.id], name: "persona_account_links_persona_id_fkey" }).onDelete("cascade"),
  foreignKey({ columns: [table.accountId], foreignColumns: [accounts.id], name: "persona_account_links_account_id_fkey" }).onDelete("cascade"),
]);

// ==================== 023 良策AI助手：会话 / 消息 / 权限授权 / 修改建议与记录 ====================

export const aiConversations = pgTable("ai_conversations", {
  id: uuid("id").primaryKey().defaultRandom(),
  title: varchar("title", { length: 200 }).notNull().default('新对话'),
  permissionMode: varchar("permission_mode", { length: 20 }).notNull().default('advanced'),
  permissionChangedAt: customTimestamptz("permission_changed_at", { precision: 6 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  webSearch: boolean("web_search").notNull().default(false),
  webSearchMode: varchar("web_search_mode", { length: 8 }).notNull().default('off'),
  thinkingMode: varchar("thinking_mode", { length: 12 }).notNull().default('auto'),
  deletedAt: customTimestamptz("deleted_at", { precision: 6 }),
  createdAt: customTimestamptz("created_at", { precision: 6 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: customTimestamptz("updated_at", { precision: 6 }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_ai_conversations_active").on(table.updatedAt),
]);

export const aiMessages = pgTable("ai_messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  conversationId: uuid("conversation_id").notNull(),
  role: varchar("role", { length: 20 }).notNull(),
  content: text("content").notNull().default(''),
  meta: jsonb("meta").notNull().default('{}'),
  createdAt: customTimestamptz("created_at", { precision: 6 }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_ai_messages_conversation").on(table.conversationId, table.createdAt),
  foreignKey({ columns: [table.conversationId], foreignColumns: [aiConversations.id], name: "ai_messages_conversation_id_fkey" }).onDelete("cascade"),
]);

export const aiPermissionGrants = pgTable("ai_permission_grants", {
  id: uuid("id").primaryKey().defaultRandom(),
  conversationId: uuid("conversation_id").notNull(),
  mode: varchar("mode", { length: 20 }).notNull().default('basic'),
  scope: varchar("scope", { length: 20 }).notNull().default('session'),
  grantKey: varchar("grant_key", { length: 120 }).notNull().default(''),
  resource: varchar("resource", { length: 120 }).notNull().default(''),
  expiresAt: customTimestamptz("expires_at", { precision: 6 }),
  revokedAt: customTimestamptz("revoked_at", { precision: 6 }),
  createdAt: customTimestamptz("created_at", { precision: 6 }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_ai_permission_grants_conv").on(table.conversationId, table.mode, table.scope),
  foreignKey({ columns: [table.conversationId], foreignColumns: [aiConversations.id], name: "ai_permission_grants_conversation_id_fkey" }).onDelete("cascade"),
]);

export const aiChangeProposals = pgTable("ai_change_proposals", {
  id: uuid("id").primaryKey().defaultRandom(),
  conversationId: uuid("conversation_id").notNull(),
  messageId: uuid("message_id"),
  title: varchar("title", { length: 200 }).notNull().default(''),
  summary: text("summary").notNull().default(''),
  items: jsonb("items").notNull().default('[]'),
  status: varchar("status", { length: 20 }).notNull().default('pending'),
  idempotencyKey: varchar("idempotency_key", { length: 120 }),
  result: jsonb("result").notNull().default('{}'),
  error: text("error").notNull().default(''),
  createdAt: customTimestamptz("created_at", { precision: 6 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  resolvedAt: customTimestamptz("resolved_at", { precision: 6 }),
  undoneAt: customTimestamptz("undone_at", { precision: 6 }),
  updatedAt: customTimestamptz("updated_at", { precision: 6 }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_ai_change_proposals_conv").on(table.conversationId, table.createdAt),
  index("idx_ai_change_proposals_status").on(table.conversationId, table.status),
  foreignKey({ columns: [table.conversationId], foreignColumns: [aiConversations.id], name: "ai_change_proposals_conversation_id_fkey" }).onDelete("cascade"),
]);

export const aiChangeLogs = pgTable("ai_change_logs", {
  id: uuid("id").primaryKey().defaultRandom(),
  proposalId: uuid("proposal_id").notNull(),
  conversationId: uuid("conversation_id").notNull(),
  itemIndex: integer("item_index").notNull().default(0),
  targetType: varchar("target_type", { length: 40 }).notNull(),
  targetId: uuid("target_id").notNull(),
  targetLabel: varchar("target_label", { length: 255 }).notNull().default(''),
  clientName: varchar("client_name", { length: 255 }).notNull().default(''),
  accountName: varchar("account_name", { length: 255 }).notNull().default(''),
  fieldKey: varchar("field_key", { length: 100 }).notNull().default(''),
  fieldLabel: varchar("field_label", { length: 120 }).notNull().default(''),
  beforeValue: text("before_value").notNull().default(''),
  afterValue: text("after_value").notNull().default(''),
  status: varchar("status", { length: 20 }).notNull().default('applied'),
  undoneAt: customTimestamptz("undone_at", { precision: 6 }),
  createdAt: customTimestamptz("created_at", { precision: 6 }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_ai_change_logs_proposal").on(table.proposalId, table.itemIndex),
  index("idx_ai_change_logs_conv").on(table.conversationId, table.createdAt),
  foreignKey({ columns: [table.proposalId], foreignColumns: [aiChangeProposals.id], name: "ai_change_logs_proposal_id_fkey" }).onDelete("cascade"),
]);

export const aiUploads = pgTable("ai_uploads", {
  id: uuid("id").primaryKey().defaultRandom(),
  conversationId: uuid("conversation_id"),
  fileName: varchar("file_name", { length: 255 }).notNull(),
  mimeType: varchar("mime_type", { length: 120 }).notNull().default(''),
  fileSize: integer("file_size").notNull().default(0),
  filePath: text("file_path"),
  parsedText: text("parsed_text").notNull().default(''),
  parseStatus: varchar("parse_status", { length: 20 }).notNull().default('success'),
  parseError: text("parse_error").notNull().default(''),
  charCount: integer("char_count").notNull().default(0),
  createdAt: customTimestamptz("created_at", { precision: 6 }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_ai_uploads_conv").on(table.conversationId, table.createdAt),
]);

export const knowledgeDocs = pgTable("knowledge_docs", {
  id: uuid("id").primaryKey().defaultRandom(),
  title: varchar("title", { length: 300 }).notNull().default(''),
  sourceType: varchar("source_type", { length: 20 }).notNull().default('txt'),
  fileName: varchar("file_name", { length: 255 }).notNull().default(''),
  mimeType: varchar("mime_type", { length: 120 }).notNull().default(''),
  fileSize: integer("file_size").notNull().default(0),
  filePath: text("file_path"),
  fileHash: varchar("file_hash", { length: 64 }),
  charCount: integer("char_count").notNull().default(0),
  rawText: text("raw_text").notNull().default(''),
  textBlocks: jsonb("text_blocks").notNull().default('[]'),
  scope: varchar("scope", { length: 20 }).notNull().default('global'),
  scopeConfirmed: boolean("scope_confirmed").notNull().default(true),
  clientId: uuid("client_id"),
  accountId: uuid("account_id"),
  personaId: uuid("persona_id"),
  sourceOrigin: varchar("source_origin", { length: 30 }).notNull().default('unknown'),
  publisher: varchar("publisher", { length: 200 }).notNull().default(''),
  sourceDate: date("source_date"),
  status: varchar("status", { length: 20 }).notNull().default('pending'),
  progress: varchar("progress", { length: 200 }).notNull().default(''),
  error: text("error").notNull().default(''),
  parseNote: text("parse_note").notNull().default(''),
  summary: text("summary").notNull().default(''),
  categories: jsonb("categories").notNull().default('[]'),
  conflicts: jsonb("conflicts").notNull().default('[]'),
  durationSeconds: integer("duration_seconds").notNull().default(0),
  attempts: integer("attempts").notNull().default(0),
  learnedAt: customTimestamptz("learned_at", { precision: 6 }),
  createdAt: customTimestamptz("created_at", { precision: 6 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: customTimestamptz("updated_at", { precision: 6 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  deletedAt: customTimestamptz("deleted_at", { precision: 6 }),
}, (table) => [
  index("idx_knowledge_docs_active").on(table.createdAt),
  index("idx_knowledge_docs_status").on(table.status),
  index("idx_knowledge_docs_scope").on(table.scope, table.clientId, table.accountId),
  uniqueIndex("uniq_knowledge_docs_hash").on(table.fileHash).where(sql`file_hash IS NOT NULL AND deleted_at IS NULL`),
]);

export const knowledgeItems = pgTable("knowledge_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  docId: uuid("doc_id").notNull(),
  category: varchar("category", { length: 100 }).notNull().default(''),
  title: varchar("title", { length: 300 }).notNull().default(''),
  content: text("content").notNull().default(''),
  applicableScene: text("applicable_scene").notNull().default(''),
  sourceLocator: varchar("source_locator", { length: 200 }).notNull().default(''),
  originType: varchar("origin_type", { length: 30 }).notNull().default('unknown'),
  sourceDate: date("source_date"),
  tags: jsonb("tags").notNull().default('[]'),
  createdAt: customTimestamptz("created_at", { precision: 6 }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_knowledge_items_doc").on(table.docId),
  index("idx_knowledge_items_category").on(table.category),
  foreignKey({ columns: [table.docId], foreignColumns: [knowledgeDocs.id], name: "knowledge_items_doc_id_fkey" }).onDelete("cascade"),
]);

export const benchmarkAccounts = pgTable("benchmark_accounts", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: uuid("account_id").notNull(),
  clientId: uuid("client_id"),
  platform: varchar("platform", { length: 20 }).notNull().default('douyin'),
  nickname: varchar("nickname", { length: 200 }).notNull().default(''),
  profileUrl: text("profile_url").notNull().default(''),
  bio: text("bio").notNull().default(''),
  followers: integer("followers").notNull().default(0),
  worksCount: integer("works_count").notNull().default(0),
  industry: varchar("industry", { length: 200 }).notNull().default(''),
  remark: text("remark").notNull().default(''),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: customTimestamptz("created_at", { precision: 6 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: customTimestamptz("updated_at", { precision: 6 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  deletedAt: customTimestamptz("deleted_at", { precision: 6 }),
}, (table) => [
  index("idx_benchmark_accounts_account").on(table.accountId),
  index("idx_benchmark_accounts_client").on(table.clientId),
  index("idx_benchmark_accounts_active").on(table.createdAt),
]);

export const benchmarkWorks = pgTable("benchmark_works", {
  id: uuid("id").primaryKey().defaultRandom(),
  benchmarkAccountId: uuid("benchmark_account_id").notNull(),
  title: varchar("title", { length: 500 }).notNull().default(''),
  platform: varchar("platform", { length: 20 }).notNull().default('douyin'),
  publishedAt: customTimestamptz("published_at", { precision: 6 }),
  plays: bigint("plays", { mode: "number" }).notNull().default(sql`0`),
  likes: bigint("likes", { mode: "number" }).notNull().default(sql`0`),
  comments: bigint("comments", { mode: "number" }).notNull().default(sql`0`),
  shares: bigint("shares", { mode: "number" }).notNull().default(sql`0`),
  collects: bigint("collects", { mode: "number" }).notNull().default(sql`0`),
  durationSeconds: integer("duration_seconds").notNull().default(0),
  url: text("url").notNull().default(''),
  tags: jsonb("tags").notNull().default('[]'),
  hook: text("hook").notNull().default(''),
  summary: text("summary").notNull().default(''),
  isHighPerformance: boolean("is_high_performance").notNull().default(false),
  note: text("note").notNull().default(''),
  createdAt: customTimestamptz("created_at", { precision: 6 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: customTimestamptz("updated_at", { precision: 6 }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_benchmark_works_account").on(table.benchmarkAccountId),
  index("idx_benchmark_works_published").on(table.publishedAt),
  foreignKey({ columns: [table.benchmarkAccountId], foreignColumns: [benchmarkAccounts.id], name: "benchmark_works_benchmark_account_id_fkey" }).onDelete("cascade"),
]);
