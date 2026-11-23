import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { toast } from 'sonner';
import { Plus, RefreshCw, Users, ArrowUpRight, Link2 } from 'lucide-react';
import { OwnAccountsIcon } from '../icons';
import { getList as getAccounts } from '@client/src/api/accounts';
import { getList as getClients } from '@client/src/api/clients';
import {
  listBindings,
  upsertBindings,
  type ReviewAccountBinding,
} from '@client/src/api/review-accounts';
import {
  GradientAvatar,
  PlatformPill,
  SectionCard,
  EmptyHint,
  GlassCard,
  PageHeader,
  ReviewShell,
} from '../ui';
import { formatNumber, PLATFORM_LABEL, type ReviewPlatform } from '../types';

interface AccountOption {
  id: string;
  name: string;
  clientId?: string;
}

const AccountsPage = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [clientId, setClientId] = useState('');
  const [accountId, setAccountId] = useState('');
  const [douyinUrl, setDouyinUrl] = useState('');
  const [shipinhaoUrl, setShipinhaoUrl] = useState('');

  const { data, isFetching, refetch } = useQuery({
    queryKey: ['review-bindings'],
    queryFn: listBindings,
    refetchInterval: 60000,
  });

  const { data: clientData } = useQuery({
    queryKey: ['review-client-options'],
    queryFn: () => getClients({ page: 1, pageSize: 100 }),
  });

  const { data: accountData } = useQuery({
    queryKey: ['review-account-options'],
    queryFn: () => getAccounts({ page: 1, pageSize: 200 }),
  });

  const clients = useMemo(
    () =>
      (clientData?.items ?? []).map((c) => ({
        id: c.id,
        name: (c as unknown as { clientName?: string }).clientName ?? '未命名客户',
      })),
    [clientData],
  );

  const accounts = useMemo<AccountOption[]>(
    () =>
      (accountData?.items ?? []).map((a) => ({
        id: a.id,
        name: (a as unknown as { accountName?: string }).accountName ?? '未命名账号',
        clientId: (a as unknown as { clientId?: string }).clientId,
      })),
    [accountData],
  );

  const filteredAccounts = useMemo(
    () => (clientId ? accounts.filter((a) => a.clientId === clientId) : []),
    [accounts, clientId],
  );

  const saveMutation = useMutation({
    mutationFn: upsertBindings,
    onSuccess: () => {
      toast.success('已保存账号绑定');
      setOpen(false);
      setClientId('');
      setAccountId('');
      setDouyinUrl('');
      setShipinhaoUrl('');
      void queryClient.invalidateQueries({ queryKey: ['review-bindings'] });
    },
    onError: () => toast.error('保存失败，请检查账号是否已选择'),
  });

  // 按客户分组
  const grouped = useMemo(() => {
    const map = new Map<string, { clientName: string; items: ReviewAccountBinding[] }>();
    (data?.items ?? []).forEach((item) => {
      const key = item.clientId ?? 'unknown';
      const entry = map.get(key) ?? {
        clientName: item.clientName ?? '未归属客户',
        items: [],
      };
      entry.items.push(item);
      map.set(key, entry);
    });
    return Array.from(map.entries()).map(([key, value]) => ({ key, ...value }));
  }, [data]);

  // 同一账号的两个平台合并成一张卡
  const cards = useMemo(() => {
    const byAccount = new Map<string, { accountName: string; rows: ReviewAccountBinding[] }>();
    (data?.items ?? []).forEach((item) => {
      const entry = byAccount.get(item.accountId) ?? { accountName: item.accountName, rows: [] };
      entry.rows.push(item);
      byAccount.set(item.accountId, entry);
    });
    return byAccount;
  }, [data]);

  const totalAccounts = cards.size;

  return (
    <ReviewShell>
      <PageHeader
        title="自己账号"
        description="从「客户信息 → 账号档案」选择账号，再录入抖音 / 视频号主页链接，用于采集真实数据。"
        icon={<OwnAccountsIcon className="h-5 w-5" />}
        actions={
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={() => refetch()} disabled={isFetching}>
              <RefreshCw className={isFetching ? 'mr-1 h-4 w-4 animate-spin' : 'mr-1 h-4 w-4'} />
              刷新
            </Button>
            <Button size="sm" onClick={() => setOpen(true)}>
              <Plus className="mr-1 h-4 w-4" />
              新增账号绑定
            </Button>
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        {[
          { label: '已绑定账号', value: `${totalAccounts} 个` },
          { label: '已完成绑定平台', value: `${data?.items.length ?? 0} 个` },
          { label: '客户数', value: `${grouped.length} 个` },
        ].map((item, i) => (
          <div
            key={item.label}
            className="glass-card animate-fade-up relative overflow-hidden px-4 py-3.5"
            style={{ animationDelay: `${i * 60}ms` }}
          >
            <div className="text-[11px] uppercase tracking-[0.12em] text-slate-400">{item.label}</div>
            <div className="mt-1.5 bg-gradient-to-br from-white via-slate-100 to-slate-400 bg-clip-text text-xl font-bold tabular-nums text-transparent">
              {item.value}
            </div>
          </div>
        ))}
      </div>

      {grouped.length === 0 && (
        <EmptyHint>
          还没有绑定任何平台账号。点右上角「新增账号绑定」，先选客户、再选账号档案，然后粘贴抖音 / 视频号主页链接。
        </EmptyHint>
      )}

      {grouped.map((group, groupIndex) => (
        <SectionCard
          key={group.key}
          delay={groupIndex * 90}
          title={
            <span className="flex items-center gap-2">
              <Users className="h-4 w-4 text-slate-500" />
              {group.clientName}
            </span>
          }
          extra={<span className="text-[11px] text-slate-500">{group.items.length} 个平台绑定</span>}
        >
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {Array.from(
              group.items.reduce((acc, item) => {
                const list = acc.get(item.accountId) ?? [];
                list.push(item);
                acc.set(item.accountId, list);
                return acc;
              }, new Map<string, ReviewAccountBinding[]>()),
            ).map(([accountId, rows], index) => (
              <GlassCard
                key={accountId}
                delay={index * 70}
                onClick={() => navigate(`/review/accounts/${accountId}`)}
                className="p-4"
              >
                <div className="flex items-center gap-3">
                  <GradientAvatar name={rows[0].accountName} size={44} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-semibold text-slate-50">
                        {rows[0].accountName}
                      </span>
                      <ArrowUpRight className="h-3.5 w-3.5 text-slate-500" />
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500">
                      {rows.length === 2 ? '双平台已绑定' : '单平台已绑定'}
                    </div>
                  </div>
                </div>

                <div className="mt-4 space-y-2">
                  {(['douyin', 'shipinhao'] as ReviewPlatform[]).map((platform) => {
                    const row = rows.find((r) => r.platform === platform);
                    return (
                      <div
                        key={platform}
                        className="flex items-center justify-between rounded-xl border border-white/[0.06] bg-slate-950/40 px-3 py-2.5"
                      >
                        <div className="flex items-center gap-2">
                          <PlatformPill platform={platform} />
                          {row?.nickname && (
                            <span className="text-xs text-slate-300">{row.nickname}</span>
                          )}
                        </div>
                        <div className="text-right">
                          {row ? (
                            <span className="text-xs tabular-nums text-slate-300">
                              {row.followers ? `${formatNumber(row.followers)} 粉` : '待采集'}
                            </span>
                          ) : (
                            <span className="text-[11px] text-slate-600">未绑定</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="mt-3 flex items-center gap-1 text-[11px] text-slate-500">
                  <Link2 className="h-3 w-3" />
                  {rows.length} 个平台链接
                </div>
              </GlassCard>
            ))}
          </div>
        </SectionCard>
      ))}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-[560px]">
          <DialogHeader>
            <DialogTitle>新增账号绑定</DialogTitle>
          </DialogHeader>

          <div className="space-y-4">
            <div className="grid gap-2">
              <Label>1. 选择客户</Label>
              <Select
                value={clientId}
                onValueChange={(value) => {
                  setClientId(value);
                  setAccountId('');
                }}
              >
                <SelectTrigger>
                  <SelectValue placeholder="选择客户" />
                </SelectTrigger>
                <SelectContent>
                  {clients.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid gap-2">
              <Label>2. 选择该客户名下的账号</Label>
              <Select
                value={accountId}
                onValueChange={setAccountId}
                disabled={!clientId || filteredAccounts.length === 0}
              >
                <SelectTrigger>
                  <SelectValue
                    placeholder={clientId ? '选择账号档案' : '请先选择客户'}
                  />
                </SelectTrigger>
                <SelectContent>
                  {filteredAccounts.map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {clientId && filteredAccounts.length === 0 && (
                <p className="text-xs text-amber-300">
                  该客户下还没有账号档案，请先到「账号档案」新增。
                </p>
              )}
            </div>

            <div className="grid gap-2">
              <Label>3. 抖音账号</Label>
              <Input
                placeholder="主页链接，或 sec_uid（MS4wLjAB… 开头）"
                value={douyinUrl}
                onChange={(e) => setDouyinUrl(e.target.value)}
              />
              <p className="text-xs text-slate-500">
                支持 douyin.com/user/… 、v.douyin.com 短链，或直接填 sec_uid。
              </p>
            </div>

            <div className="grid gap-2">
              <Label>4. 视频号账号</Label>
              <Input
                placeholder="视频号ID（sph… 开头）或 v2_…@finder"
                value={shipinhaoUrl}
                onChange={(e) => setShipinhaoUrl(e.target.value)}
              />
              <p className="text-xs text-slate-500">
                视频号没有可分享的主页链接，需要填视频号ID——登录视频号助手首页即可看到（形如 sphVgVhbCpDnSvh）。
              </p>
            </div>

            <Badge variant="secondary" className="bg-slate-700/60 text-slate-300">
              填链接后即可采集；暂不采集也不影响保存
            </Badge>
          </div>

          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              取消
            </Button>
            <Button
              disabled={!accountId || (!douyinUrl.trim() && !shipinhaoUrl.trim()) || saveMutation.isPending}
              onClick={() =>
                saveMutation.mutate({
                  accountId,
                  douyinUrl: douyinUrl.trim(),
                  shipinhaoUrl: shipinhaoUrl.trim(),
                })
              }
            >
              保存绑定
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </ReviewShell>
  );
};

export default AccountsPage;
