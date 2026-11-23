import { useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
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
    label: '设置',
    items: [
      { path: '/settings/ai', label: 'AI 接口配置', icon: Sparkles },
      { path: '/settings/feishu', label: '飞书连接配置', icon: Settings },
      { path: '/settings/data-api', label: '数据 API 配置', icon: KeyRound },
    ],
  },
];

const Layout = () => {
  const location = useLocation();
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
    <div className="flex h-screen w-full bg-background text-foreground overflow-hidden">
      <aside className="app-sidebar app-scroll w-60 flex-shrink-0 flex flex-col">
        <div className="h-16 flex items-center gap-3 px-5 border-b border-sidebar-border">
          <div className="app-logo w-9 h-9 rounded-lg bg-gradient-to-br from-primary to-accent flex items-center justify-center">
            <img src="/liangce-logo.png" alt="良策科技 Logo" className="w-full h-full object-cover" />
          </div>
          <div>
            <div className="font-semibold text-sm text-sidebar-foreground">
              良策新媒体工作台
            </div>
            <div className="text-xs text-muted-foreground">新媒体运营</div>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto py-3 px-3 space-y-5">
          {navGroups.map((group) => (
            <div key={group.label}>
              <div className="px-3 mb-2 text-xs font-medium text-muted-foreground uppercase tracking-wider">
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
                          className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm transition-colors ${
                            parentActive
                              ? 'nav-item-active text-sidebar-primary-foreground'
                              : 'nav-item text-sidebar-foreground/70 hover:text-sidebar-foreground'
                          }`}
                        >
                          <Icon className="w-4 h-4 flex-shrink-0" />
                          <span className="flex-1 text-left truncate">
                            {item.label}
                          </span>
                          {isExpanded ? (
                            <ChevronDown className="w-3 h-3" />
                          ) : (
                            <ChevronRight className="w-3 h-3" />
                          )}
                        </button>
                        {isExpanded && item.children && (
                          <div className="mt-1 ml-4 space-y-1 border-l border-sidebar-border pl-3">
                            {item.children.map((child) => {
                              const active = isChildActive(child.path, item.children ?? []);
                              return (
                                <NavLink
                                  key={child.path}
                                  to={child.path}
                                  className={`flex items-center gap-2 px-3 py-1.5 rounded-md text-xs transition-colors ${
                                    active
                                      ? 'nav-item-active text-sidebar-primary-foreground'
                                      : 'nav-item text-sidebar-foreground/60 hover:text-sidebar-foreground'
                                  }`}
                                >
                                  <span className="flex-1 truncate">
                                    {child.label}
                                  </span>
                                  {active && (
                                    <ChevronRight className="w-3 h-3" />
                                  )}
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
                      className={`flex items-center gap-3 px-3 py-2 rounded-lg text-sm transition-colors ${
                        isActive
                          ? 'bg-sidebar-accent text-sidebar-primary-foreground'
                          : 'text-sidebar-foreground/70 hover:text-sidebar-foreground hover:bg-sidebar-accent/50'
                      }`}
                    >
                      <Icon className="w-4 h-4 flex-shrink-0" />
                      <span className="flex-1 truncate">{item.label}</span>
                      {isActive && <ChevronRight className="w-3 h-3" />}
                    </NavLink>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="p-3 border-t border-sidebar-border">
          <div className="flex items-center gap-3 px-2 py-2">
            <div className="w-8 h-8 rounded-full bg-gradient-to-br from-primary to-accent flex items-center justify-center text-xs font-bold text-white">
              {LOCAL_USER_NAME.charAt(0).toUpperCase()}
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-sm font-medium truncate">
                {LOCAL_USER_NAME}
              </div>
              <div className="text-xs text-muted-foreground truncate">
                {LOCAL_USER_EMAIL}
              </div>
            </div>
          </div>
          <VersionBadge />
        </div>
      </aside>

      <main className="app-main-bg app-scroll flex-1 overflow-y-auto">
        <Outlet />
      </main>
    </div>
  );
};

export default Layout;
