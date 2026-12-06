/**
 * 写作规则：反 AI 味 + 钩子类型 + 结构要求。
 *
 * 这些规则同时用于两处：
 * 1. 生成前注入提示词（告诉模型怎么写）
 * 2. 生成后扫描（命中套话就重写一次）
 */

/** AI 套话 / 平台运营黑话，出现即判定"AI 味重" */
export const BANNED_PHRASES = [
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
  '首先',
  '其次',
  '最后一点',
  '总而言之',
  '综上所述',
  '不仅仅是',
  '而是',
  '让我们',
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
];

/** 句式黑名单：正则 */
export const BANNED_PATTERNS: { pattern: RegExp; label: string }[] = [
  { pattern: /不是[^。！？]{2,12}而是/g, label: '不是…而是…' },
  { pattern: /与其[^。！？]{2,12}不如/g, label: '与其…不如…' },
  { pattern: /当你[^。！？]{2,15}的时候/g, label: '当你…的时候' },
  { pattern: /如果你[^。！？]{2,15}那么/g, label: '如果…那么…' },
  { pattern: /第一[，、][\s\S]{0,60}第二[，、]/g, label: '第一…第二…' },
];

/** 开场钩子的六种类型 */
export const HOOK_TYPES = [
  { key: 'counter_intuitive', label: '反常识', hint: '先说一个和大家直觉相反的事实' },
  { key: 'account', label: '算账', hint: '直接报一个数字，把账算给观众看' },
  { key: 'conflict', label: '冲突', hint: '摆出一个具体矛盾或对立面' },
  { key: 'experience', label: '亲历', hint: '用自己的第一人称经历开场' },
  { key: 'question', label: '提问', hint: '问一个观众心里正犯嘀咕的问题' },
  { key: 'contrast', label: '对比', hint: '把两种做法/两种结果摆在一起' },
] as const;

/** 注入提示词的写作规则（紧凑版，避免把提示词撑爆） */
export function buildWritingRules(): string {
  return [
    '## 写作规则（违反即判为不合格）',
    '1. 开头第一句必须直接进入钩子，禁止寒暄、禁止自我介绍、禁止"今天给大家讲"。',
    '2. 以短句为主，单句不超过 25 字；允许口语碎片和断句，不要书面长句。',
    '3. 每 2-3 句必须出现一个具体的东西：数字、时间、地点、人名、动作或场景。',
    '4. 用第一人称讲具体的事，不要用"我们"泛指，不要讲抽象道理。',
    '5. 禁止"首先/其次/最后"、禁止"不是…而是…"、禁止排比、禁止总分总。',
    '6. 结尾给一个具体判断或具体动作，不要喊口号、不要"点赞关注"。',
    '7. 以下词一律不许出现：' + BANNED_PHRASES.slice(0, 40).join('、') + '。',
    '8. 结构由内容决定：先把这条要讲的事想清楚，再决定分几段；禁止为了套用某个模板或参考样本而分段。',
  ].join('\n');
}

/** 扫描正文里的套话，返回命中的词句 */
export function checkBanned(content: string): string[] {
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
