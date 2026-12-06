import { useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  FileText,
  CalendarRange,
  Lightbulb,
  Clapperboard,
  Image,
  Scissors,
  Send,
  BarChart3,
  Users,
  Building2,
  Settings,
  ChevronRight,
  ChevronDown,
  Sparkles,
  KeyRound,
  Bell,
  Plus,
  UserRound,
  BookOpen,
  Flame,
} from 'lucide-react';
import VersionBadge from './VersionBadge';

const LOCAL_USER_NAME = import.meta.env.VITE_LOCAL_USER_NAME || '运营者';
const LOCAL_USER_EMAIL = import.meta.env.VITE_LOCAL_USER_EMAIL || '';

interface NavItem {
  path: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  children?: { path: string; label: string }[];
}

interface NavGroup {
  label: string;
  items: NavItem[];
}

const navGroups: NavGroup[] = [
  {
    label: '总览',
    items: [
      { path: '/dashboard', label: '数据仪表盘', icon: LayoutDashboard },
    ],
  },
  {
    label: '运营全流程',
    items: [
      { path: '/plans', label: '方案制作', icon: FileText },
      { path: '/planning', label: '内容规划', icon: CalendarRange },
      {
        path: '/topics',
        label: '选题',
        icon: Lightbulb,
        children: [
          { path: '/topics', label: '选题创作' },
          { path: '/topics/library', label: '选题库' },
          { path: '/topics/radar', label: '热点雷达' },
        ],
      },
      {
        path: '/scripts',
        label: '脚本',
        icon: Clapperboard,
        children: [
          { path: '/scripts/records', label: '脚本记录' },
        ],
      },
      { path: '/materials', label: '素材', icon: Image },
      { path: '/editing', label: '剪辑', icon: Scissors },
      {
        path: '/publish',
        label: '发布',
        icon: Send,
        children: [
          { path: '/publish', label: '发布管理' },
          { path: '/publish/task-queue', label: '本地执行队列' },
          { path: '/publish/login-status', label: '账号登录态' },
        ],
      },
      {
        path: '/review',
        label: '复盘迭代',
        icon: BarChart3,
        children: [
          { path: '/review/accounts', label: '自己账号' },
          { path: '/review/benchmarks', label: '对标账号' },
          { path: '/review/trends', label: '热点采集' },
          { path: '/review', label: '数据复盘' },
        ],
      },
    ],
  },
  {
    label: '基础数据',
    items: [
      { path: '/accounts', label: '账号档案', icon: Users },
      { path: '/clients', label: '客户信息', icon: Building2 },
    ],
  },
  {
    label: '知识库',
    items: [
      { path: '/knowledge/personas', label: '人物志', icon: UserRound },
      { path: '/knowledge/methodology', label: '内容方法论', icon: BookOpen },
      { path: '/knowledge/viral', label: '爆款拆解', icon: Flame },
    ],
  },
  {
    label: '设置',
    items: [
      { path: '/settings/ai', label: 'AI 接口配置', icon: Sparkles },
      { path: '/settings/feishu', label: '飞书连接配置', icon: Settings },
      { path: '/settings/data-api', label: '数据 API 配置', icon: KeyRound },
    ],
  },
];

/** 顶部欢迎语里的日期 */
function todayLabel(): string {
  const now = new Date();
  const week = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][now.getDay()];
  return `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日 ${week}`;
}

const Layout = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const [expandedItems, setExpandedItems] = useState<Set<string>>(
    new Set(['/scripts']),
  );

  const toggleExpand = (path: string) => {
    setExpandedItems((prev) => {
      const next = new Set(prev);
      if (next.has(path)) {
        next.delete(path);
      } else {
        next.add(path);
      }
      return next;
    });
  };

  const isParentActive = (item: NavItem): boolean => {
    if (!item.children) return false;
    return item.children.some(
      (child) =>
        location.pathname === child.path ||
        location.pathname.startsWith(child.path + '/'),
    );
  };

  /**
   * 子菜单高亮：同一父级下若存在路径包含关系（如 /topics 与 /topics/library），
   * 只让「最长匹配」的那一项高亮，否则父级路径会把子级一起点亮。
   */
  const isChildActive = (childPath: string, siblings: Array<{ path: string }>): boolean => {
    const candidates = siblings
      .map((sibling) => sibling.path)
      .filter((path): path is string => Boolean(path))
      .filter(
        (path) =>
          location.pathname === path ||
          location.pathname.startsWith(path === '/' ? path : path + '/'),
      )
      .sort((a, b) => b.length - a.length);

    return candidates[0] === childPath;
  };

  return (
    <div className="flex h-screen w-full overflow-hidden bg-[#f6f6f8] text-foreground">
      <aside className="app-sidebar app-scroll flex w-[232px] flex-shrink-0 flex-col">
        <div className="flex h-[58px] items-center gap-2.5 px-4">
          <div className="app-logo flex h-8 w-8 items-center justify-center overflow-hidden rounded-[10px]">
            <img src="/liangce-logo.png" alt="良策科技 Logo" className="h-full w-full object-cover" />
          </div>
          <div className="min-w-0">
            <div className="truncate text-[13.5px] font-semibold tracking-tight text-foreground">
              良策新媒体工作台
            </div>
            <div className="truncate text-[11px] text-muted-foreground">新媒体运营</div>
          </div>
        </div>

        <nav className="app-scroll flex-1 space-y-5 overflow-y-auto px-2.5 pb-3 pt-1">
          {navGroups.map((group) => (
            <div key={group.label}>
              <div className="mb-1.5 px-2.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-[#a0a0ad]">
                {group.label}
              </div>
              <div className="space-y-1">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const hasChildren = !!item.children?.length;
                  const isExpanded = expandedItems.has(item.path);
                  const parentActive = isParentActive(item);

                  if (hasChildren) {
                    return (
                      <div key={item.path}>
                        <button
                          onClick={() => toggleExpand(item.path)}
                          className={`nav-item flex w-full items-center gap-2.5 px-2.5 py-[7px] text-[13px] ${
                            parentActive
                              ? 'nav-item-active'
                              : 'text-sidebar-foreground/80 hover:text-foreground'
                          }`}
                        >
                          <Icon className="h-4 w-4 flex-shrink-0" />
                          <span className="flex-1 truncate text-left">{item.label}</span>
                          {isExpanded ? (
                            <ChevronDown className="h-3.5 w-3.5 opacity-70" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5 opacity-70" />
                          )}
                        </button>
                        {isExpanded && item.children && (
                          <div className="ml-4 mt-1 space-y-1 border-l border-[#ececf1] pl-3">
                            {item.children.map((child) => {
                              const active = isChildActive(child.path, item.children ?? []);
                              return (
                                <NavLink
                                  key={child.path}
                                  to={child.path}
                                  className={`nav-item flex items-center gap-2 px-2.5 py-[5px] text-[12.5px] ${
                                    active
                                      ? 'nav-item-active'
                                      : 'text-sidebar-foreground/70 hover:text-foreground'
                                  }`}
                                >
                                  <span className="flex-1 truncate">{child.label}</span>
                                </NavLink>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  }

                  // 叶子项：精确匹配，或匹配其子路径（带斜杠，避免 /plan 命中 /planning）
                  const isActive =
                    location.pathname === item.path ||
                    location.pathname.startsWith(
                      item.path === '/' ? '/' : item.path + '/',
                    );
                  return (
                    <NavLink
                      key={item.path}
                      to={item.path}
                      className={`nav-item flex items-center gap-2.5 px-2.5 py-[7px] text-[13px] ${
                        isActive
                          ? 'nav-item-active'
                          : 'text-sidebar-foreground/80 hover:text-foreground'
                      }`}
                    >
                      <Icon className="h-4 w-4 flex-shrink-0" />
                      <span className="flex-1 truncate">{item.label}</span>
                    </NavLink>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="border-t border-[#f0f0f4] p-2.5">
          <div className="flex items-center gap-3 rounded-[12px] bg-[#f7f7fa] px-2.5 py-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-[#7c5cfc] to-[#5b3df5] text-xs font-semibold text-white">
              {LOCAL_USER_NAME.charAt(0).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-medium text-foreground">
                {LOCAL_USER_NAME}
              </div>
              <div className="truncate text-[11px] text-muted-foreground">
                {LOCAL_USER_EMAIL || '本地账号'}
              </div>
            </div>
          </div>
          <VersionBadge />
        </div>
      </aside>

      <main className="flex flex-1 flex-col overflow-hidden">
        <header className="topbar flex h-[58px] flex-shrink-0 items-center justify-between gap-4 px-7">
          <div className="min-w-0">
            <div className="truncate text-[11.5px] text-muted-foreground">欢迎回来</div>
            <div className="truncate text-[13.5px] font-semibold tracking-tight text-foreground">
              {LOCAL_USER_NAME} · <span className="font-normal text-muted-foreground">{todayLabel()}</span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              className="flex h-8 w-8 items-center justify-center rounded-full border border-[#eeeef3] bg-white text-[#5f5f6d] transition hover:bg-[#f7f7fa]"
              title="通知"
            >
              <Bell className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => navigate('/settings/ai')}
              className="flex h-8 w-8 items-center justify-center rounded-full border border-[#eeeef3] bg-white text-[#5f5f6d] transition hover:bg-[#f7f7fa]"
              title="设置"
            >
              <Settings className="h-4 w-4" />
            </button>
            {location.pathname !== '/publish/task-queue' && (
              <button
                type="button"
                onClick={() => navigate('/publish/task-queue')}
                className="flex h-8 items-center gap-1.5 rounded-[9px] bg-[#17171c] px-3.5 text-[12.5px] font-medium text-white transition hover:bg-[#26262f]"
              >
                <Plus className="h-4 w-4" />
                新建任务
              </button>
            )}
          </div>
        </header>

        <div className="app-main-bg app-scroll flex-1 overflow-y-auto">
          <Outlet />
        </div>
      </main>
    </div>
  );
};

export default Layout;
