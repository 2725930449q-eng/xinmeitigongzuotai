import { BarChart3, Eye, Heart, MessageCircle, Share2 } from 'lucide-react';

import { Card, CardContent, CardHeader, CardTitle } from '@client/src/components/ui/card';

interface Performance {
  plays?: number;
  likes?: number;
  comments?: number;
  shares?: number;
  collects?: number;
  score?: number;
  platform?: string | null;
  publishedAt?: string | null;
  syncedAt?: string;
}

const formatNumber = (value?: number) => {
  if (!value) return '0';
  if (value >= 10000) return `${(value / 10000).toFixed(1)} 万`;
  return String(value);
};

const ScriptPerformanceCard = ({ performance }: { performance?: Performance | null }) => {
  const plays = performance?.plays ?? 0;
  const hasData = plays > 0 || (performance?.score ?? 0) > 0;

  return (
    <Card className="rounded-[18px]">
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
        <CardTitle className="flex items-center gap-2 text-[15px] text-[#17171c]">
          <BarChart3 className="h-4 w-4 text-[#5b3df5]" />
          作品表现
        </CardTitle>
        {performance?.syncedAt ? (
          <span className="text-[11px] text-[#9a9aa6]">
            更新于 {new Date(performance.syncedAt).toLocaleDateString('zh-CN')}
          </span>
        ) : null}
      </CardHeader>
      <CardContent>
        {!hasData ? (
          <div className="rounded-[12px] border border-[#f0f0f4] bg-[#fbfbfd] px-3 py-2.5 text-[12px] text-[#8b8b98]">
            还没有回填数据。去「脚本记录」页点「同步作品数据」，会按标题把复盘采集到的作品数据匹配过来。
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {[
              { label: '播放', value: plays, icon: Eye },
              { label: '点赞', value: performance?.likes ?? 0, icon: Heart },
              { label: '评论', value: performance?.comments ?? 0, icon: MessageCircle },
              { label: '转发', value: performance?.shares ?? 0, icon: Share2 },
              { label: '综合分', value: performance?.score ?? 0, icon: BarChart3 },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.label} className="rounded-[12px] border border-[#f0f0f4] bg-[#fbfbfd] px-3 py-2">
                  <div className="flex items-center gap-1 text-[11px] text-[#8b8b98]">
                    <Icon className="h-3 w-3" />
                    {item.label}
                  </div>
                  <div className="mt-0.5 text-[15px] font-semibold tabular-nums text-[#17171c]">
                    {formatNumber(item.value)}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
};

export default ScriptPerformanceCard;
