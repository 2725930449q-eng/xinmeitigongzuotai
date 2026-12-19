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

// ========== 飞书连接配置 ==========

export interface FeishuConfig {
  appId: string;
  appSecret: string;
  baseToken: string;
  isConfigured: boolean;
}

export interface FeishuConfigResponse {
  isConfigured: boolean;
  appId?: string;
  baseToken?: string;
  appSecretSaved?: boolean;
}

export interface FeishuConfigUpdateRequest {
  appId: string;
  appSecret: string;
  baseToken: string;
}

export interface FeishuConnectionTestResponse {
  success: boolean;
  message: string;
  tables?: string[];
}

// ========== 账号档案 ==========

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
  remark: string;
  currentFollowers: number;
  updateFrequency: string;
  personaStyle: string;
  historicalHits: string;
  competitorAccounts: string;
  aiTopicSuggestions: string;
  clientId?: string;
  clientName?: string;
  kbSummary?: AccountKbSummary;
  kbSynced?: boolean;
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
  clientId?: string;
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
  kbSynced?: boolean;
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

export interface AccountSyncFeishuRequest {
  force?: boolean;
}

export interface AccountSyncFeishuResponse {
  success: boolean;
  recordId?: string;
  status: 'created' | 'updated';
  uploadedFiles?: string[];
  failedFiles?: { fileName: string; error: string }[];
  skippedFiles?: string[];
  message?: string;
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
  kbSynced: boolean;
}

export interface ClientKbSyncResponse {
  success: boolean;
  message: string;
  recordId?: string;
  syncedAt?: string;
  details?: {
    fileUploaded?: boolean;
    recordUpdated?: boolean;
    recordCreated?: boolean;
  };
}

// ========== 运营方案 ==========

export interface PlanGoalBreakdown {
  goal: string;
  period: string;
  kpi: string;
}

export interface PlanAudiencePlatform {
  wechatStrategy: string;
  douyinStrategy: string;
}

export interface PlanContentSystem {
  topicDirections: string;
  contentFormats: string;
  contentMix: string;
  publishRhythm: string;
}

export interface PlanExecutionReview {
  executionChain: string;
  metricBaseline: string;
  reviewCycle: string;
}

export interface Plan {
  id: string;
  accountId: string;
  accountName: string;
  clientId?: string;
  clientName?: string;
  title: string;
  goal: string;
  summary: string;
  goalBreakdown: PlanGoalBreakdown;
  audiencePlatform: PlanAudiencePlatform;
  contentSystem: PlanContentSystem;
  stages: PlanStage[];
  executionReview: PlanExecutionReview;
  status: WorkflowStatus;
  aiGenerated: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PlanStage {
  name: string;
  duration: string;
  focus: string;
  contentCount: number;
  kpi: string;
}

export interface PlanListResponse {
  items: Plan[];
  total: number;
  page: number;
  pageSize: number;
}

export interface PlanGenerateRequest {
  accountId: string;
  clientId?: string;
  title: string;
  industry?: string;
  additionalNotes?: string;
}

export interface PlanGenerateResponse {
  plan: Plan;
}

export interface PlanAssistantMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  modificationSummary?: string;
  createdAt: string;
}

export interface PlanAssistantChatRequest {
  planId: string;
  message: string;
  history?: PlanAssistantMessage[];
  enableWebSearch?: boolean;
}

export interface PlanAssistantChatResponse {
  message: PlanAssistantMessage;
  updatedPlan?: Plan;
}

// ========== 方案会话（对话式生成）==========

export interface PlanConversationMessage {
  id: string;
  planId: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  createdAt: string;
}

export interface PlanConversationMessageListResponse {
  items: PlanConversationMessage[];
}

export interface PlanConversationStartRequest {
  accountId: string;
  clientId?: string;
  industry?: string;
}

export interface PlanConversationStartResponse {
  planId: string;
  message: PlanConversationMessage;
}

export interface PlanConversationChatRequest {
  message: string;
  currentPlanData?: Plan;
}

export interface PlanConversationChatResponse {
  message: PlanConversationMessage;
  updatedPlan?: Plan;
}

/** 流式对话事件类型 */
export type StreamEventType =
  | 'thinking'
  | 'plan_text'
  | 'plan_structured'
  | 'chat_message'
  | 'done'
  | 'error';

export interface PlanStreamEvent {
  type: StreamEventType;
  /** thinking: 思考过程文本 chunk；plan_text: 方案正文文本 chunk */
  text?: string;
  /** chat_message: 保存后的对话消息（最终的思考+说明） */
  message?: PlanConversationMessage;
  /** plan_structured: 结构化并保存后的方案 */
  updatedPlan?: Plan;
  /** error: 错误信息 */
  error?: string;
}

export interface PlanConversationGenerateResponse {
  plan: Plan;
}

// ========== 内容规划 ==========

export interface ContentPlan {
  id: string;
  planId: string;
  planTitle: string;
  accountId: string;
  accountName: string;
  stageName: string;
  startDate: string;
  endDate: string;
  contentQuota: number;
  contentMix: ContentMixItem[];
  status: WorkflowStatus;
  createdAt: string;
}

export interface ContentMixItem {
  format: ContentFormat;
  count: number;
  ratio: number;
}

export interface ContentPlanListResponse {
  items: ContentPlan[];
  total: number;
  page: number;
  pageSize: number;
}

// ========== 内容规划版本 ==========

export const PLANNING_VERSION_TYPES = [
  'initial',
  'ai_iterate',
  'manual_edit',
  'rollback',
] as const;
export type PlanningVersionType = (typeof PLANNING_VERSION_TYPES)[number];
export const isPlanningVersionType = (v: string): v is PlanningVersionType =>
  (PLANNING_VERSION_TYPES as readonly string[]).includes(v);
export const PLANNING_VERSION_TYPE_LABELS: Record<PlanningVersionType, string> = {
  initial: '初始版本',
  ai_iterate: 'AI 迭代',
  manual_edit: '手动编辑',
  rollback: '回滚版本',
};

export interface PlanningVersionSummary {
  id: string;
  version: number;
  versionType: PlanningVersionType;
  iterationNote: string;
  status: WorkflowStatus;
  aiGenerated: boolean;
  createdAt: string;
  isCurrent: boolean;
  parentVersionId: string | null;
  planningChainId: string;
}

export interface PlanningVersionListResponse {
  items: PlanningVersionSummary[];
  currentVersionId: string;
  totalVersions: number;
}

export interface PlanningIterateRequest {
  baseVersionId: string;
  iterationNote?: string;
}

export interface PlanningIterateResponse {
  planningId: string;
  message: ContentPlanningConversationMessage;
}

export interface PlanningRollbackRequest {
  targetVersionId: string;
  iterationNote?: string;
}

export interface PlanningRollbackResponse {
  newCurrentVersionId: string;
  version: number;
}

// ========== 内容规划文档（AI生成版，6部分结构）==========

export interface ContentPlanningDoc {
  id: string;
  planId: string;
  planTitle: string;
  accountId: string;
  accountName: string;
  title: string;
  summary: string;
  publishRhythm: ContentPlanningPublishRhythm;
  stagePlans: ContentPlanningStage[];
  contentCalendar: string;
  topicQuotas: ContentPlanningTopicQuota[];
  pendingItems: string;
  executionNotes: string;
  status: WorkflowStatus;
  aiGenerated: boolean;
  version: number;
  isCurrent: boolean;
  planningChainId: string;
  parentVersionId: string | null;
  iterationNote: string;
  versionType: PlanningVersionType;
  createdAt: string;
  updatedAt: string;
}

export interface ContentPlanningPublishRhythm {
  frequency: string;
  frequencyBasis: string;
  totalCount: number;
  dualPlatformStrategy: string;
  weeklyBeat: string;
}

export interface ContentPlanningStage {
  name: string;
  goal: string;
  duration: string;
  days: number;
  frequency: string;
  contentCount: number;
  countCalculation: string;
  contentDirections: string;
  contentMix: ContentMixItem[];
  dualPlatformApproach: string;
  kpi: string;
}

export interface ContentPlanningTopicQuota {
  stageName: string;
  topicColumn: string;
  format: ContentFormat;
  count: number;
  ratio: number;
  platforms: Platform[];
  topicDirections: string;
}

export interface ContentPlanningDocListResponse {
  items: ContentPlanningDoc[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ContentPlanningStartRequest {
  planId: string;
  accountId: string;
  /** 如果传了 baseVersionId，表示基于该版本迭代创建（走版本链）；不传且同 plan 已有 current 版本，后端返回 409 冲突 */
  baseVersionId?: string;
  iterationNote?: string;
}

export interface ContentPlanningStartResponse {
  planningId: string;
  planningChainId: string;
  version: number;
  isCurrent: boolean;
  message: ContentPlanningConversationMessage;
}

export interface ContentPlanningChatRequest {
  message: string;
  currentPlanningData?: ContentPlanningDoc;
}

export interface ContentPlanningConversationMessage {
  id: string;
  planningId: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  createdAt: string;
}

export interface ContentPlanningMessageListResponse {
  items: ContentPlanningConversationMessage[];
}

export type ContentPlanningStreamEventType =
  | 'thinking'
  | 'planning_text'
  | 'planning_structured'
  | 'chat_message'
  | 'done'
  | 'error';

export interface ContentPlanningStreamEvent {
  type: ContentPlanningStreamEventType;
  text?: string;
  message?: ContentPlanningConversationMessage;
  updatedPlanning?: ContentPlanningDoc;
  error?: string;
}

// ========== 选题 ==========

export interface Topic {
  id: string;
  contentPlanId: string;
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
  contentPlanId: string;
  count: number;
  topicDirection?: string;
  referenceTopics?: string[];
}

export interface TopicGenerateResponse {
  topics: Topic[];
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
  platforms: Platform[];
  scheduledTime?: string;
  publishedTime?: string;
  status: 'draft' | 'pending_approval' | 'approved' | 'scheduled' | 'published' | 'failed';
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
