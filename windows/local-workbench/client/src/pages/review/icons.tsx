import { useId } from 'react';

/**
 * 复盘迭代模块的自绘图标：矢量 + 渐变 + 高光，风格统一。
 * 用 useId 生成唯一渐变 id，避免同页多图标时渐变串色。
 */

interface IconProps {
  className?: string;
}

const Frame = ({
  children,
  gradient,
  className,
}: {
  children: React.ReactNode;
  gradient: [string, string];
  className?: string;
}) => {
  const id = useId().replace(/:/g, '');
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className={className ?? 'h-5 w-5'}
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <linearGradient id={`g-${id}`} x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
          <stop stopColor={gradient[0]} />
          <stop offset="1" stopColor={gradient[1]} />
        </linearGradient>
        <linearGradient id={`h-${id}`} x1="6" y1="4" x2="18" y2="20" gradientUnits="userSpaceOnUse">
          <stop stopColor="#ffffff" stopOpacity="0.9" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0.2" />
        </linearGradient>
      </defs>
      <g stroke={`url(#g-${id})`} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        {children}
      </g>
    </svg>
  );
};

/** 自己账号：人像 + 平台卡片 */
export const OwnAccountsIcon = ({ className }: IconProps) => (
  <Frame gradient={['#93c5fd', '#60a5fa']} className={className}>
    <circle cx="9" cy="8" r="3" />
    <path d="M3.5 19c0-2.8 2.5-5 5.5-5s5.5 2.2 5.5 5" />
    <rect x="15.5" y="6" width="5" height="4" rx="1.2" />
    <rect x="15.5" y="12" width="5" height="4" rx="1.2" />
  </Frame>
);

/** 对标账号：双人 + 上升箭头 */
export const BenchmarkIcon = ({ className }: IconProps) => (
  <Frame gradient={['#c4b5fd', '#a78bfa']} className={className}>
    <circle cx="9" cy="8" r="3" />
    <path d="M3.5 19c0-2.8 2.5-5 5.5-5 1.2 0 2.3.3 3.2.9" />
    <circle cx="17" cy="9.5" r="2.3" />
    <path d="M13.8 18.5c.4-1.9 1.7-3 3.2-3s2.8 1.1 3.2 3" />
    <path d="M18.5 4.5l2 2 2-2" transform="translate(-1.2 0)" />
  </Frame>
);

/** 热点采集：火焰 + 热点信号 */
export const TrendsIcon = ({ className }: IconProps) => (
  <Frame gradient={['#fcd34d', '#f97316']} className={className}>
    <path d="M12 21c3 0 5.2-2 5.2-4.8 0-3.4-3-4.6-3-7.4 0-1.1.4-2 .9-2.8-2.6.7-4.3 2.8-4.3 5.2 0 1.1-.6 1.7-1.3 1.7-.8 0-1.4-.7-1.4-1.8C6.8 13 6.8 16.2 12 21z" />
    <path d="M12 17.6c1.2 0 2-.8 2-1.9 0-1.4-1.2-1.9-1.2-3.1-1 .6-1.6 1.6-1.6 2.7 0 .9.4 1.3-.1 1.6" />
  </Frame>
);

/** 数据复盘：柱状图 + 折线 */
export const ReviewIcon = ({ className }: IconProps) => (
  <Frame gradient={['#86efac', '#34d399']} className={className}>
    <rect x="4" y="13" width="3.2" height="7" rx="1" />
    <rect x="10.4" y="9" width="3.2" height="11" rx="1" />
    <rect x="16.8" y="5" width="3.2" height="15" rx="1" />
    <path d="M4 9.5l5-3 4 2.5 6-4" strokeWidth="1.4" opacity="0.85" />
  </Frame>
);
