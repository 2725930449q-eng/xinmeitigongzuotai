/**
 * 北京时间工具：所有日/周/月统计、日期解析统一按 Asia/Shanghai（UTC+8，无夏令时）。
 * 不依赖运行环境的本地时区。
 */
const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;

export interface BeijingNow {
  /** 北京时间 YYYY-MM-DD */
  date: string;
  /** 北京时间 HH:mm */
  time: string;
  /** 北京时间完整可读，如 2026-12-21 10:05（星期一） */
  readable: string;
  /** 星期：1=周一 … 7=周日 */
  weekday: number;
}

const WEEKDAY_NAMES = ['一', '二', '三', '四', '五', '六', '日'];

export function toBeijingParts(date: Date): { date: string; time: string; weekday: number } {
  const shifted = new Date(date.getTime() + BEIJING_OFFSET_MS);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  const hh = String(shifted.getUTCHours()).padStart(2, '0');
  const mm = String(shifted.getUTCMinutes()).padStart(2, '0');
  const jsDay = shifted.getUTCDay(); // 0=周日
  return { date: `${y}-${m}-${d}`, time: `${hh}:${mm}`, weekday: jsDay === 0 ? 7 : jsDay };
}

export function beijingNow(now: Date = new Date()): BeijingNow {
  const parts = toBeijingParts(now);
  return {
    ...parts,
    readable: `${parts.date} ${parts.time}（星期${WEEKDAY_NAMES[parts.weekday - 1]}）`,
  };
}

/** 北京时间自然日 YYYY-MM-DD → UTC 起止时刻（左闭右开） */
export function beijingDayRange(dateStr: string): { start: Date; end: Date } {
  const [y, m, d] = dateStr.split('-').map(Number);
  const start = new Date(Date.UTC(y, m - 1, d) - BEIJING_OFFSET_MS);
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return { start, end };
}

/** 在 YYYY-MM-DD 上加减天数 */
export function addBeijingDays(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const base = new Date(Date.UTC(y, m - 1, d));
  base.setUTCDate(base.getUTCDate() + days);
  return `${base.getUTCFullYear()}-${String(base.getUTCMonth() + 1).padStart(2, '0')}-${String(base.getUTCDate()).padStart(2, '0')}`;
}

/** 北京时间某日所在周的周一与周日 */
export function beijingWeekRange(dateStr: string): { start: string; end: string } {
  const parts = toBeijingParts(new Date(`${dateStr}T04:00:00Z`));
  const monday = addBeijingDays(dateStr, 1 - parts.weekday);
  return { start: monday, end: addBeijingDays(monday, 6) };
}

export function beijingMonthRange(dateStr: string): { start: string; end: string; label: string } {
  const [y, m] = dateStr.split('-').map(Number);
  const start = `${y}-${String(m).padStart(2, '0')}-01`;
  const nextMonth = m === 12 ? { y: y + 1, m: 1 } : { y, m: m + 1 };
  const end = addBeijingDays(`${nextMonth.y}-${String(nextMonth.m).padStart(2, '0')}-01`, -1);
  return { start, end, label: `${y}年${m}月` };
}

export interface BeijingDateRange {
  from: string;
  to: string;
  label: string;
  /** 范围是否有效（from <= to） */
  valid: boolean;
}

/**
 * 解析用户自然语言/日期范围：
 * - 明确日期：2026-12-01 / 2026年12月1日 / 2026/12/1
 * - 相对日期：今天、昨天、前天、明天、本周、上周、本月、上月、今年、去年、最近N天/周/个月
 */
function parseChineseNumber(raw: string): number {
  const t = raw.trim();
  if (/^\d+$/.test(t)) return Number(t);
  const digits: Record<string, number> = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  let total = 0;
  let current = 0;
  for (const ch of t) {
    if (ch === '十') {
      const base = current === 0 ? 1 : current;
      total += base * 10;
      current = 0;
    } else if (ch in digits) {
      current = digits[ch];
    } else {
      return NaN;
    }
  }
  return total + current;
}

export function resolveDateRange(text: string, now: Date = new Date()): BeijingDateRange | null {
  const t = String(text || '').trim();
  if (!t) return null;
  const nowParts = beijingNow(now);
  const today = nowParts.date;

  const mk = (from: string, to: string, label: string): BeijingDateRange => ({
    from,
    to,
    label,
    valid: from <= to,
  });

  // 最近 N 天 / 近三天 / 最近两周 / 最近三个月（支持阿拉伯数字与中文数字）
  const recent = t.match(/(?:最近|近)\s*([0-9零一二两三四五六七八九十]+)\s*(天|日|周|个?月)/);
  if (recent) {
    const parsedN = parseChineseNumber(recent[1]);
    const n = Number.isFinite(parsedN) ? Math.max(1, Math.min(3660, parsedN)) : NaN;
    if (!Number.isFinite(n)) return null;
    const unit = recent[2];
    if (unit === '周') return mk(addBeijingDays(today, -(n * 7 - 1)), today, `最近${n}周`);
    if (unit === '个月' || unit === '月') return mk(addBeijingDays(today, -(n * 30 - 1)), today, `最近${n}个月`);
    return mk(addBeijingDays(today, -(n - 1)), today, `最近${n}天`);
  }

  // 最近一周/最近一个月
  if (/最近一周|近一周|近7天|最近7天/.test(t)) return mk(addBeijingDays(today, -6), today, '最近7天');
  if (/最近一个月|近一个月|近30天|最近30天/.test(t)) return mk(addBeijingDays(today, -29), today, '最近30天');

  // 本周 / 上周 / 下周
  const week = beijingWeekRange(today);
  if (/上周|上星期/.test(t)) {
    const prev = addBeijingDays(week.start, -7);
    return mk(prev, addBeijingDays(prev, 6), '上周');
  }
  if (/下周|下星期/.test(t)) {
    const next = addBeijingDays(week.start, 7);
    return mk(next, addBeijingDays(next, 6), '下周');
  }
  if (/本周|这周|本星期|这个星期/.test(t)) return mk(week.start, week.end, '本周');

  // 本月 / 上月 / 下月
  const month = beijingMonthRange(today);
  if (/上月|上个月/.test(t)) {
    const prev = beijingMonthRange(addBeijingDays(month.start, -1));
    return mk(prev.start, prev.end, `上月（${prev.label}）`);
  }
  if (/下月|下个月/.test(t)) {
    const next = beijingMonthRange(addBeijingDays(month.end, 1));
    return mk(next.start, next.end, `下月（${next.label}）`);
  }
  if (/本月|这个月|当月/.test(t)) return mk(month.start, month.end, `本月（${month.label}）`);

  // 今年 / 去年
  const year = today.slice(0, 4);
  if (/去年/.test(t)) {
    const y = String(Number(year) - 1);
    return mk(`${y}-01-01`, `${y}-12-31`, `${y}年`);
  }
  if (/今年|本年/.test(t)) return mk(`${year}-01-01`, `${year}-12-31`, `${year}年`);

  // 今天 / 昨天 / 前天 / 明天
  if (/今天|今日|当天/.test(t)) return mk(today, today, '今天');
  if (/昨天|昨日/.test(t)) {
    const y = addBeijingDays(today, -1);
    return mk(y, y, '昨天');
  }
  if (/前天/.test(t)) {
    const y = addBeijingDays(today, -2);
    return mk(y, y, '前天');
  }
  if (/明天|明日/.test(t)) {
    const y = addBeijingDays(today, 1);
    return mk(y, y, '明天');
  }

  // 明确日期范围：2026-12-01 到 2026-12-15
  const explicitAll = extractExplicitDates(t);
  if (explicitAll.length >= 2) {
    return mk(explicitAll[0], explicitAll[1], `${explicitAll[0]} 至 ${explicitAll[1]}`);
  }
  if (explicitAll.length === 1) {
    if (/以来|至今/.test(t)) return mk(explicitAll[0], today, `${explicitAll[0]} 以来`);
    if (/之前|以前/.test(t)) return mk('2000-01-01', explicitAll[0], `${explicitAll[0]} 之前`);
    return mk(explicitAll[0], explicitAll[0], explicitAll[0]);
  }
  return null;
}

export function extractExplicitDates(text: string): string[] {
  const out: string[] = [];
  const push = (y: number, m: number, d: number) => {
    if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return;
    const date = new Date(Date.UTC(y, m - 1, d));
    if (date.getUTCMonth() !== m - 1) return;
    const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    if (!out.includes(iso)) out.push(iso);
  };
  const full = text.match(/20\d{2}\s*[-/年.]\s*(\d{1,2})\s*[-/月.]\s*(\d{1,2})\s*日?/g) ?? [];
  for (const m of full) {
    const p = m.match(/(20\d{2})\s*[-/年.]\s*(\d{1,2})\s*[-/月.]\s*(\d{1,2})/);
    if (p) push(Number(p[1]), Number(p[2]), Number(p[3]));
  }
  // 仅月份：2026-12 / 2026年12月
  if (out.length === 0) {
    const ym = text.match(/(20\d{2})\s*[-/年]\s*(\d{1,2})\s*月?/);
    if (ym) {
      const y = Number(ym[1]);
      const m = Number(ym[2]);
      if (m >= 1 && m <= 12) {
        const start = `${y}-${String(m).padStart(2, '0')}-01`;
        const range = beijingMonthRange(start);
        return [range.start, range.end];
      }
    }
  }
  return out;
}
