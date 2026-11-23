import type { CSSProperties, ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { PLATFORM_LABEL, formatNumber, type ReviewPlatform } from './types';

/** 页面外壳：极光背景 + 内容层。 */
export const ReviewShell = ({ children }: { children: ReactNode }) => (
  <div className="relative isolate min-h-full p-6 lg:p-8">
    {/* 极光光斑 */}
    <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
      <div className="absolute -left-24 -top-32 h-[28rem] w-[28rem] rounded-full bg-blue-600/20 blur-[120px] [animation:float-slow_9s_ease-in-out_infinite]" />
      <div className="absolute right-[-6rem] top-24 h-[24rem] w-[24rem] rounded-full bg-violet-600/18 blur-[120px] [animation:float-slow_11s_ease-in-out_infinite_reverse]" />
      <div className="absolute bottom-[-8rem] left-1/3 h-[22rem] w-[22rem] rounded-full bg-emerald-500/12 blur-[120px]" />
    </div>
    <div className="relative space-y-6">{children}</div>
  </div>
);

/** 玻璃卡片容器。 */
export const GlassCard = ({
  children,
  className,
  hover = true,
  delay = 0,
  onClick,
}: {
  children: ReactNode;
  className?: string;
  hover?: boolean;
  delay?: number;
  onClick?: () => void;
}) => {
  const style: CSSProperties = { animationDelay: `${delay}ms` };
  const base = cn(
    'glass-card glass-topline animate-fade-up p-4',
    !hover && 'hover:translate-y-0 hover:border-slate-700/40 hover:shadow-none',
    onClick && 'cursor-pointer text-left',
    className,
  );
  if (onClick) {
    return (
      <button type="button" style={style} onClick={onClick} className={base}>
        {children}
      </button>
    );
  }
  return (
    <div style={style} className={base}>
      {children}
    </div>
  );
};

/** 平台标识。 */
export const PlatformPill = ({
  platform,
  size = 'sm',
}: {
  platform: ReviewPlatform;
  size?: 'sm' | 'md';
}) => (
  <span
    className={cn(
      'inline-flex items-center gap-1 rounded-full border font-medium backdrop-blur',
      size === 'sm' ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs',
      platform === 'douyin'
        ? 'border-pink-400/40 bg-gradient-to-r from-pink-500/25 to-cyan-400/15 text-pink-200 shadow-[0_0_12px_-4px_rgba(236,72,153,0.6)]'
        : 'border-emerald-400/40 bg-gradient-to-r from-emerald-500/25 to-teal-400/15 text-emerald-200 shadow-[0_0_12px_-4px_rgba(16,185,129,0.6)]',
    )}
  >
    <span className={platform === 'douyin' ? 'text-pink-300' : 'text-emerald-300'}>
      {platform === 'douyin' ? '♪' : '▶'}
    </span>
    {PLATFORM_LABEL[platform]}
  </span>
);

/** 渐变头像。 */
export const GradientAvatar = ({
  name,
  size = 40,
  tone = 'blue',
}: {
  name: string;
  size?: number;
  tone?: 'blue' | 'violet' | 'emerald' | 'amber';
}) => {
  const tones: Record<string, string> = {
    blue: 'from-sky-400/70 via-blue-500/60 to-indigo-600/70 text-white shadow-blue-500/30',
    violet: 'from-fuchsia-400/70 via-violet-500/60 to-purple-600/70 text-white shadow-violet-500/30',
    emerald: 'from-emerald-400/70 via-teal-500/60 to-cyan-600/70 text-white shadow-emerald-500/30',
    amber: 'from-amber-400/70 via-orange-500/60 to-rose-600/70 text-white shadow-amber-500/30',
  };
  return (
    <div
      className={cn(
        'relative flex shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br font-semibold shadow-lg',
        tones[tone],
      )}
      style={{ width: size, height: size, fontSize: size * 0.38 }}
    >
      <span className="absolute inset-0 rounded-2xl ring-1 ring-inset ring-white/25" />
      {name.slice(0, 1)}
    </div>
  );
};

/** 数值卡：玻璃 + 渐变数字 + 图标光晕。 */
export const StatCard = ({
  label,
  value,
  suffix,
  delta,
  icon,
  tone = 'blue',
  delay = 0,
}: {
  label: string;
  value: number | string;
  suffix?: string;
  delta?: number;
  icon?: ReactNode;
  tone?: 'blue' | 'violet' | 'emerald' | 'amber';
  delay?: number;
}) => {
  const glow: Record<string, string> = {
    blue: 'text-blue-300 bg-blue-500/15 shadow-[0_0_18px_-6px_rgba(59,130,246,0.9)]',
    violet: 'text-violet-300 bg-violet-500/15 shadow-[0_0_18px_-6px_rgba(139,92,246,0.9)]',
    emerald: 'text-emerald-300 bg-emerald-500/15 shadow-[0_0_18px_-6px_rgba(16,185,129,0.9)]',
    amber: 'text-amber-300 bg-amber-500/15 shadow-[0_0_18px_-6px_rgba(245,158,11,0.9)]',
  };
  return (
    <div
      className="glass-card animate-fade-up relative overflow-hidden p-4"
      style={{ animationDelay: `${delay}ms` }}
    >
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-medium uppercase tracking-[0.12em] text-slate-400">
          {label}
        </span>
        {icon && (
          <span className={cn('flex h-7 w-7 items-center justify-center rounded-lg', glow[tone])}>
            {icon}
          </span>
        )}
      </div>
      <div className="mt-2.5 flex items-baseline gap-1.5">
        <span className="bg-gradient-to-br from-white via-slate-100 to-slate-400 bg-clip-text text-2xl font-bold tabular-nums tracking-tight text-transparent">
          {typeof value === 'number' ? formatNumber(value) : value}
        </span>
        {suffix && <span className="text-xs text-slate-500">{suffix}</span>}
      </div>
      {typeof delta === 'number' && (
        <div
          className={cn(
            'mt-1 inline-flex items-center rounded-full px-1.5 py-0.5 text-[10px] font-medium',
            delta >= 0
              ? 'bg-emerald-500/10 text-emerald-300'
              : 'bg-rose-500/10 text-rose-300',
          )}
        >
          {delta >= 0 ? '↑' : '↓'} {Math.abs(delta)}% 较上期
        </div>
      )}
    </div>
  );
};

/** 区块卡片（玻璃）。 */
export const SectionCard = ({
  title,
  extra,
  children,
  className,
  delay = 0,
}: {
  title: ReactNode;
  extra?: ReactNode;
  children: ReactNode;
  className?: string;
  delay?: number;
}) => (
  <section
    className={cn('glass-card glass-topline animate-fade-up overflow-hidden', className)}
    style={{ animationDelay: `${delay}ms` }}
  >
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] px-5 py-3.5">
      <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-50 text-soft-shadow">{title}</h2>
      {extra}
    </header>
    <div className="p-5">{children}</div>
  </section>
);

/** 作品封面占位：渐变 + 斜纹 + 流光。 */
export const CoverPlaceholder = ({ seed }: { seed: string }) => {
  const palettes = [
    'from-slate-700 via-blue-900/60 to-slate-900',
    'from-pink-900/50 via-slate-800 to-cyan-900/40',
    'from-violet-900/50 via-slate-800 to-indigo-900/50',
    'from-emerald-900/40 via-slate-800 to-teal-900/40',
  ];
  const index = seed.charCodeAt(0) % palettes.length;
  return (
    <div
      className={cn(
        'bar-shimmer relative flex aspect-[3/4] w-full items-center justify-center overflow-hidden rounded-xl bg-gradient-to-br',
        palettes[index],
      )}
    >
      <div className="absolute inset-0 opacity-25 [background-image:repeating-linear-gradient(135deg,rgba(255,255,255,0.12)_0px,rgba(255,255,255,0.12)_1px,transparent_1px,transparent_12px)]" />
      <span className="relative rounded-full border border-white/10 bg-black/20 px-2.5 py-1 text-[10px] tracking-[0.2em] text-slate-300 backdrop-blur">
        封面
      </span>
    </div>
  );
};

/** 空状态提示。 */
export const EmptyHint = ({ children }: { children: ReactNode }) => (
  <div className="rounded-2xl border border-dashed border-white/10 bg-white/[0.02] px-5 py-6 text-xs text-slate-500 backdrop-blur">
    {children}
  </div>
);

/** 页头：标题 + 副标题 + 右侧操作。 */
export const PageHeader = ({
  title,
  description,
  actions,
  icon,
}: {
  title: string;
  description: string;
  actions?: ReactNode;
  icon?: ReactNode;
}) => (
  <div className="relative overflow-hidden rounded-2xl border border-white/[0.07] bg-white/[0.03] px-5 py-4 backdrop-blur-xl">
    <div className="pointer-events-none absolute -left-10 -top-16 h-40 w-64 rounded-full bg-blue-500/15 blur-3xl" />
    <div className="pointer-events-none absolute right-8 -top-10 h-32 w-48 rounded-full bg-violet-500/10 blur-3xl" />
    <div className="relative flex flex-wrap items-center justify-between gap-4">
      <div>
        <h1 className="flex items-center gap-3 text-xl font-bold tracking-tight">
          {icon && (
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500/30 to-violet-500/20 text-blue-200 shadow-[0_0_20px_-8px_rgba(59,130,246,0.9)] ring-1 ring-inset ring-white/15">
              {icon}
            </span>
          )}
          <span className="text-slate-50 text-soft-shadow-strong">{title}</span>
        </h1>
        <p className="mt-2 text-[13px] font-medium leading-relaxed text-slate-300 text-soft-shadow">{description}</p>
      </div>
      {actions && <div className="flex items-center gap-2.5">{actions}</div>}
    </div>
  </div>
);
