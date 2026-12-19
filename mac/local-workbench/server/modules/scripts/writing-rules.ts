/**
 * 写作规则（蒸馏版去 AI 味）：词表 + 句式黑名单 + 合规扫描 + 分形式写作规则。
 *
 * 这些规则同时用于三处：
 * 1. 生成前注入提示词（告诉模型怎么写）
 * 2. 生成后质检（quality-checker.ts 五维打分 / 词表命中清单）
 * 3. 定向修补提示词（只针对问题句做最小修补）
 *
 * 防误杀白名单（这些属于正常表达，不在禁用词表里）：
 * - 正常设问（“这到底是怎么回事？”）
 * - 正常比喻（“像算账一样算清楚”）
 * - 反复出现的品牌/业务全称（如客户公司名、产品全称）
 * - 正常被动句（“被平台限流了”）
 * - 口播里的口语连接（“你/你的/其实/说白了”）
 */

/** 视觉短文案类型：大字报 / 图集（短平快并列屏，跳过句长方差与停顿检查） */
export function isVisualShortCopyType(scriptType?: string | null): boolean {
  return scriptType === 'big_text_poster' || scriptType === 'image_carousel';
}

/**
 * AI 套话 / 平台运营黑话 / 蒸馏自 deai-promax 的短视频高发 AI 词。
 * 注意：
 * - 完整保留 风口/红利/矩阵/打法/方法论，生成规则里不得截断词表；
 * - 已移除单独禁用词「而是」（避免误杀口语里的“不是A，而是B”之外的正常用法），
 *   改由 BANNED_PATTERNS 的「不是…而是…」句式负责。
 */
export const BANNED_PHRASES: string[] = [
  // 开场套话
  '在这个时代',
  '在这个快速',
  '随着',
  '众所周知',
  '不得不说',
  '话不多说',
  '直接上干货',
  '家人们',
  '宝子们',
  '老铁们',
  '你有没有发现',
  '今天给大家',
  '看完这条视频',
  '点赞收藏',
  '关注我',
  // 八股连接
  '首先',
  '其次',
  '最后一点',
  '总而言之',
  '综上所述',
  '不仅仅是',
  '让我们',
  // 运营黑话
  '赋能',
  '抓手',
  '闭环',
  '底层逻辑',
  '颗粒度',
  '组合拳',
  '护城河',
  '降维打击',
  '赛道',
  '破圈',
  '出圈',
  '情绪价值',
  '价值感',
  '认知升级',
  '迭代思维',
  '长期主义',
  '复利',
  '风口',
  '红利',
  '矩阵',
  '打法',
  '方法论',
  // 夸大词（蒸馏自 deai-promax）
  '至关重要',
  '不可或缺',
  '深远影响',
  '标志着',
  '彰显了',
  '举足轻重',
  '里程碑',
  // 模糊归因
  '行业报告显示',
  '专家认为',
  '研究表明',
  '业内人士认为',
  // 协作口吻
  '作为AI',
  '作为 AI',
  '希望这能帮',
  '接下来我们将',
  // 通用积极结尾
  '未来可期',
  '前景广阔',
  '毫无疑问',
];

/** 句式黑名单：正则（针对空泛排比、假靶子、八股句式） */
export const BANNED_PATTERNS: { pattern: RegExp; label: string }[] = [
  { pattern: /不是[^。！？]{2,12}而是/g, label: '不是…而是…' },
  { pattern: /与其[^。！？]{2,12}不如/g, label: '与其…不如…' },
  { pattern: /当你[^。！？]{2,15}的时候/g, label: '当你…的时候' },
  { pattern: /如果你[^。！？]{2,15}那么/g, label: '如果…那么…' },
  { pattern: /第一[，、][\s\S]{0,60}第二[，、]/g, label: '第一…第二…' },
  // 三段式形容词堆叠（假靶子/空泛排比）：“专业的、丰富的、严谨的”
  {
    pattern: /[\u4e00-\u9fa5]{2}的[、，,][\u4e00-\u9fa5]{2}的[、，,][\u4e00-\u9fa5]{2}的/g,
    label: '三段式形容词堆叠',
  },
];

/** 内置广告法绝对化高风险词：只提示/标注，不擅自改写业务事实 */
export const AD_COMPLIANCE_PHRASES: string[] = [
  '最好',
  '最佳',
  '最高级',
  '最优',
  '顶级',
  '顶尖',
  '极致',
  '极品',
  '唯一',
  '独家',
  '首选',
  '根治',
  '包治',
  '痊愈',
  '药到病除',
  '万能',
  '100%有效',
  '百分之百有效',
  '绝对有效',
  '国家级',
  '国际级',
];

/** “第一”后面跟这些字时属于序数词/日常惯用语（第一步/第一时间/第一反应…），不算绝对化用语 */
const FIRST_SAFE_FOLLOWERS = '步个次条部分周月年天期章节句段层类种项批轮遍边页屏行列画面镜点时件反关眼印手线版波';

/** 开场钩子的六种类型 */
export const HOOK_TYPES = [
  { key: 'counter_intuitive', label: '反常识', hint: '先说一个和大家直觉相反的事实' },
  { key: 'account', label: '算账', hint: '直接报一个数字，把账算给观众看' },
  { key: 'conflict', label: '冲突', hint: '摆出一个具体矛盾或对立面' },
  { key: 'experience', label: '亲历', hint: '用自己的第一人称经历开场' },
  { key: 'question', label: '提问', hint: '问一个观众心里正犯嘀咕的问题' },
  { key: 'contrast', label: '对比', hint: '把两种做法/两种结果摆在一起' },
] as const;

/** 账号合规禁忌拆词：按常见分隔符拆成词条，逐条在正文中匹配 */
export function splitComplianceTaboos(complianceTaboos?: string | null): string[] {
  if (!complianceTaboos) return [];
  return complianceTaboos
    .split(/[\n\r,，、;；。.\/｜|]+/)
    .map((word) => word.trim())
    .filter((word) => word.length >= 2 && !/^(无|暂无|没有|none)$/i.test(word));
}

/**
 * 合规扫描：内置广告法绝对化高风险词 + 账号 complianceTaboos 拆词匹配。
 * 仅做提醒/标注，返回命中的词（去重），不修改原文。
 */
export function scanCompliance(content: string, complianceTaboos?: string | null): string[] {
  const hits = new Set<string>();
  if (!content) return [];
  for (const phrase of AD_COMPLIANCE_PHRASES) {
    if (content.includes(phrase)) hits.add(phrase);
  }
  // “第一”仅在不作序数词时提醒（排除第一步/第一次/第一天…）
  let from = 0;
  for (;;) {
    const index = content.indexOf('第一', from);
    if (index === -1) break;
    const next = content.charAt(index + 2);
    if (!next || !FIRST_SAFE_FOLLOWERS.includes(next)) hits.add('第一');
    from = index + 2;
  }
  for (const word of splitComplianceTaboos(complianceTaboos)) {
    if (content.includes(word)) hits.add(word);
  }
  return [...hits];
}

/**
 * 注入提示词的写作规则。
 * 控制在 ≤22 行：正向要求 + 硬禁项 + 完整词表（不截断）。
 */
export function buildWritingRules(scriptType?: string | null): string {
  const visual = isVisualShortCopyType(scriptType);
  const bannedList = BANNED_PHRASES.join('、');
  const patternList = BANNED_PATTERNS.map((item) => item.label).join('、');
  const lines = [
    '## 写作规则（蒸馏版去 AI 味；违反按不合格处理）',
    '1. 优先级：合规禁忌 & 人物设定 & 客户事实 > 账号记忆卡 > 方法论/本规则 > 句式与参考样本；事实不够就少讲，严禁补编。',
    visual
      ? '2. 大字报/图集：短平快并列屏文案，一屏一个信息点，句子短、直给、可一字一屏；不写口播长句和旁白，不做句长方差/停顿节奏检查。'
      : '2. 口播稿：前 3 秒钩子直入，每 5-8 秒推进一个新信息；口语短句、好念、能直接照读，允许“你/你的/其实/说白了”，禁止“大抵/姑且”等书面词和网文套词。',
    '3. 事实红线：严禁编造资料/原文/联网结果里没有的数字、案例、因果；无法核验的事实标注“待核实”或不写。',
    '4. 标点硬禁：禁止揭晓式破折号“——”、提示语冒号（核心是：/原因在于：/结论是：）、英文弯/直引号混用。',
    `5. 句式硬禁：${patternList}。`,
    '6. 白名单（正常表达，不算 AI 味）：正常设问、正常比喻、反复出现的品牌/业务全称、正常被动句。',
    `7. 以下词一律不许出现：${bannedList}。`,
    '8. 结尾给具体判断或具体动作，不喊口号、不“点赞关注”；结构由内容决定，不为套模板或参考样本分段。',
  ];
  return lines.join('\n');
}

/** 扫描正文里的套话/黑话与句式黑名单，返回命中的词句标签（去重） */
export function checkBanned(content: string): string[] {
  if (!content) return [];
  const hits = new Set<string>();
  for (const phrase of BANNED_PHRASES) {
    if (content.includes(phrase)) hits.add(phrase);
  }
  for (const item of BANNED_PATTERNS) {
    const matches = content.match(item.pattern);
    if (matches && matches.length > 0) hits.add(item.label);
  }
  return [...hits];
}

/** 生成钩子时给模型的类型清单 */
export function buildHookTypeList(): string {
  return HOOK_TYPES.map((item) => `- ${item.label}：${item.hint}`).join('\n');
}
