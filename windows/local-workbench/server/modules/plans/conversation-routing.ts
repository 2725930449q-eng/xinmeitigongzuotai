const PLAN_MARKER = '=== 方案正文 ===';
const THINK_MARKER = /^\s*===\s*思考\s*===\s*/;

function normalize(message: string): string { return message.replace(/\s+/g, '').trim(); }
function blocksAction(text: string): boolean {
  return /(?:不要|不用|不需要|暂不|先别|先不|别急着)(?:再|帮我|给我|直接|现在|马上)*(?:生成|写|做|制作|出|修改|调整|优化|重做)/.test(text)
    || /(?:如何|怎么|怎样|为什么|什么是|什么叫|是否需要|要不要|需不需要).{0,12}(?:生成|制作|修改|调整|优化|方案)/.test(text)
    || /(?:生成|制作|修改|调整|优化).{0,8}(?:需要什么|有什么|怎么做|如何做|是什么意思|是什么|的区别|的流程)/.test(text);
}

export function isPlanSyncRequest(message: string): boolean {
  const text = normalize(message);
  if (/(?:不要|不用|先别|暂不|别)(?:再|把方案)?(?:同步|写入|保存|回填|复制|搬)/.test(text)
    || /怎么|如何|为什么|能否识别|是否支持|会怎样/.test(text)) return false;
  return /(?:同步|写入|回填|保存|复制|搬)(?:到|至|进|在|在了)?(?:页面)?左(?:侧|栏|边)/.test(text)
    || /左(?:侧|栏|边)(?:方案区|文档|面板)?(?:同步|回填|更新)(?:一下|方案|这版|吧|$)/.test(text);
}

export function isPlanGenerationRequest(message: string): boolean {
  const text = normalize(message);
  if (blocksAction(text) || /(?:不要|不用|先别|先不|暂不)(?:再|直接|开始)?(?:生成|出|写|制作)(?:正式)?方案/.test(text)) return false;
  // A user's explicit stop ends intake; the remaining gaps must not block a formal plan.
  const stopIntake = /(?:别(?:再)?问(?:了)?|不要(?:再)?(?:追问|提问|问)|不用(?:再)?(?:追问|提问|问)|停止(?:追问|提问)|结束(?:追问|提问)|不再(?:追问|提问)|不问了)/.test(text);
  const discussingStop = /(?:这句话|什么意思|会怎样|会怎么样|能识别|是否支持|怎么识别|如何识别)/.test(text);
  if (stopIntake && !discussingStop) return true;
  // Polite questions such as “能帮我出方案吗” are requests, not consultation.
  return /(?:生成方案|开始生成|开始制作|创建方案|生成完整方案|生成吧|开始吧|重新生成|重新做一个|重做|重来|写一个方案)/.test(text)
    || /(?:只需要|只需|直接|现在|请|麻烦|帮我|给我|为我|可以|能不能|能否).{0,18}(?:给我|提供|输出|写|做|制作|生成|出).{0,10}(?:完整|运营|新媒体|正式)?方案/.test(text)
    || /(?:给我|输出|提供|制作|写|做|生成|出)(?:一份|一个|个)?(?:完整的|完整|最终的|正式的|运营|新媒体运营)?方案(?:就行|即可|吧|了|。|！|!|$)/.test(text);
}

export function isPlanModificationRequest(message: string, hasPlan: boolean): boolean {
  if (!hasPlan) return false;
  const text = normalize(message);
  if (blocksAction(text)) return false;
  return /(?:请|麻烦|帮我|可以|能不能|能否)?.{0,5}(?:修改|修订|修正|改进|优化|完善|补充|调整|改一下|改改|帮我改|帮我调)/.test(text)
    || /(?:把|将).{1,40}(?:改为|改成|换成|调整为|提高到|降低到|增加到|减少到|延长到|缩短到|去掉|删除)/.test(text)
    || /(?:增加到|减少到|提高到|降低到|延长到|缩短到|添加|删除掉|去掉|更换|换一下)/.test(text);
}

/** Conservative fallback: six distinct section headings with substantive bodies, not a list of section names. */
export function extractCompletePlan(text: string): string | null {
  const groups = [
    '方案摘要', '目标拆解', '受众与平台适配', '内容体系', '阶段规划(?:表)?', '执行与复盘(?:计划)?',
  ];
  let first = -1; let previousEnd = 0;
  for (let i = 0; i < groups.length; i++) {
    const heading = new RegExp('(?:^|\\n)[ \\t]*(?:#{1,6}[ \\t]*)?(?:[（(]?[一二三四五六1-6]+[）)、.．][ \\t]*)?(?:\\*\\*)?' + groups[i] + '(?:\\*\\*)?[ \\t]*(?:[：:][^\\n]*)?(?:\\r?\\n|$)', 'g');
    heading.lastIndex = previousEnd;
    const match = heading.exec(text);
    if (!match || (i > 0 && text.slice(previousEnd, match.index).trim().length < 8)) return null;
    if (i === 0) first = match.index;
    previousEnd = heading.lastIndex;
  }
  if (text.slice(previousEnd).trim().length < 8) return null;
  return text.slice(first).trim();
}

/** Cursor-based incremental parser: no content searches based on emitted text and no duplication. */
export class ConversationPlanStreamParser {
  private pending = '';
  private started = false;
  thinking = '';
  plan = '';
  constructor(private readonly emit: (type: 'thinking' | 'plan_text', text: string) => void) {}
  push(chunk: string): void {
    if (this.started) { this.plan += chunk; this.emit('plan_text', chunk); return; }
    this.pending += chunk;
    const index = this.pending.indexOf(PLAN_MARKER);
    if (index < 0) return;
    this.thinking = this.pending.slice(0, index).replace(THINK_MARKER, '').trim();
    if (this.thinking) this.emit('thinking', this.thinking);
    this.started = true;
    this.plan = this.pending.slice(index + PLAN_MARKER.length);
    this.pending = '';
    if (this.plan) this.emit('plan_text', this.plan);
  }
  finish(): { thinking: string; plan: string } {
    if (!this.started) {
      const fallback = extractCompletePlan(this.pending);
      if (fallback) {
        this.plan = fallback;
        this.emit('plan_text', fallback);
      }
      // No marker and no full plan is never reported as a successful generation.
      this.pending = '';
    }
    return { thinking: this.thinking, plan: this.plan.trim() };
  }
}
