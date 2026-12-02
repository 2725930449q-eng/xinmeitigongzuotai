import React from 'react';
import { useQuery } from '@tanstack/react-query';
import ReactECharts from 'echarts-for-react';
import type { EChartsOption } from 'echarts';
import {
  FileText,
  Clock,
  Users,
  Flame,
  TrendingUp,
  PieChart,
  ListTodo,
  Send,
  AlertCircle,
} from 'lucide-react';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from '@client/src/components/ui/card';
import { getStats } from '@client/src/api/dashboard';
import {
  WORKFLOW_STATUS_LABELS,
} from '@shared/api.interface';
import type { Topic, PublishItem } from '@shared/api.interface';

const CHART_COLORS = ['#3B82F6', '#10B981', '#F59E0B', '#8B5CF6', '#EF4444'];

interface StatCardProps {
  icon: React.ReactNode;
  label: string;
  value: number;
  trend?: string;
  trendUp?: boolean;
  iconBg: string;
  iconColor: string;
}

const StatCard: React.FC<StatCardProps> = ({
  icon,
  label,
  value,
  trend,
  trendUp,
  iconBg,
  iconColor,
}) => (
  <Card className="hover-elevate transition-transform duration-300 hover:-translate-y-0.5">
    <CardContent className="p-5">
      <div className="flex items-start justify-between">
        <div>
          <p className="text-sm text-muted-foreground mb-1">{label}</p>
          <p className="text-2xl font-bold text-foreground">
            {value.toLocaleString()}
          </p>
          {trend && (
            <p
              className={`text-xs mt-2 ${
                trendUp ? 'text-[#10B981]' : 'text-[#EF4444]'
              }`}
            >
              {trendUp ? '↑' : '↓'} {trend}
            </p>
          )}
        </div>
        <div
          className="p-3 rounded-lg"
          style={{ backgroundColor: iconBg, color: iconColor }}
        >
          {icon}
        </div>
      </div>
    </CardContent>
  </Card>
);

const StatCardSkeleton: React.FC = () => (
  <Card>
    <CardContent className="p-5">
      <div className="flex items-start justify-between">
        <div className="flex-1">
          <div className="h-4 w-20 bg-slate-700/50 rounded mb-2 animate-pulse" />
          <div className="h-7 w-16 bg-slate-700/50 rounded mb-2 animate-pulse" />
          <div className="h-3 w-24 bg-slate-700/30 rounded animate-pulse" />
        </div>
        <div className="w-11 h-11 bg-slate-700/50 rounded-lg animate-pulse" />
      </div>
    </CardContent>
  </Card>
);

const ChartCardSkeleton: React.FC = () => (
  <Card className="min-h-[400px]">
    <CardHeader>
      <div className="h-5 w-32 bg-slate-700/50 rounded animate-pulse" />
      <div className="h-4 w-40 bg-slate-700/30 rounded mt-1 animate-pulse" />
    </CardHeader>
    <CardContent>
      <div className="h-[300px] bg-slate-700/20 rounded-lg animate-pulse" />
    </CardContent>
  </Card>
);

const ListCardSkeleton: React.FC = () => (
  <Card className="min-h-[400px]">
    <CardHeader>
      <div className="h-5 w-28 bg-slate-700/50 rounded animate-pulse" />
      <div className="h-4 w-36 bg-slate-700/30 rounded mt-1 animate-pulse" />
    </CardHeader>
    <CardContent className="space-y-3">
      {[0, 1, 2, 3, 4].map((i: number) => (
        <div
          key={i}
          className="h-12 bg-slate-700/30 rounded animate-pulse"
          style={{ animationDelay: `${i * 100}ms` }}
        />
      ))}
    </CardContent>
  </Card>
);

const DashboardPage: React.FC = () => {
  const { data, isLoading, error } = useQuery({
    queryKey: ['dashboard', 'stats'],
    queryFn: getStats,
  });

  const trendOption: EChartsOption = data?.contentTrend?.length
    ? {
        tooltip: { trigger: 'axis' },
        legend: { bottom: 0, data: ['生成数量'], textStyle: { color: '#6f6f7d' } },
        grid: {
          left: '3%',
          right: '6%',
          bottom: '22%',
          containLabel: true,
        },
        xAxis: {
          type: 'category',
          data: data.contentTrend.map((item) => item.date.slice(5)),
          boundaryGap: false,
          axisLabel: { fontSize: 11, color: '#8b8b98' },
          axisLine: { lineStyle: { color: '#e6e6ec' } },
          axisTick: { show: false },
        },
        yAxis: {
          type: 'value',
          axisLabel: { color: '#8b8b98' },
          axisLine: { show: false },
          axisTick: { show: false },
          splitLine: { lineStyle: { color: '#f0f0f4' } },
        },
        series: [
          {
            name: '生成数量',
            type: 'line',
            smooth: true,
            data: data.contentTrend.map((item) => item.count),
            itemStyle: { color: '#3B82F6' },
            areaStyle: {
              color: {
                type: 'linear',
                x: 0,
                y: 0,
                x2: 0,
                y2: 1,
                colorStops: [
                  { offset: 0, color: 'rgba(59, 130, 246, 0.3)' },
                  { offset: 1, color: 'rgba(59, 130, 246, 0.02)' },
                ],
              },
            },
          },
        ],
      }
    : {
        tooltip: { trigger: 'axis' },
        legend: { bottom: 0, data: ['生成数量'], textStyle: { color: '#6f6f7d' } },
        grid: {
          left: '3%',
          right: '6%',
          bottom: '22%',
          containLabel: true,
        },
        xAxis: {
          type: 'category',
          data: [],
          boundaryGap: false,
          axisLabel: { fontSize: 11, color: '#8b8b98' },
          axisLine: { lineStyle: { color: '#e6e6ec' } },
          axisTick: { show: false },
        },
        yAxis: {
          type: 'value',
          axisLabel: { color: '#8b8b98' },
          axisLine: { show: false },
          axisTick: { show: false },
          splitLine: { lineStyle: { color: '#f0f0f4' } },
        },
        series: [{ name: '生成数量', type: 'line', data: [] }],
      };

  const pieOption: EChartsOption = data?.statusDistribution?.length
    ? {
        tooltip: {
          trigger: 'item',
          formatter: (params) => {
            if (Array.isArray(params)) return '';
            return `${params.name}: ${params.value} (${
              (params as { percent?: number }).percent ?? 0
            }%)`;
          },
        },
        legend: { bottom: 0, type: 'scroll', textStyle: { color: '#6f6f7d' } },
        color: CHART_COLORS,
        series: [
          {
            name: '选题状态',
            type: 'pie',
            radius: ['40%', '70%'],
            center: ['50%', '45%'],
            avoidLabelOverlap: false,
            label: { show: false },
            emphasis: { label: { show: false } },
            data: data.statusDistribution.map((item) => ({
              name: item.label,
              value: item.count,
            })),
          },
        ],
      }
    : {
        tooltip: { trigger: 'item' },
        legend: { bottom: 0, type: 'scroll', textStyle: { color: '#6f6f7d' } },
        color: CHART_COLORS,
        series: [
          {
            name: '选题状态',
            type: 'pie',
            radius: ['40%', '70%'],
            center: ['50%', '45%'],
            label: { show: false },
            emphasis: { label: { show: false } },
            data: [],
          },
        ],
      };

  const recentTopics: Topic[] = data?.recentTopics ?? [];
  const pendingReviews: PublishItem[] = data?.pendingReviews ?? [];

  return (
    <div className="p-6 space-y-6" data-ai-section-type="card-stat">
      {/* 页面标题 */}
      <div>
        <h1 className="text-[28px] font-bold text-foreground">数据总览</h1>
        <p className="text-muted-foreground mt-2 text-sm">
          全链路运营数据一目了然，AI 驱动高效决策
        </p>
      </div>

      {/* 错误提示 */}
      {error && (
        <div className="flex items-center gap-2 p-4 bg-destructive/10 border border-destructive/30 rounded-lg text-destructive">
          <AlertCircle size={18} />
          <span className="text-sm">数据加载失败，请稍后重试</span>
        </div>
      )}

      {/* 统计卡片 */}
      <div
        className="grid gap-4"
        style={{
          gridTemplateColumns:
            'repeat(auto-fit, minmax(240px, 1fr))',
        }}
      >
        {isLoading
          ? [0, 1, 2, 3].map((i: number) => <StatCardSkeleton key={i} />)
          : [
              {
                icon: <FileText size={24} />,
                label: '本周生成内容数',
                value: data?.weeklyGeneratedCount ?? 0,
                trend: '较上周 +12%',
                trendUp: true,
                iconBg: 'rgba(59, 130, 246, 0.1)',
                iconColor: '#3B82F6',
              },
              {
                icon: <Clock size={24} />,
                label: '待确认发布',
                value: data?.pendingPublishCount ?? 0,
                trend: `${data?.pendingPublishCount ?? 0} 条待审核`,
                trendUp: true,
                iconBg: 'rgba(245, 158, 11, 0.1)',
                iconColor: '#F59E0B',
              },
              {
                icon: <Users size={24} />,
                label: '账号总数',
                value: data?.accountCount ?? 0,
                trend: '活跃中',
                trendUp: true,
                iconBg: 'rgba(139, 92, 246, 0.1)',
                iconColor: '#8B5CF6',
              },
              {
                icon: <Flame size={24} />,
                label: '爆款内容数',
                value: data?.hitContentCount ?? 0,
                trend: '累计爆款',
                trendUp: true,
                iconBg: 'rgba(16, 185, 129, 0.1)',
                iconColor: '#10B981',
              },
            ].map((stat, index) => (
              <StatCard key={index} {...stat} />
            ))}
      </div>

      {/* 图表区 */}
      <div
        className="grid gap-4"
        style={{
          gridTemplateColumns:
            'repeat(auto-fit, minmax(400px, 1fr))',
        }}
      >
        {isLoading ? (
          <>
            <ChartCardSkeleton />
            <ChartCardSkeleton />
          </>
        ) : (
          <>
            <Card className="hover-elevate min-h-[400px]">
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2">
                  <TrendingUp size={18} className="text-[#3B82F6]" />
                  内容生成趋势
                </CardTitle>
                <CardDescription>近 7 天内容产出数量</CardDescription>
              </CardHeader>
              <CardContent>
                <ReactECharts
                  option={trendOption}
                  theme="ud"
                  className="h-[300px] w-full"
                />
              </CardContent>
            </Card>

            <Card className="hover-elevate min-h-[400px]">
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2">
                  <PieChart size={18} className="text-[#8B5CF6]" />
                  选题状态分布
                </CardTitle>
                <CardDescription>各状态选题占比统计</CardDescription>
              </CardHeader>
              <CardContent>
                <ReactECharts
                  option={pieOption}
                  theme="ud"
                  className="h-[300px] w-full"
                />
              </CardContent>
            </Card>
          </>
        )}
      </div>

      {/* 列表区 */}
      <div
        className="grid gap-4"
        style={{
          gridTemplateColumns:
            'repeat(auto-fit, minmax(400px, 1fr))',
        }}
      >
        {isLoading ? (
          <>
            <ListCardSkeleton />
            <ListCardSkeleton />
          </>
        ) : (
          <>
            <Card className="hover-elevate min-h-[400px]">
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2">
                  <ListTodo size={18} className="text-[#3B82F6]" />
                  最近选题
                </CardTitle>
                <CardDescription>最新创建的 5 条选题</CardDescription>
              </CardHeader>
              <CardContent>
                {recentTopics.length === 0 ? (
                  <div className="h-[300px] flex items-center justify-center text-muted-foreground text-sm">
                    暂无选题数据
                  </div>
                ) : (
                  <div className="space-y-2">
                    {recentTopics.map((topic: Topic) => (
                      <div
                        key={topic.id}
                        className="flex items-center justify-between p-3 rounded-lg bg-slate-800/40 hover:bg-slate-800/70 transition-colors"
                      >
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium text-foreground truncate">
                            {topic.title}
                          </p>
                          <p className="text-xs text-muted-foreground mt-1">
                            {topic.accountName} ·{' '}
                            {new Date(topic.createdAt).toLocaleDateString(
                              'zh-CN',
                            )}
                          </p>
                        </div>
                        <span
                          className="ml-3 px-2 py-1 text-xs rounded-md shrink-0"
                          style={{
                            backgroundColor:
                              topic.status === 'completed'
                                ? 'rgba(16, 185, 129, 0.15)'
                                : topic.status === 'in_progress'
                                  ? 'rgba(59, 130, 246, 0.15)'
                                  : 'rgba(245, 158, 11, 0.15)',
                            color:
                              topic.status === 'completed'
                                ? '#10B981'
                                : topic.status === 'in_progress'
                                  ? '#3B82F6'
                                  : '#F59E0B',
                          }}
                        >
                          {WORKFLOW_STATUS_LABELS[topic.status] ??
                            topic.status}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            <Card className="hover-elevate min-h-[400px]">
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2">
                  <Send size={18} className="text-[#F59E0B]" />
                  待确认发布
                </CardTitle>
                <CardDescription>等待审核确认的发布内容</CardDescription>
              </CardHeader>
              <CardContent>
                {pendingReviews.length === 0 ? (
                  <div className="h-[300px] flex items-center justify-center text-muted-foreground text-sm">
                    暂无待发布内容
                  </div>
                ) : (
                  <div className="space-y-2">
                    {pendingReviews.map((item: PublishItem) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between p-3 rounded-lg bg-slate-800/40 hover:bg-slate-800/70 transition-colors"
                      >
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium text-foreground truncate">
                            {item.scriptTitle}
                          </p>
                          <p className="text-xs text-muted-foreground mt-1">
                            {item.accountName} ·{' '}
                            {item.platforms.length > 0
                              ? item.platforms.slice(0, 2).join(' / ')
                              : '未指定平台'}
                          </p>
                        </div>
                        <span className="ml-3 px-2 py-1 text-xs rounded-md shrink-0 bg-amber-500/15 text-amber-400">
                          待确认
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </>
        )}
      </div>
    </div>
  );
};

export default DashboardPage;
