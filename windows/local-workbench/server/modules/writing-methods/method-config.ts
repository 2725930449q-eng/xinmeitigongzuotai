/** 内容方法论：三层配置的结构、默认值与提示词格式化 */

export interface MethodPillar {
  name: string;
  ratio: string;
  note: string;
}

export interface MethodStructure {
  name: string;
  steps: string;
}

export interface WritingMethodConfig {
  pillars: MethodPillar[];
  angles: string[];
  hooks: string[];
  structures: MethodStructure[];
  banned: string[];
  notes: string;
}

export const DEFAULT_METHODOLOGY: WritingMethodConfig = {
  pillars: [
    { name: '专业干货', ratio: '40%', note: '可执行的方法、步骤、清单' },
    { name: '观点判断', ratio: '25%', note: '对行业现象给出明确判断' },
    { name: '亲历故事', ratio: '20%', note: '自己或客户的真实经历' },
    { name: '热点借势', ratio: '15%', note: '结合热点谈自己的看法' },
  ],
  angles: ['反常识', '算账', '避坑', '对比', '拆解', '亲历'],
  hooks: ['数字', '冲突', '提问', '反例', '承诺'],
  structures: [
    { name: '算账型', steps: '先给结论 → 拆成两三笔账 → 每笔给数字 → 给一个具体动作' },
    { name: '故事型', steps: '具体场景 → 冲突或意外 → 转折 → 一句结论' },
    { name: '拆解型', steps: '一个现象 → 为什么会这样 → 怎么做 → 怎么验证' },
  ],
  banned: ['在这个时代', '不仅仅是', '赋能', '抓手', '闭环', '底层逻辑', '降维打击'],
  notes: '优先具体名词、数字、动作；能用第一人称就不用"我们"；结尾给判断，不给口号。',
};

const stringArray = (value: unknown, limit: number): string[] => {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, limit);
};

/** 把外部输入（DB jsonb / 接口 body）规范化成配置对象 */
export function normalizeMethodConfig(input: unknown): WritingMethodConfig {
  const data = (input ?? {}) as Record<string, unknown>;

  const pillars = Array.isArray(data.pillars)
    ? data.pillars
        .map((item) => {
          const row = (item ?? {}) as Record<string, unknown>;
          return {
            name: String(row.name ?? '').trim().slice(0, 40),
            ratio: String(row.ratio ?? '').trim().slice(0, 20),
            note: String(row.note ?? '').trim().slice(0, 120),
          };
        })
        .filter((item) => item.name)
        .slice(0, 8)
    : [];

  const structures = Array.isArray(data.structures)
    ? data.structures
        .map((item) => {
          const row = (item ?? {}) as Record<string, unknown>;
          return {
            name: String(row.name ?? '').trim().slice(0, 40),
            steps: String(row.steps ?? '').trim().slice(0, 300),
          };
        })
        .filter((item) => item.name)
        .slice(0, 8)
    : [];

  return {
    pillars,
    angles: stringArray(data.angles, 12),
    hooks: stringArray(data.hooks, 12),
    structures,
    banned: stringArray(data.banned, 40),
    notes: String(data.notes ?? '').trim().slice(0, 800),
  };
}

/** 拼成提示词片段（紧凑，避免撑爆上下文） */
export function formatMethodForPrompt(config: WritingMethodConfig): string {
  const lines: string[] = ['## 内容方法论（参考经验，不是模板；按本条选题需要取舍，不要硬套）'];

  if (config.pillars.length > 0) {
    lines.push(
      '内容支柱：' +
        config.pillars
          .map((item) => `${item.name}${item.ratio ? ` ${item.ratio}` : ''}${item.note ? `（${item.note}）` : ''}`)
          .join('；'),
    );
  }
  if (config.angles.length > 0) lines.push(`可选角度：${config.angles.join('、')}`);
  if (config.hooks.length > 0) lines.push(`钩子方向：${config.hooks.join('、')}`);
  if (config.structures.length > 0) {
    lines.push('结构参考（可选，不要为了套结构而分段）：');
    config.structures.forEach((item, index) => {
      lines.push(`  ${index + 1}. ${item.name}：${item.steps}`);
    });
  }
  if (config.banned.length > 0) lines.push(`本账号额外禁用：${config.banned.join('、')}`);
  if (config.notes) lines.push(`补充要求：${config.notes}`);

  return lines.join('\n');
}
