// 新媒体运营 AI 工作台 - 前后端共享类型定义

// ========== 通用状态枚举 ==========

export const WORKFLOW_STATUSES = [
  'pending',
  'in_progress',
  'completed',
  'approved',
  'published',
  'archived',
] as const;
export type WorkflowStatus = (typeof WORKFLOW_STATUSES)[number];
export const isWorkflowStatus = (v: string): v is WorkflowStatus =>
  (WORKFLOW_STATUSES as readonly string[]).includes(v);
export const WORKFLOW_STATUS_LABELS: Record<WorkflowStatus, string> = {
  pending: '待处理',
  in_progress: '进行中',
  completed: '已完成',
  approved: '已确认',
  published: '已发布',
  archived: '已归档',
};

export const CONTENT_FORMATS = [
  'video_on_camera',
  'image_carousel',
  'material_montage',
  'live_snippet',
  'short_drama',
  'knowledge_sharing',
  'big_text_poster',
] as const;
export type ContentFormat = (typeof CONTENT_FORMATS)[number];
export const isContentFormat = (v: string): v is ContentFormat =>
  (CONTENT_FORMATS as readonly string[]).includes(v);
export const CONTENT_FORMAT_LABELS: Record<ContentFormat, string> = {
  video_on_camera: '口播出镜',
  image_carousel: '图文图集',
  material_montage: '素材混剪二创',
  live_snippet: '直播切片预告',
  short_drama: '短剧剧情',
  knowledge_sharing: '知识分享',
  big_text_poster: '大字报',
};

export const PLATFORMS = ['douyin', 'shipinhao', 'xiaohongshu', 'bilibili'] as const;
export type Platform = (typeof PLATFORMS)[number];
export const isPlatform = (v: string): v is Platform =>
  (PLATFORMS as readonly string[]).includes(v);
export const PLATFORM_LABELS: Record<Platform, string> = {
  douyin: '抖音',
  shipinhao: '视频号',
  xiaohongshu: '小红书',
  bilibili: 'B站',
};

export const MONETIZATION_TYPES = [
  'ecommerce',
  'live_streaming',
  'advertising',
  'knowledge_payment',
  'private_domain',
  'brand_cooperation',
] as const;
export type MonetizationType = (typeof MONETIZATION_TYPES)[number];
export const isMonetizationType = (v: string): v is MonetizationType =>
  (MONETIZATION_TYPES as readonly string[]).includes(v);
export const MONETIZATION_TYPE_LABELS: Record<MonetizationType, string> = {
  ecommerce: '电商带货',
  live_streaming: '直播打赏',
  advertising: '广告变现',
  knowledge_payment: '知识付费',
  private_domain: '私域引流',
  brand_cooperation: '品牌合作',
};

export const MATERIAL_TYPES = [
  'image',
  'video',
  'audio',
  'text',
  'other',
] as const;
export type MaterialType = (typeof MATERIAL_TYPES)[number];
export const isMaterialType = (v: string): v is MaterialType =>
  (MATERIAL_TYPES as readonly string[]).includes(v);
export const MATERIAL_TYPE_LABELS: Record<MaterialType, string> = {
  image: '图片',
  video: '视频',
  audio: '音频',
  text: '文案',
  other: '其他',
};

// ========== 账号档案 ==========

/** 账号 5 参数节奏与策略卡（存储在 accounts.operation_strategy） */
export interface AccountOperationStrategy {
  /** 兼容历史字段：仅展示保留，不参与选题/脚本提示词与排期计算 */
  publishFrequency?: string;
  /** 兼容历史字段：仅展示保留，不参与选题/脚本提示词与排期计算 */
  publishTimeSlots?: string;
  /** 主力栏目与粗配比（参与选题创作） */
  pillarMix?: string;
  /** 内容形式配比（服务脚本创作与内容呈现，不限制选题数量） */
  formatMix?: string;
  /** 当前验证重点 / 近期创作调整要求（人工填写） */
  validationFocus?: string;
  /** 阶段性重点（人工作战节奏，仅展示/分析，不进入日常文案提示词） */
  phaseFocus?: string;
  /** 目标周期（如 90天，仅展示） */
  goalPeriod?: string;
  /** 发布节奏说明（属于排期规则，仅展示，不进入文案创作提示词） */
  publishRhythmNote?: string;
}

/** 结构化发布排期规则（账号运营策略 → 发布排期规则） */
export interface AccountPublishRule {
  /** daily_count 每天N条；interval_days 每N天M条；weekly_days 每周指定日期；weekly_count 每周N条 */
  mode?: 'daily_count' | 'interval_days' | 'weekly_days' | 'weekly_count';
  dailyCount?: number;
  intervalDays?: number;
  intervalCount?: number;
  /** 1=周一 … 7=周日 */
  weeklyDays?: number[];
  weeklyCount?: number;
  /** weekly_count 时的明确执行日（1=周一…7=周日） */
  weeklyExecDays?: number[];
  /** 偏好发布时间 HH:mm */
  timeSlots?: string[];
  /** 生效日期 YYYY-MM-DD（中国标准时间自然日） */
  effectiveDate?: string;
  /** 适用发布平台 */
  platforms?: Platform[];
  /** 自动排期提醒开关 */
  reminderEnabled?: boolean;
  /** 暂停排期提醒 */
  paused?: boolean;
}

export const TOPIC_DISLIKE_REASONS = [
  '选题太普通',
  '选题太空泛',
  '缺乏吸引力',
  '切入角度老套',
  '营销味太重',
  '不符合目标人群',
] as const;
export type TopicDislikeReason = (typeof TOPIC_DISLIKE_REASONS)[number];

export interface TopicDislikeRecord {
  id: string;
  accountId: string;
  clientId?: string;
  topicId?: string;
  title: string;
  normalizedTitle: string;
  reasons: string[];
  customNote: string;
  source: string;
  active: boolean;
  revokedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface TopicAdoptionRecord {
  id: string;
  accountId: string;
  clientId?: string;
  topicId?: string;
  title: string;
  status: string;
  source: string;
  createdAt: string;
}

export interface PublishScheduleSlot {
  accountId: string;
  clientId?: string;
  clientName?: string;
  accountName?: string;
  date: string;
  slotIndex: number;
  time?: string;
  platforms: Platform[];
  skipped: boolean;
  effectiveDate?: string;
}

export interface Account {
  id: string;
  accountName: string;
  monetizationType: MonetizationType;
  /** Legacy primary platform, use platforms for all selected platforms. */
  platform: Platform;
  platforms: Platform[];
  accountPositioning: string;
  contentCategory: string;
  contentTypeFocus: string;
  targetAudience: string;
  recentPromotionGoals: string;
  targetResult: string;
  clientThoughts: string;
  complianceTaboos: string;
  /** 只读继承：所属客户的合规禁忌（由后端 leftJoin clients 带出） */
  clientComplianceTaboos?: string;
  /** 内容创作策略（pillarMix / formatMix / validationFocus） */
  operationStrategy?: AccountOperationStrategy;
  /** 结构化发布排期规则 */
  publishRule?: AccountPublishRule;
  remark: string;
  currentFollowers: number;
  updateFrequency: string;
  personaStyle: string;
  historicalHits: string;
  competitorAccounts: string;
  aiTopicSuggestions: string;
  /** 差异化特点与信任背书 */
  differentiation?: string;
  /** 商业转化目标及引导方式 */
  conversionGuide?: string;
  /** 出镜与配合边界 */
  appearanceBoundary?: string;
  /** 竞争与趋势 */
  competitionTrend?: string;
  /** 平台适配与平台运营策略 */
  platformStrategy?: string;
  /** 关联人物志（可多个） */
  personaIds?: string[];
  /** 主要出镜人物 */
  primaryPersonaId?: string | null;
  clientId?: string;
  clientName?: string;
  kbSummary?: AccountKbSummary;
  kbUpdatedAt?: string;
  documents?: AccountDocument[];
  createdAt: string;
  updatedAt: string;
}

export interface AccountListResponse {
  items: Account[];
  total: number;
  page: number;
  pageSize: number;
}

export interface AccountCreateRequest {
  accountName: string;
  monetizationType: MonetizationType;
  platform?: Platform;
  platforms?: Platform[];
  accountPositioning?: string;
  contentCategory?: string;
  contentTypeFocus?: string;
  targetAudience?: string;
  recentPromotionGoals?: string;
  targetResult?: string;
  clientThoughts?: string;
  complianceTaboos?: string;
  remark?: string;
  currentFollowers: number;
  updateFrequency?: string;
  personaStyle?: string;
  historicalHits?: string;
  competitorAccounts?: string;
  aiTopicSuggestions?: string;
  differentiation?: string;
  conversionGuide?: string;
  appearanceBoundary?: string;
  competitionTrend?: string;
  platformStrategy?: string;
  personaIds?: string[];
  primaryPersonaId?: string | null;
  clientId?: string;
  operationStrategy?: AccountOperationStrategy;
  publishRule?: AccountPublishRule;
}

export type AccountUpdateRequest = Partial<AccountCreateRequest>;

// ========== 账号记忆卡（四层账号记忆：可编辑层） ==========

export const ACCOUNT_MEMORY_CATEGORIES = ['strategy', 'preference', 'taboo', 'fact', 'diff_learning'] as const;
export type AccountMemoryCategory = (typeof ACCOUNT_MEMORY_CATEGORIES)[number];
export const ACCOUNT_MEMORY_CATEGORY_LABELS: Record<AccountMemoryCategory, string> = {
  strategy: '阶段策略',
  preference: '表达偏好',
  taboo: '禁用话题或词',
  fact: '业务事实补充',
  diff_learning: '改稿沉淀',
};

export const ACCOUNT_MEMORY_STATUSES = ['pending', 'active', 'disabled'] as const;
export type AccountMemoryStatus = (typeof ACCOUNT_MEMORY_STATUSES)[number];
export const ACCOUNT_MEMORY_STATUS_LABELS: Record<AccountMemoryStatus, string> = {
  pending: '待人工确认',
  active: '生效中',
  disabled: '已停用',
};

export const ACCOUNT_MEMORY_SOURCES = ['manual', 'script_diff', 'review'] as const;
export type AccountMemorySource = (typeof ACCOUNT_MEMORY_SOURCES)[number];

export interface AccountMemory {
  id: string;
  accountId: string;
  category: AccountMemoryCategory;
  content: string;
  source: AccountMemorySource | string;
  sourceId?: string | null;
  status: AccountMemoryStatus;
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AccountMemoryListResponse {
  items: AccountMemory[];
}

export interface AccountMemoryCreateRequest {
  category: AccountMemoryCategory;
  content: string;
  pinned?: boolean;
}

export interface AccountMemoryUpdateRequest {
  category?: AccountMemoryCategory;
  content?: string;
  pinned?: boolean;
  status?: AccountMemoryStatus;
}

// ========== 客户信息 ==========

export interface Client {
  id: string;
  clientName: string;
  industry: string;
  businessProduct: string;
  targetAudience: string;
  coreSellingPoints: string;
  recentPromotionGoals: string;
  budgetResources: string;
  complianceTaboos: string;
  contactPerson: string;
  remark: string;
  currentSituation: string;
  targetResult: string;
  clientThoughts: string;
  accounts?: Account[];
  kbSummary?: ClientKbSummary;
  kbUpdatedAt?: string;
  documents?: ClientDocument[];
  createdAt: string;
  updatedAt: string;
}

export interface ClientListResponse {
  items: Client[];
  total: number;
  page: number;
  pageSize: number;
}

export interface AccountKbSummary {
  overview: string;
  positioning: string;
  audience: string;
  goals: string;
  compliance: string;
  todoList: { item: string; priority: string }[];
}

export interface AccountDocument {
  id: string;
  accountId: string;
  fileName: string;
  fileType: string;
  fileSize: number;
  fileUrl?: string;
  filePath?: string;
  bucketId?: string;
  parsedText?: string;
  parseStatus: 'pending' | 'success' | 'failed';
  parseError?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AccountDocumentListResponse {
  items: AccountDocument[];
  total: number;
}

export interface AccountDocumentCreateRequest {
  fileName: string;
  fileType: string;
  fileSize: number;
  fileUrl: string;
  filePath: string;
  bucketId: string;
}

export interface AccountGenerateKbRequest {
  accountProfile: string;
  documents: { fileName: string; parsedText: string }[];
}

export interface ClientCreateRequest {
  clientName: string;
  industry?: string;
  businessProduct?: string;
  targetAudience?: string;
  coreSellingPoints?: string;
  recentPromotionGoals?: string;
  budgetResources?: string;
  complianceTaboos?: string;
  contactPerson?: string;
  remark?: string;
  currentSituation?: string;
  targetResult?: string;
  clientThoughts?: string;
}

export type ClientUpdateRequest = Partial<ClientCreateRequest>;

export interface ClientOrganizeRequest { notes?: string; }
export interface ClientOrganizeResponse { summary: ClientKbSummary; }
export interface ClientKnowledgeRequest { summary: ClientKbSummary; }

export interface ClientKbSummary {
  categories?: { title: string; content: string }[];
  sources?: string[];
  overview: string;
  business: string;
  targets: string;
  keyInfo: string;
  todoList: { item: string; priority: string }[];
}

export interface ClientDocument {
  id: string;
  clientId: string;
  fileName: string;
  fileType: string;
  fileSize: number;
  fileUrl?: string;
  filePath?: string;
  bucketId?: string;
  parsedText?: string;
  parseStatus: 'pending' | 'success' | 'failed';
  parseError?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ClientDocumentListResponse {
  items: ClientDocument[];
  total: number;
}

export interface ClientDocumentCreateRequest {
  fileName: string;
  fileSize: number;
  fileUrl: string;
  filePath: string;
  bucketId: string;
}

export interface ClientDocumentUploadResponse {
  id: string;
  fileName: string;
  fileType: string;
  fileSize: number;
  fileUrl?: string;
  parseStatus: 'pending' | 'success' | 'failed';
}

export interface ClientKbGenerateResponse {
  summary: ClientKbSummary;
}

// （第二阶段已取消独立立项方案：历史方案数据保留在数据库 plans 表，共享接口不再暴露方案草案/会话类型）

// ========== 选题 ==========

export interface Topic {
  id: string;
  accountId: string;
  accountName: string;
  title: string;
  contentFormat: ContentFormat;
  coreHook: string;
  suggestedPublishTime: string;
  status: WorkflowStatus;
  aiGenerated: boolean;
  createdAt: string;
}

export interface TopicListResponse {
  items: Topic[];
  total: number;
  page: number;
  pageSize: number;
}

export interface TopicGenerateRequest {
  /** 账号 ID（必填） */
  accountId: string;
  count: number;
  /** 本次创作补充要求（选填） */
  topicDirection?: string;
  referenceTopics?: string[];
}

export interface TopicGenerateResponse {
  topics: Topic[];
  /** 实际生成的有效选题数量（可能小于 requestedCount，不凑数、不重复） */
  count?: number;
  /** 本次请求的目标数量 */
  requestedCount?: number;
  /** 因与历史/本批标题文字重复而过滤的条数 */
  duplicatesFiltered?: number;
  /** 因黑话/AI 词等质量原因未采纳的条数 */
  qualityFiltered?: number;
  /** 质检重写按需替换的条数（不覆盖首批其他有效选题） */
  replacedByRewrite?: number;
  /** 仍存在的质检提示（可空） */
  remainingQualityIssues?: string[];
  /** 实际调用选题模型的次数（含首次、质检重写与补足） */
  modelCalls?: number;
  /** 实际数量不足或质检未完全消除时的中文提示 */
  warnings?: string[];
}

// ========== 脚本 ==========

/** 五维去 AI 味评分（0-100，越低越像人写） */
export interface ScriptQualityScores {
  /** 句长方差（大字报/图集跳过并为 0） */
  burstiness?: number;
  /** 重复子串与雷同表达 */
  perplexity?: number;
  /** AI 偏好词与禁用句式命中 */
  vocab?: number;
  /** 破折号、提示语冒号、英文引号 */
  punct?: number;
  /** 显性逻辑连词与相邻句同构 */
  logic?: number;
}

/** 脚本质检报告（写入 scripts.quality_report） */
export interface ScriptQualityReport {
  /** 综合 AI 味分（0-100，越低越像人写） */
  composite?: number;
  scores?: ScriptQualityScores;
  bannedHits?: string[];
  complianceHits?: string[];
  suggestions?: string[];
  needsRepair?: boolean;
  /** 是否执行过定向修补 */
  repaired?: boolean;
  /** 修补稿是否被采纳 */
  repairAdopted?: boolean;
  repairRounds?: number;
  beforeComposite?: number;
  afterComposite?: number;
  /** 最终采纳版本 */
  adoptedVersion?: 'original' | 'repaired' | string;
  maxRepairRounds?: number;
  /** 质检阶段：generation 后台生成 / ai_edit AI 改稿 / final 审核定稿 */
  stage?: string;
  checkedAt?: string;
  [key: string]: unknown;
}

export interface Script {
  id: string;
  topicId: string;
  topicTitle: string;
  accountId: string;
  accountName: string;
  scriptType: ContentFormat;
  title: string;
  content: string;
  durationSeconds?: number;
  shotCount?: number;
  /** 剪映指令的结构化拆分（旧脚本可能为空） */
  editInstruction?: {
    material?: string;
    subtitle?: string;
    emphasis?: string;
    audio?: string;
    rhythm?: string;
    raw?: string;
  };
  /** 本篇使用的开场钩子 */
  hook?: string;
  /** 作品表现（复盘数据回填） */
  performance?: {
    plays?: number;
    likes?: number;
    comments?: number;
    shares?: number;
    collects?: number;
    score?: number;
    postId?: string | null;
    platform?: string | null;
    publishedAt?: string | null;
    syncedAt?: string;
    /** 基础互动率 = (likes + comments + shares + collects) / plays */
    interactionRate?: number;
  };
  /** 结构化摘要（≤120 字，用于近 30 天滚动台账去重与防撞梗） */
  summary?: string;
  /** 五维去 AI 味质检报告（后台生成 / AI 改稿 / 审核定稿时写入） */
  qualityReport?: ScriptQualityReport;
  status: WorkflowStatus | ScriptStatus;
  aiGenerated: boolean;
  createdAt: string;
}

export interface ScriptListResponse {
  items: Script[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ScriptGenerateRequest {
  topicId: string;
  scriptType?: ContentFormat;
  angle?: string;
  durationSeconds?: number;
}

export interface ScriptGenerateResponse {
  script: Script;
}

export const SCRIPT_STATUSES = ['pending', 'in_progress', 'failed', 'approved', 'published'] as const;
export type ScriptStatus = (typeof SCRIPT_STATUSES)[number];
export const SCRIPT_STATUS_LABELS: Record<ScriptStatus, string> = {
  pending: '已创作待审核',
  in_progress: '创作中',
  failed: '创作失败',
  approved: '已创作完成',
  published: '已发布',
};

// ========== 素材 ==========

export interface Material {
  id: string;
  scriptId?: string;
  topicId?: string;
  accountId: string;
  name: string;
  type: MaterialType;
  url?: string;
  description?: string;
  status: 'pending' | 'ready' | 'in_use' | 'archived';
  createdAt: string;
}

export interface MaterialListResponse {
  items: Material[];
  total: number;
  page: number;
  pageSize: number;
}

// ========== 剪辑 ==========

export interface EditingTask {
  id: string;
  scriptId: string;
  scriptTitle: string;
  accountId: string;
  taskName: string;
  assignee?: string;
  deadline?: string;
  status: 'pending' | 'editing' | 'reviewing' | 'approved' | 'rejected';
  remark?: string;
  createdAt: string;
  updatedAt: string;
}

export interface EditingTaskListResponse {
  items: EditingTask[];
  total: number;
  page: number;
  pageSize: number;
}

// ========== 发布 ==========

export interface PublishItem {
  id: string;
  scriptId: string;
  scriptTitle: string;
  topicId: string;
  accountId: string;
  accountName: string;
  clientId?: string;
  clientName?: string;
  platforms: Platform[];
  /** 各平台独立执行状态（来自发布任务子任务） */
  platformStatus?: Partial<Record<Platform, string>>;
  scheduledTime?: string;
  publishedTime?: string;
  status: 'draft' | 'pending_approval' | 'approved' | 'scheduled' | 'published' | 'failed' | 'cancelled';
  publishData?: PublishData;
  createdAt: string;
  /** 来源发布任务（本地执行队列主任务），用于日历去重 */
  sourceTaskId?: string;
}

export interface PublishData {
  views: number;
  likes: number;
  comments: number;
  shares: number;
  followersGained: number;
  completionRate: number;
}

export interface PublishListResponse {
  items: PublishItem[];
  total: number;
  page: number;
  pageSize: number;
}

// ========== 复盘 ==========

export interface Review {
  id: string;
  publishId: string;
  accountId: string;
  accountName: string;
  period: string;
  summary: string;
  dataAnalysis: ReviewDataAnalysis;
  insights: string[];
  suggestions: string[];
  aiGenerated: boolean;
  createdAt: string;
}

export interface ReviewDataAnalysis {
  totalViews: number;
  totalLikes: number;
  totalComments: number;
  totalShares: number;
  followersGained: number;
  avgCompletionRate: number;
  hitCount: number;
  contentCount: number;
}

export interface ReviewListResponse {
  items: Review[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ReviewGenerateRequest {
  accountId: string;
  period: string;
  startDate: string;
  endDate: string;
}

export interface ReviewGenerateResponse {
  review: Review;
}

// ========== 仪表盘 ==========

export interface DashboardStats {
  weeklyGeneratedCount: number;
  pendingPublishCount: number;
  accountCount: number;
  hitContentCount: number;
  contentTrend: TrendDataPoint[];
  statusDistribution: StatusDistributionItem[];
  platformDistribution: PlatformDistributionItem[];
  recentTopics: Topic[];
  pendingReviews: PublishItem[];
}

export interface TrendDataPoint {
  date: string;
  count: number;
}

export interface StatusDistributionItem {
  status: string;
  label: string;
  count: number;
  ratio: number;
}

export interface PlatformDistributionItem {
  platform: Platform;
  label: string;
  count: number;
  ratio: number;
}

// ========== 本地执行发布任务队列 ==========

export const TASK_QUEUE_PLATFORMS = ['douyin', 'shipinhao'] as const;
export type TaskQueuePlatform = (typeof TASK_QUEUE_PLATFORMS)[number];
export const isTaskQueuePlatform = (v: string): v is TaskQueuePlatform =>
  (TASK_QUEUE_PLATFORMS as readonly string[]).includes(v);
export const TASK_QUEUE_PLATFORM_LABELS: Record<TaskQueuePlatform, string> = {
  douyin: '抖音',
  shipinhao: '视频号',
};

export const TASK_QUEUE_STATUSES = [
  'pending',
  'running',
  'success',
  'failed',
  'pending_qr',
  'scheduled',
  'published',
] as const;
export type TaskQueueStatus = (typeof TASK_QUEUE_STATUSES)[number];
export const isTaskQueueStatus = (v: string): v is TaskQueueStatus =>
  (TASK_QUEUE_STATUSES as readonly string[]).includes(v);
export const TASK_QUEUE_STATUS_LABELS: Record<TaskQueueStatus, string> = {
  pending: '待执行',
  running: '执行中',
  success: '已发布',
  failed: '失败',
  pending_qr: '待扫码',
  scheduled: '已设定时',
  published: '已发布',
};

export const TASK_QUEUE_VISIBILITY = ['public', 'private'] as const;
export type TaskQueueVisibility = (typeof TASK_QUEUE_VISIBILITY)[number];
export const isTaskQueueVisibility = (v: string): v is TaskQueueVisibility =>
  (TASK_QUEUE_VISIBILITY as readonly string[]).includes(v);
export const TASK_QUEUE_VISIBILITY_LABELS: Record<TaskQueueVisibility, string> = {
  public: '公开',
  private: '私密',
};

export interface PublishTaskResult {
  workTitle?: string;
  workUrl?: string;
  workId?: string;
  extra?: Record<string, unknown>;
}

export interface PublishTaskQueueItem {
  id: string;
  accountId?: string;
  accountName?: string;
  /** account = 绑定账号；guest = 临时扫码发布 */
  loginMode?: 'account' | 'guest';
  /** 临时发布扫码后读到的昵称 */
  guestLabel?: string;
  clientId?: string;
  clientName?: string;
  platform: TaskQueuePlatform;
  platforms: TaskQueuePlatform[];
  parentId?: string;
  topicId?: string;
  scriptId?: string;
  drill: boolean;
  attempts: number;
  startedAt?: string;
  finishedAt?: string;
  videoPath: string;
  title: string;
  description: string;
  hashtags: string[];
  visibility: TaskQueueVisibility;
  scheduledTime?: string;
  status: TaskQueueStatus;
  result?: PublishTaskResult;
  failureReason?: string;
  createdAt: string;
  updatedAt: string;
  /** 主任务下挂的平台子任务，按执行顺序排列 */
  children?: PublishTaskQueueItem[];
}

/** 执行日志：本地代理逐行上报，网页按任务实时拉取。 */
export interface PublishTaskLogItem {
  id: string;
  taskId: string;
  level: string;
  message: string;
  createdAt: string;
}

export interface PublishTaskQueueListResponse {
  items: PublishTaskQueueItem[];
  total: number;
  page: number;
  pageSize: number;
}

/** 视频上传结果：absolutePath 交给本地发布代理直接读取。 */
export interface PublishVideoUploadResult {
  filePath: string;
  absolutePath: string;
  url: string;
  originalName: string;
  size: number;
}

export interface PublishTaskCreateRequest {
  accountId?: string;
  platform: TaskQueuePlatform;
  videoPath: string;
  title: string;
  description?: string;
  hashtags?: string[];
  visibility: TaskQueueVisibility;
  scheduledTime?: string;
}

/** 批量创建：一次提交拆成主任务 + 每平台一条子任务。 */
export interface PublishTaskCreateBatchRequest {
  /** account 模式必填；guest 模式可为空 */
  accountId?: string;
  /** account = 绑定账号档案（原有流程）；guest = 临时扫码发布 */
  mode?: 'account' | 'guest';
  platforms: TaskQueuePlatform[];
  videoPath: string;
  title: string;
  description?: string;
  hashtags?: string[];
  visibility: TaskQueueVisibility;
  scheduledTime?: string;
  topicId?: string;
  scriptId?: string;
  drill?: boolean;
  /** 来自排期提醒卡片：关联的排期日期 YYYY-MM-DD 与当日槽位序号 */
  scheduleDate?: string;
  scheduleSlotIndex?: number;
  /** 提交幂等键，重复提交返回同一任务 */
  idempotencyKey?: string;
  /** 主动新增的额外发布（不抵消排期需求） */
  isExtra?: boolean;
}

export interface PublishTaskClaimRequest {
  platform?: TaskQueuePlatform;
  limit?: number;
  workerId?: string;
}

export interface PublishTaskResultUpdateRequest {
  status?: TaskQueueStatus;
  result?: PublishTaskResult;
  failureReason?: string;
}

export const LOGIN_STATUS_VALUES = ['logged_in', 'pending_qr', 'unknown'] as const;
export type LoginStatusValue = (typeof LOGIN_STATUS_VALUES)[number];
export const isLoginStatusValue = (v: string): v is LoginStatusValue =>
  (LOGIN_STATUS_VALUES as readonly string[]).includes(v);
export const LOGIN_STATUS_LABELS: Record<LoginStatusValue, string> = {
  logged_in: '已登录',
  pending_qr: '待扫码',
  unknown: '未知',
};

export interface AccountLoginStatus {
  id: string;
  accountId?: string;
  accountName?: string;
  platform: TaskQueuePlatform;
  status: LoginStatusValue;
  detectedAt: string;
  remark?: string;
}

export interface AccountLoginStatusReportRequest {
  accountId?: string;
  platform: TaskQueuePlatform;
  status: LoginStatusValue;
  remark?: string;
}

export interface AccountLoginStatusListResponse {
  items: AccountLoginStatus[];
  total: number;
}


// ========== 立项方案合并后的待确认差异（阶段二） ==========

export interface ProfilePendingDiff {
  id: string;
  batchId: string;
  clientId?: string | null;
  accountId?: string | null;
  planId: string;
  fieldKey: string;
  fieldLabel: string;
  targetTable: string;
  targetColumn: string;
  sourceValue: string;
  currentValue: string;
  status: 'pending' | 'adopted' | 'kept_manual' | 'ignored' | string;
  resolutionNote: string;
  resolvedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProfilePendingDiffListResponse {
  items: ProfilePendingDiff[];
  pendingCount: number;
}

export interface PersonaLinkItem {
  personaId: string;
  name: string;
  role: string;
  clientId?: string | null;
  clientName?: string | null;
  isPrimary: boolean;
}

// ========== 良策AI助手（阶段三） ==========

export type AiPermissionMode = 'basic' | 'advanced' | 'open_max';

export const AI_PERMISSION_MODE_LABELS: Record<AiPermissionMode, string> = {
  basic: '基础',
  advanced: '高级',
  open_max: '开放MAX',
};

export const AI_PERMISSION_MODE_DESCRIPTIONS: Record<AiPermissionMode, string> = {
  basic: '读取内部业务信息前需授权（可按明确范围选择本次查询或本次会话授权）',
  advanced: '普通业务信息可直接读取；重要隐私与敏感商业资料需先授权',
  open_max: '有权访问的所有业务资料直接读取，无需重复授权（仍不可访问密钥、密码、凭据）',
};

/** 来源标注：内部业务库 / 知识库与知识学习 / 联网公开信息 / 用户上传文件 / AI 生成 */
export type AiSourceKind = 'business' | 'knowledge' | 'web' | 'upload' | 'model';

export interface AiSourceRef {
  kind: AiSourceKind;
  label: string;
  detail?: string;
  count?: number;
}

/** 查询结果：可跳转的业务入口 */
export interface AiJumpLink {
  label: string;
  path: string;
}

export interface AiToolTraceItem {
  name: string;
  label: string;
  argsSummary?: string;
  count?: number;
  ok: boolean;
  error?: string;
  durationMs?: number;
}

export type AiWebSearchMode = 'off' | 'auto' | 'on';
export type AiThinkingMode = 'auto' | 'fast' | 'standard' | 'deep';

export interface AiCitation {
  title: string;
  url: string;
  siteName?: string | null;
}

export interface AiProcessStep {
  label: string;
  status: 'running' | 'done' | 'error';
  durationMs?: number;
}

export interface AiTokenUsage {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
}

export interface AiPermissionRequest {
  key: string;
  scope: 'basic_read' | 'sensitive_read';
  label: string;
  reason: string;
  allows: ('this_query' | 'this_session')[];
  options?: string[];
}

export interface AiMessageMeta {
  sources?: AiSourceRef[];
  jumpLinks?: AiJumpLink[];
  toolTrace?: AiToolTraceItem[];
  permissionRequest?: AiPermissionRequest | null;
  permissionResolved?: { key: string; scope: 'this_query' | 'this_session' } | null;
  proposals?: AiChangeProposal[];
  stopped?: boolean;
  error?: string;
  attachments?: { id: string; fileName: string; charCount: number; mimeType?: string }[];
  webSearch?: boolean;
  webSearchMode?: AiWebSearchMode;
  thinkingMode?: AiThinkingMode;
  reasoningSummary?: string;
  actualThinking?: string;
  searchStatus?: string;
  citations?: AiCitation[];
  usage?: AiTokenUsage;
  processLog?: AiProcessStep[];
  model?: { id: string; label: string; model: string; protocol: string };
  elapsedMs?: number;
  webSearchChannel?: 'native' | 'external' | 'off';
  mode?: AiPermissionMode;
  /** 本条回答是否使用过已授权的敏感资料（用于权限降级后的历史回放脱敏） */
  usedSensitive?: boolean;
}

export interface AiConversation {
  id: string;
  title: string;
  permissionMode: AiPermissionMode;
  webSearch: boolean;
  webSearchMode: AiWebSearchMode;
  thinkingMode: AiThinkingMode;
  createdAt: string;
  updatedAt: string;
  messageCount?: number;
  lastMessagePreview?: string;
}

export interface AiConversationListResponse {
  items: AiConversation[];
  total: number;
}

export interface AiMessage {
  id: string;
  conversationId: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  meta: AiMessageMeta;
  createdAt: string;
}

export interface AiMessageListResponse {
  items: AiMessage[];
  conversation: AiConversation;
}

/** AI 修改建议（单条字段改动） */
export interface AiChangeItem {
  targetType: 'client' | 'account' | 'topic' | 'script';
  targetId: string;
  targetLabel: string;
  clientName?: string;
  accountName?: string;
  fieldKey: string;
  fieldLabel: string;
  before: string;
  after: string;
  reason?: string;
  /** 生成建议时的当前值指纹（乐观校验防旧建议覆盖人工修改） */
  beforeHash: string;
}

export interface AiChangeProposal {
  id: string;
  conversationId: string;
  messageId?: string | null;
  title: string;
  summary: string;
  items: AiChangeItem[];
  status: 'pending' | 'executed' | 'cancelled' | 'failed' | 'undone' | 'stale' | string;
  result?: {
    executed?: { targetLabel: string; fieldLabel: string; after: string }[];
    verification?: { text: string }[];
  };
  error?: string;
  createdAt: string;
  resolvedAt?: string | null;
  undoneAt?: string | null;
}

export interface AiChangeProposalListResponse {
  items: AiChangeProposal[];
}

/** 上传附件解析结果 */
export interface AiUploadResult {
  id: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  parsedText: string;
  charCount: number;
  parseStatus: 'success' | 'failed';
  parseError?: string;
}

/* ===================== 知识学习（内容方法论子导航） ===================== */

/** 资料类型：pdf/word/excel/csv/markdown/txt/audio/video(预留)/text(直接粘贴) */
export type KnowledgeSourceType = 'pdf' | 'word' | 'excel' | 'csv' | 'markdown' | 'txt' | 'audio' | 'video' | 'text';

/** 作用范围：global 全局（默认）/ client 客户专属 / account 账号专属 / persona 个人私密 */
export type KnowledgeScope = 'global' | 'client' | 'account' | 'persona';

/** 来源性质：platform_rule 平台官方规则 / course_view 课程观点 / personal_experience 个人经验 / unknown 未知 */
export type KnowledgeOriginType = 'platform_rule' | 'course_view' | 'personal_experience' | 'unknown';

/** 学习状态：pending 排队 / processing 学习中 / completed 已完成 / failed 失败 / disabled 已停用 */
export type KnowledgeStatus = 'pending' | 'processing' | 'completed' | 'failed' | 'disabled';

export const KNOWLEDGE_SOURCE_TYPE_LABELS: Record<KnowledgeSourceType, string> = {
  pdf: 'PDF',
  word: 'Word',
  excel: 'Excel',
  csv: 'CSV',
  markdown: 'Markdown',
  txt: 'TXT',
  audio: '音频',
  video: '视频（预留）',
  text: '粘贴文本',
};

export const KNOWLEDGE_SCOPE_LABELS: Record<KnowledgeScope, string> = {
  global: '全局通用',
  client: '客户专属',
  account: '账号专属',
  persona: '个人私密',
};

export const KNOWLEDGE_ORIGIN_LABELS: Record<KnowledgeOriginType, string> = {
  platform_rule: '平台官方规则',
  course_view: '课程观点',
  personal_experience: '个人经验',
  unknown: '未注明',
};

export const KNOWLEDGE_STATUS_LABELS: Record<KnowledgeStatus, string> = {
  pending: '排队中',
  processing: '学习中',
  completed: '已完成',
  failed: '学习失败',
  disabled: '已停用',
};

/** 自动分类 */
export interface KnowledgeCategory {
  name: string;
  description?: string;
}

/** 冲突 / 过时提示 */
export interface KnowledgeConflict {
  topic: string;
  detail: string;
  sources?: string[];
  /** 建议采用的来源提示（若可判定） */
  suggestion?: string;
}

/** 带来源定位的原文块（页码 / 时间点） */
export interface KnowledgeTextBlock {
  locator: string;
  text: string;
}

/** 自动沉淀的「可应用方法 / 知识点」 */
export interface KnowledgeItem {
  id: string;
  docId: string;
  category: string;
  title: string;
  content: string;
  applicableScene: string;
  sourceLocator: string;
  originType: KnowledgeOriginType;
  sourceDate: string | null;
  tags: string[];
  createdAt: string;
}

export interface KnowledgeDoc {
  id: string;
  title: string;
  sourceType: KnowledgeSourceType;
  fileName: string;
  mimeType: string;
  fileSize: number;
  fileHash?: string | null;
  charCount: number;
  /** 关联对象展示名（列表接口填充） */
  clientName?: string;
  accountName?: string;
  scope: KnowledgeScope;
  scopeConfirmed: boolean;
  clientId: string | null;
  accountId: string | null;
  personaId: string | null;
  sourceOrigin: KnowledgeOriginType;
  publisher: string;
  sourceDate: string | null;
  status: KnowledgeStatus;
  progress: string;
  error: string;
  parseNote: string;
  summary: string;
  categories: KnowledgeCategory[];
  conflicts: KnowledgeConflict[];
  durationSeconds: number;
  attempts: number;
  learnedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface KnowledgeDocDetail extends KnowledgeDoc {
  rawText: string;
  textBlocks: KnowledgeTextBlock[];
  items: KnowledgeItem[];
}

export interface KnowledgeDocListResponse {
  items: KnowledgeDoc[];
  total: number;
  counts?: Record<string, number>;
}

export interface KnowledgeSearchHit {
  item: KnowledgeItem;
  doc: Pick<KnowledgeDoc, 'id' | 'title' | 'sourceType' | 'scope' | 'clientId' | 'accountId' | 'personaId' | 'sourceOrigin' | 'sourceDate' | 'publisher'>;
  score: number;
}

export interface KnowledgeSearchResponse {
  items: KnowledgeSearchHit[];
  total: number;
  query: string;
}

export interface KnowledgeUploadResponse {
  doc: KnowledgeDoc;
  /** 同一文件已存在（未删除）时返回已有记录，不重复保存、不重复学习 */
  duplicate?: boolean;
}

export interface KnowledgeScopeUpdatePayload {
  scope?: KnowledgeScope;
  clientId?: string | null;
  accountId?: string | null;
  personaId?: string | null;
  sourceOrigin?: KnowledgeOriginType;
  publisher?: string;
  sourceDate?: string | null;
  title?: string;
  scopeConfirmed?: boolean;
}

/* ============================ 对标账号与高表现作品（阶段四：热点雷达 / 对标账号联动） ============================ */

export type BenchmarkPlatform = 'douyin' | 'shipinhao' | 'xiaohongshu' | 'bilibili';

export const BENCHMARK_PLATFORM_LABELS: Record<BenchmarkPlatform, string> = {
  douyin: '抖音',
  shipinhao: '视频号',
  xiaohongshu: '小红书',
  bilibili: 'B站',
};

export const BENCHMARK_PLATFORM_OPTIONS: BenchmarkPlatform[] = ['douyin', 'shipinhao', 'xiaohongshu', 'bilibili'];

/** 对标账号（明确关联当前运营账号 accountId，并冗余所属客户 clientId 用于隔离） */
export interface BenchmarkAccount {
  id: string;
  accountId: string;
  accountName: string;
  clientId: string | null;
  clientName: string | null;
  platform: BenchmarkPlatform;
  nickname: string;
  profileUrl: string;
  bio: string;
  followers: number;
  worksCount: number;
  industry: string;
  remark: string;
  isActive: boolean;
  /** 实际已录入的作品条数 */
  worksRecorded: number;
  /** 高表现作品条数 */
  highWorksCount: number;
  createdAt: string;
  updatedAt: string;
}

/** 对标作品（手动录入的公开作品数据，可标记为高表现） */
export interface BenchmarkWork {
  id: string;
  benchmarkAccountId: string;
  title: string;
  platform: BenchmarkPlatform;
  publishedAt: string;
  plays: number;
  likes: number;
  comments: number;
  shares: number;
  collects: number;
  durationSeconds: number;
  url: string;
  tags: string[];
  hook: string;
  summary: string;
  isHighPerformance: boolean;
  note: string;
  createdAt: string;
  updatedAt: string;
}

export interface BenchmarkAccountCreateRequest {
  accountId: string;
  platform: BenchmarkPlatform;
  nickname: string;
  profileUrl?: string;
  bio?: string;
  followers?: number;
  worksCount?: number;
  industry?: string;
  remark?: string;
  isActive?: boolean;
}

export interface BenchmarkAccountUpdateRequest {
  platform?: BenchmarkPlatform;
  nickname?: string;
  profileUrl?: string;
  bio?: string;
  followers?: number;
  worksCount?: number;
  industry?: string;
  remark?: string;
  isActive?: boolean;
}

export interface BenchmarkWorkCreateRequest {
  title: string;
  publishedAt?: string;
  plays?: number;
  likes?: number;
  comments?: number;
  shares?: number;
  collects?: number;
  durationSeconds?: number;
  url?: string;
  tags?: string[];
  hook?: string;
  summary?: string;
  isHighPerformance?: boolean;
  note?: string;
}

export type BenchmarkWorkUpdateRequest = Partial<BenchmarkWorkCreateRequest>;

export interface BenchmarkListQuery {
  accountId?: string;
  clientId?: string;
  platform?: string;
  keyword?: string;
  includeInactive?: boolean;
}
