// ---- plugin:new_media_plan_to_json_1 ----
// ============================================================
// 插件 new_media_plan_to_json_1 (新媒体运营方案文本转结构化JSON) 的类型定义
// 由 get_plugin_ai_json 自动生成
// ============================================================

export type NewMediaPlanToJsonOneInput = {
  /** 新媒体运营方案的完整文本内容 */
  operation_plan_text: string;
};

/**
 * const input: NewMediaPlanToJsonOneInput = { operation_plan_text };
 * capabilityClient.load('new_media_plan_to_json_1').call<NewMediaPlanToJsonOneOutput>('textToJson', input)
 * 直接返回此类型，无 .data 包装，直接解构使用：
 * const { audiencePlatform, contentSystem, stages, ... } = result;
 * 返回值形如：
 *   {"audiencePlatform":{},"contentSystem":{},"stages":[],"executionReview":{},"summary":"示例文本","goalBreakdown":{}}
 */
export type NewMediaPlanToJsonOneOutput = {
  /** 受众与平台适配，schema: {wechatStrategy: string(视频号运营策略), douyinStrategy: string(抖音运营策略)} */
  audiencePlatform: Record<string, unknown>;
  /** 内容体系，schema: {topicDirections: string(选题方向说明), contentFormats: string(内容形式说明), contentMix: string(不同类型内容的配比说明), publishRhythm: string(内容发布节奏说明)} */
  contentSystem: Record<string, unknown>;
  /** 阶段规划列表，items schema: {name: string(阶段名称), duration: string(阶段时长), focus: string(阶段重点方向), contentCount: Number(阶段计划发布内容数量), kpi: string(阶段KPI描述)} */
  stages: unknown[];
  /** 执行与复盘计划，schema: {executionChain: string(执行流程与责任分工说明), metricBaseline: string(核心指标基线说明), reviewCycle: string(复盘周期与方式说明)} */
  executionReview: Record<string, unknown>;
  /** 方案摘要，一句话定位方案核心价值与目标 */
  summary: string;
  /** 目标拆解，schema: {goal: string(整体目标描述), period: string(执行周期), kpi: string(整体KPI描述)} */
  goalBreakdown: Record<string, unknown>;
};
// ---- end:new_media_plan_to_json_1 ----

// ---- plugin:new_media_operation_assistant_1 ----
// ============================================================
// 插件 new_media_operation_assistant_1 (新媒体运营方案AI小助手) 的类型定义
// 由 get_plugin_ai_json 自动生成
// ============================================================

export type NewMediaOperationAssistantOneInput = {
  /** 用户与AI对话的输入内容，包含运营方案修改需求或相关问题 */
  user_prompt: string;
};

/**
 * const input: NewMediaOperationAssistantOneInput = { user_prompt };
 * capabilityClient.load('new_media_operation_assistant_1').callStream<NewMediaOperationAssistantOneOutput>('textGenerate', input)
 * 每个 chunk 就是下面这个扁平对象，字段名与 NewMediaOperationAssistantOneOutput 一致，外面没有 data / choices / message 包装：
 *   {"content":"示例文本","response":"示例文本"}
 * 返回值可能是 AsyncIterable<chunk>，也可能是 { output: AsyncIterable<chunk> }，取流前先归一化。
 * 逐段累加：
 *   for await (const chunk of stream) { result += chunk.content ?? ''; }
 */
export type NewMediaOperationAssistantOneOutput = {
  content: string;
  response?: string;
};
// ---- end:new_media_operation_assistant_1 ----

// ---- plugin:client_profile_to_structured_knowledge_1 ----
// ============================================================
// 插件 client_profile_to_structured_knowledge_1 (客户档案资料结构化整理) 的类型定义
// 由 get_plugin_ai_json 自动生成
// ============================================================

export type ClientProfileToStructuredKnowledgeOneInput = {
  /** 待整理的客户档案资料文本内容 */
  client_profile_text: string;
};

/**
 * const input: ClientProfileToStructuredKnowledgeOneInput = { client_profile_text };
 * capabilityClient.load('client_profile_to_structured_knowledge_1').call<ClientProfileToStructuredKnowledgeOneOutput>('textToJson', input)
 * 直接返回此类型，无 .data 包装，直接解构使用：
 * const { targets, keyInfo, todoList, ... } = result;
 * 返回值形如：
 *   {"targets":"示例文本","keyInfo":"示例文本","todoList":[],"overview":"示例文本","business":"示例文本"}
 */
export type ClientProfileToStructuredKnowledgeOneOutput = {
  /** 目标与诉求（客户的近期推广目标、期望达成的结果、痛点与需求） */
  targets: string;
  /** 关键信息（客户的目标人群、行业、预算资源、合规禁忌、对接人等其他重要信息） */
  keyInfo: string;
  /** 待补充项列表，items schema: {item: string(待补充事项描述), priority: string(优先级：高/中/低)} */
  todoList: unknown[];
  /** 客户概览（一句话总结客户是谁、做什么、核心特征） */
  overview: string;
  /** 业务与产品（客户的业务范围、主营产品/服务、核心卖点、商业模式） */
  business: string;
};
// ---- end:client_profile_to_structured_knowledge_1 ----

// ---- plugin:content_review_analysis_1 ----
// ============================================================
// 插件 content_review_analysis_1 (内容复盘分析助手) 的类型定义
// 由 get_plugin_ai_json 自动生成
// ============================================================

export type ContentReviewAnalysisOneInput = {
  /** 发布数据指标，包含播放量、点赞、评论、涨粉、完播率、爆款数等数据 */
  publish_data: string;
};

/**
 * const input: ContentReviewAnalysisOneInput = { publish_data };
 * capabilityClient.load('content_review_analysis_1').call<ContentReviewAnalysisOneOutput>('textToJson', input)
 * 直接返回此类型，无 .data 包装，直接解构使用：
 * const { insights, suggestions, summary } = result;
 * 返回值形如：
 *   {"insights":[],"suggestions":[],"summary":"示例文本"}
 */
export type ContentReviewAnalysisOneOutput = {
  /** 洞察发现数组，3-5条，items schema: {string}，每条为一个独立的发现或规律总结 */
  insights: unknown[];
  /** 下一步优化建议数组，3-5条，items schema: {string}，每条为一个具体可执行的优化方向 */
  suggestions: unknown[];
  /** 整体复盘总结，200-300字，概括本期整体表现、核心亮点和主要问题 */
  summary: string;
};
// ---- end:content_review_analysis_1 ----

// ---- plugin:customer_knowledge_image_ocr_1 ----
// ============================================================
// 插件 customer_knowledge_image_ocr_1 (客户知识库图片内容识别) 的类型定义
// 由 get_plugin_ai_json 自动生成
// ============================================================

export type CustomerKnowledgeImageOcrOneInput = {
  /** 待识别的客户知识库图片 */
  image_url: string[];
};

/**
 * const input: CustomerKnowledgeImageOcrOneInput = { image_url };
 * capabilityClient.load('customer_knowledge_image_ocr_1').callStream<CustomerKnowledgeImageOcrOneOutput>('imageUnderstanding', input)
 * 每个 chunk 就是下面这个扁平对象，字段名与 CustomerKnowledgeImageOcrOneOutput 一致，外面没有 data / choices / message 包装：
 *   {"content":"示例文本","reasoningContent":"","response":"示例文本"}
 * 返回值可能是 AsyncIterable<chunk>，也可能是 { output: AsyncIterable<chunk> }，取流前先归一化。
 * 逐段累加：
 *   for await (const chunk of stream) { result += chunk.content ?? ''; }
 */
export type CustomerKnowledgeImageOcrOneOutput = {
  content: string;
  reasoningContent?: string;
  response?: string;
};
// ---- end:customer_knowledge_image_ocr_1 ----

// ---- plugin:new_media_web_search_assistant_1 ----
// ============================================================
// 插件 new_media_web_search_assistant_1 (新媒体运营方案AI联网搜索助手) 的类型定义
// 由 get_plugin_ai_json 自动生成
// ============================================================

export type NewMediaWebSearchAssistantOneInput = {
  /** 搜索关键词，用于查找互联网上的新媒体行业信息、平台规则、竞品动态等相关内容 */
  query: string;
  /** 搜索结果处理方式（选填），例如：按时间线整理、提取关键数据、对比分析、聚焦平台规则变化等 */
  instruction?: string;
};

/**
 * const input: NewMediaWebSearchAssistantOneInput = { query, instruction };
 * capabilityClient.load('new_media_web_search_assistant_1').callStream<NewMediaWebSearchAssistantOneOutput>('searchSummary', input)
 * 每个 chunk 就是下面这个扁平对象，字段名与 NewMediaWebSearchAssistantOneOutput 一致，外面没有 data / choices / message 包装：
 *   {"content":"示例文本","summary":"示例文本"}
 * 返回值可能是 AsyncIterable<chunk>，也可能是 { output: AsyncIterable<chunk> }，取流前先归一化。
 * 逐段累加：
 *   for await (const chunk of stream) { result += chunk.content ?? ''; }
 */
export type NewMediaWebSearchAssistantOneOutput = {
  content?: string;
  summary: string;
};
// ---- end:new_media_web_search_assistant_1 ----