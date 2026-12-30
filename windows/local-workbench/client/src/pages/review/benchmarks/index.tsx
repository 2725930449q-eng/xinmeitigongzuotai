import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Plus, RefreshCw, ArrowUpRight, Users2, Trash2, Pencil, Flame, Search } from 'lucide-react';
import { toast } from 'sonner';
import { BenchmarkIcon } from '../icons';
import { formatNumber } from '../types';
import { GradientAvatar, SectionCard, EmptyHint, PageHeader, ReviewShell } from '../ui';
import { getList as getAccounts } from '@client/src/api/accounts';
import { getList as getClients } from '@client/src/api/clients';
import {
  createBenchmark,
  listBenchmarks,
  removeBenchmark,
  updateBenchmark,
} from '@client/src/api/benchmarks';
import { extractErrorMessage } from '@client/src/utils/error-message';
import {
  BENCHMARK_PLATFORM_LABELS,
  BENCHMARK_PLATFORM_OPTIONS,
  type BenchmarkAccount,
  type BenchmarkPlatform,
} from '@shared/api.interface';

interface AccountOption {
  id: string;
  name: string;
  clientId: string;
  clientName: string;
}

const PLATFORM_TONE: Record<BenchmarkPlatform, string> = {
  douyin: 'tag-blush',
  shipinhao: 'tag-mint',
  xiaohongshu: 'tag-peach',
  bilibili: 'tag-blue',
};

const EMPTY_FORM = {
  accountId: '',
  platform: 'douyin' as BenchmarkPlatform,
  nickname: '',
  profileUrl: '',
  bio: '',
  followers: '',
  worksCount: '',
  industry: '',
  remark: '',
};

const BenchmarksPage = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<BenchmarkAccount | null>(null);
  const [deleting, setDeleting] = useState<BenchmarkAccount | null>(null);
  const [form, setForm] = useState({ ...EMPTY_FORM });
  const [keyword, setKeyword] = useState('');
  const [accountFilter, setAccountFilter] = useState('');
  const [platformFilter, setPlatformFilter] = useState('');

  const { data, refetch, isFetching, isLoading } = useQuery({
    queryKey: ['benchmarks'],
    queryFn: () => listBenchmarks(),
    refetchInterval: 60000,
  });

  const { data: accountData } = useQuery({
    queryKey: ['benchmark-account-options'],
    queryFn: () => getAccounts({ page: 1, pageSize: 200 }),
  });
  const { data: clientData } = useQuery({
    queryKey: ['benchmark-client-options'],
    queryFn: () => getClients({ page: 1, pageSize: 100 }),
  });

  const clientNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of clientData?.items ?? []) {
      map.set(c.id, (c as unknown as { clientName?: string }).clientName ?? '');
    }
    return map;
  }, [clientData]);

  const accountOptions = useMemo<AccountOption[]>(
    () =>
      (accountData?.items ?? []).map((a) => {
        const raw = a as unknown as { accountName?: string; clientId?: string };
        const clientId = raw.clientId ?? '';
        return {
          id: a.id,
          name: raw.accountName ?? '未命名账号',
          clientId,
          clientName: clientId ? clientNameMap.get(clientId) ?? '' : '',
        };
      }),
    [accountData, clientNameMap],
  );

  const items = data?.items ?? [];
  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return items.filter((item) => {
      if (accountFilter && item.accountId !== accountFilter) return false;
      if (platformFilter && item.platform !== platformFilter) return false;
      if (kw) {
        const hay = `${item.nickname} ${item.bio} ${item.industry} ${item.remark} ${item.accountName} ${item.clientName ?? ''}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });
  }, [items, keyword, accountFilter, platformFilter]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (editing) {
        return updateBenchmark(editing.id, {
          platform: form.platform,
          nickname: form.nickname.trim(),
          profileUrl: form.profileUrl.trim(),
          bio: form.bio.trim(),
          followers: Number(form.followers) || 0,
          worksCount: Number(form.worksCount) || 0,
          industry: form.industry.trim(),
          remark: form.remark.trim(),
        });
      }
      return createBenchmark({
        accountId: form.accountId,
        platform: form.platform,
        nickname: form.nickname.trim(),
        profileUrl: form.profileUrl.trim(),
        bio: form.bio.trim(),
        followers: Number(form.followers) || 0,
        worksCount: Number(form.worksCount) || 0,
        industry: form.industry.trim(),
        remark: form.remark.trim(),
      });
    },
    onSuccess: () => {
      toast.success(editing ? '对标账号已更新' : '已添加对标账号，可进入详情录入高表现作品');
      setOpen(false);
      setEditing(null);
      setForm({ ...EMPTY_FORM });
      void queryClient.invalidateQueries({ queryKey: ['benchmarks'] });
    },
    onError: (error) => toast.error(extractErrorMessage(error, '保存失败，请检查填写内容')),
  });

  const removeMutation = useMutation({
    mutationFn: (id: string) => removeBenchmark(id),
    onSuccess: () => {
      toast.success('已删除对标账号');
      setDeleting(null);
      void queryClient.invalidateQueries({ queryKey: ['benchmarks'] });
    },
    onError: (error) => toast.error(extractErrorMessage(error, '删除失败')),
  });

  const toggleActiveMutation = useMutation({
    mutationFn: (item: BenchmarkAccount) => updateBenchmark(item.id, { isActive: !item.isActive }),
    onSuccess: (updated) => {
      toast.success(updated.isActive ? '已启用，将参与选题/脚本参考' : '已停用，不再参与选题/脚本参考');
      void queryClient.invalidateQueries({ queryKey: ['benchmarks'] });
    },
    onError: (error) => toast.error(extractErrorMessage(error, '操作失败')),
  });

  const openCreate = () => {
    setEditing(null);
    setForm({ ...EMPTY_FORM, accountId: accountFilter || '' });
    setOpen(true);
  };
  const openEdit = (item: BenchmarkAccount) => {
    setEditing(item);
    setForm({
      accountId: item.accountId,
      platform: item.platform,
      nickname: item.nickname,
      profileUrl: item.profileUrl,
      bio: item.bio,
      followers: item.followers ? String(item.followers) : '',
      worksCount: item.worksCount ? String(item.worksCount) : '',
      industry: item.industry,
      remark: item.remark,
    });
    setOpen(true);
  };

  const selectedAccount = accountOptions.find((a) => a.id === form.accountId);
  const canSubmit = editing
    ? form.nickname.trim().length > 0
    : form.accountId.length > 0 && form.nickname.trim().length > 0;

  return (
    <ReviewShell>
      <PageHeader
        title="对标账号"
        description="手动添加同行业对标账号与高表现作品，并明确关联到当前运营账号；选题与脚本创作时按相关性参考，不照搬、不跨客户混用。"
        icon={<BenchmarkIcon className="h-5 w-5" />}
        actions={
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={() => refetch()} disabled={isFetching}>
              <RefreshCw className={isFetching ? 'mr-1 h-4 w-4 animate-spin' : 'mr-1 h-4 w-4'} />
              刷新
            </Button>
            <Button size="sm" onClick={openCreate}>
              <Plus className="mr-1 h-4 w-4" />
              添加对标账号
            </Button>
          </div>
        }
      />

      <SectionCard
        title={
          <span className="flex items-center gap-2">
            <Users2 className="h-4 w-4 text-slate-500" />
            对标列表
          </span>
        }
        extra={<span className="text-[11px] text-slate-500">{filtered.length} / {items.length} 个账号</span>}
      >
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <div className="relative min-w-[180px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <Input
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="筛选昵称 / 行业 / 备注"
              className="h-9 border-[#e9e9f0] bg-white pl-8 text-[12.5px]"
            />
          </div>
          <select
            value={accountFilter}
            onChange={(e) => setAccountFilter(e.target.value)}
            className="h-9 rounded-[9px] border border-[#e9e9f0] bg-white px-2 text-[12.5px] text-[#17171c]"
          >
            <option value="">全部运营账号</option>
            {accountOptions.map((a) => (
              <option key={a.id} value={a.id}>
                {a.clientName ? `${a.clientName} / ` : ''}{a.name}
              </option>
            ))}
          </select>
          <select
            value={platformFilter}
            onChange={(e) => setPlatformFilter(e.target.value)}
            className="h-9 rounded-[9px] border border-[#e9e9f0] bg-white px-2 text-[12.5px] text-[#17171c]"
          >
            <option value="">全部平台</option>
            {BENCHMARK_PLATFORM_OPTIONS.map((p) => (
              <option key={p} value={p}>{BENCHMARK_PLATFORM_LABELS[p]}</option>
            ))}
          </select>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {filtered.map((item) => (
            <div
              key={item.id}
              role="button"
              tabIndex={0}
              onClick={() => navigate(`/review/benchmarks/${item.id}`)}
              onKeyDown={(e) => { if (e.key === 'Enter') navigate(`/review/benchmarks/${item.id}`); }}
              className="group relative cursor-pointer overflow-hidden rounded-2xl border border-[#ececf1] bg-white p-4 text-left shadow-[0_1px_2px_rgba(17,24,39,0.04)] transition hover:-translate-y-0.5 hover:border-[#dcd4ff] hover:shadow-lg"
            >
              <div className="flex items-center gap-3">
                <GradientAvatar name={item.nickname} size={44} tone="violet" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-semibold text-[#17171c]">{item.nickname}</span>
                    <ArrowUpRight className="h-3.5 w-3.5 text-slate-500 transition group-hover:text-[#5b3df5]" />
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    <span className={`tag-pill ${PLATFORM_TONE[item.platform] ?? 'tag-neutral'}`}>
                      {BENCHMARK_PLATFORM_LABELS[item.platform] ?? item.platform}
                    </span>
                    {item.industry && <span className="tag-pill tag-neutral">{item.industry}</span>}
                    {!item.isActive && <span className="tag-pill tag-neutral">已停用</span>}
                  </div>
                </div>
              </div>

              <div className="mt-2.5 text-[11px] text-slate-500">
                关联运营账号：
                <span className="text-[#43434f]">
                  {item.clientName ? `${item.clientName} / ` : ''}{item.accountName || '未命名账号'}
                </span>
              </div>
              <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-slate-400">
                {item.bio || item.remark || '暂无简介'}
              </p>

              <div className="mt-3 grid grid-cols-3 gap-2">
                <div className="rounded-xl border border-[#f0f0f4] bg-[#fafafc] px-2.5 py-2">
                  <div className="text-[11px] text-slate-500">粉丝</div>
                  <div className="text-sm font-semibold tabular-nums text-[#17171c]">{formatNumber(item.followers)}</div>
                </div>
                <div className="rounded-xl border border-[#f0f0f4] bg-[#fafafc] px-2.5 py-2">
                  <div className="text-[11px] text-slate-500">已录作品</div>
                  <div className="text-sm font-semibold tabular-nums text-[#17171c]">{item.worksRecorded}</div>
                </div>
                <div className="rounded-xl border border-[#f0f0f4] bg-[#fafafc] px-2.5 py-2">
                  <div className="text-[11px] text-slate-500">高表现</div>
                  <div className="flex items-center gap-1 text-sm font-semibold tabular-nums text-[#17171c]">
                    <Flame className="h-3.5 w-3.5 text-[#d97706]" />
                    {item.highWorksCount}
                  </div>
                </div>
              </div>

              <div className="mt-3 flex items-center justify-between">
                <span className="text-[11px] text-slate-500">
                  更新于 {item.updatedAt.slice(5, 16).replace('T', ' ')}
                </span>
                <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    title={item.isActive ? '停用（不参与选题/脚本参考）' : '启用（参与选题/脚本参考）'}
                    onClick={() => toggleActiveMutation.mutate(item)}
                    className="rounded-md px-2 py-1 text-[11px] text-slate-500 hover:bg-[#f5f5f9] hover:text-[#5b3df5]"
                  >
                    {item.isActive ? '停用' : '启用'}
                  </button>
                  <button
                    type="button"
                    title="编辑"
                    onClick={() => openEdit(item)}
                    className="rounded-md p-1.5 text-slate-500 hover:bg-[#f5f5f9] hover:text-[#5b3df5]"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    title="删除"
                    onClick={() => setDeleting(item)}
                    className="rounded-md p-1.5 text-slate-500 hover:bg-[#fff1f2] hover:text-[#e11d48]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
        {!isLoading && filtered.length === 0 && (
          <EmptyHint>
            {items.length === 0
              ? '还没有对标账号。点右上角「添加对标账号」，选择关联的当前运营账号并填写对标账号信息。'
              : '没有符合当前筛选条件的对标账号。'}
          </EmptyHint>
        )}
        {isLoading && <div className="py-6 text-center text-xs text-slate-500">正在加载对标账号…</div>}
      </SectionCard>

      {/* 新增 / 编辑对标账号 */}
      <Dialog open={open} onOpenChange={(v) => { setOpen(v); if (!v) { setEditing(null); setForm({ ...EMPTY_FORM }); } }}>
        <DialogContent className="max-w-[600px] border-[#ececf1] bg-white text-[#17171c]">
          <DialogHeader>
            <DialogTitle>{editing ? '编辑对标账号' : '添加对标账号'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3.5">
            <div className="grid gap-3.5 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label className="text-[12.5px]">关联当前运营账号 *</Label>
                {editing ? (
                  <div className="flex h-9 items-center rounded-[9px] border border-[#e9e9f0] bg-[#fafafc] px-2.5 text-[12.5px] text-[#43434f]">
                    {editing.clientName ? `${editing.clientName} / ` : ''}{editing.accountName}
                  </div>
                ) : (
                  <select
                    value={form.accountId}
                    onChange={(e) => setForm({ ...form, accountId: e.target.value })}
                    className="h-9 w-full rounded-[9px] border border-[#e9e9f0] bg-white px-2 text-[12.5px]"
                  >
                    <option value="">请选择运营账号（对标账号需归属到具体账号）</option>
                    {accountOptions.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.clientName ? `${a.clientName} / ` : ''}{a.name}
                      </option>
                    ))}
                  </select>
                )}
                {!editing && selectedAccount && (
                  <p className="text-[11px] text-slate-500">
                    所属客户：{selectedAccount.clientName || '未归属客户'}；对标参考仅在该账号/同客户范围内生效。
                  </p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label className="text-[12.5px]">平台 *</Label>
                <select
                  value={form.platform}
                  onChange={(e) => setForm({ ...form, platform: e.target.value as BenchmarkPlatform })}
                  className="h-9 w-full rounded-[9px] border border-[#e9e9f0] bg-white px-2 text-[12.5px]"
                >
                  {BENCHMARK_PLATFORM_OPTIONS.map((p) => (
                    <option key={p} value={p}>{BENCHMARK_PLATFORM_LABELS[p]}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid gap-3.5 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label className="text-[12.5px]">对标账号昵称 *</Label>
                <Input
                  value={form.nickname}
                  onChange={(e) => setForm({ ...form, nickname: e.target.value })}
                  placeholder="如：同城某餐饮账号"
                  className="h-9 border-[#e9e9f0] text-[12.5px]"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-[12.5px]">行业 / 垂类</Label>
                <Input
                  value={form.industry}
                  onChange={(e) => setForm({ ...form, industry: e.target.value })}
                  placeholder="如：餐饮 / 本地生活"
                  className="h-9 border-[#e9e9f0] text-[12.5px]"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label className="text-[12.5px]">主页链接</Label>
              <Input
                value={form.profileUrl}
                onChange={(e) => setForm({ ...form, profileUrl: e.target.value })}
                placeholder="可选，如 https://www.douyin.com/user/..."
                className="h-9 border-[#e9e9f0] text-[12.5px]"
              />
            </div>
            <div className="grid gap-3.5 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label className="text-[12.5px]">粉丝数（手动填写）</Label>
                <Input
                  type="number"
                  min={0}
                  value={form.followers}
                  onChange={(e) => setForm({ ...form, followers: e.target.value })}
                  placeholder="如 120000"
                  className="h-9 border-[#e9e9f0] text-[12.5px]"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-[12.5px]">作品总数（可选）</Label>
                <Input
                  type="number"
                  min={0}
                  value={form.worksCount}
                  onChange={(e) => setForm({ ...form, worksCount: e.target.value })}
                  placeholder="不填按已录作品数展示"
                  className="h-9 border-[#e9e9f0] text-[12.5px]"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label className="text-[12.5px]">账号简介 / 定位</Label>
              <Textarea
                rows={2}
                value={form.bio}
                onChange={(e) => setForm({ ...form, bio: e.target.value })}
                placeholder="该对标账号的内容方向、风格特点"
                className="border-[#e9e9f0] text-[12.5px]"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-[12.5px]">备注（可写值得借鉴的点）</Label>
              <Textarea
                rows={2}
                value={form.remark}
                onChange={(e) => setForm({ ...form, remark: e.target.value })}
                placeholder="如：开头常用反常识提问，节奏快"
                className="border-[#e9e9f0] text-[12.5px]"
              />
            </div>
            <p className="text-[11px] leading-relaxed text-slate-500">
              说明：对标账号与作品为人工录入的公开信息（不调用任何第三方收费采集接口）；录入后仅作为选题与脚本创作的同行业参考，不会照搬原文，也不会跨客户混用。
            </p>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => { setOpen(false); setEditing(null); setForm({ ...EMPTY_FORM }); }}>取消</Button>
            <Button disabled={!canSubmit || saveMutation.isPending} onClick={() => saveMutation.mutate()}>
              {saveMutation.isPending ? '保存中…' : editing ? '保存修改' : '添加对标账号'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 删除确认 */}
      <Dialog open={!!deleting} onOpenChange={(v) => !v && setDeleting(null)}>
        <DialogContent className="max-w-[460px] border-[#ececf1] bg-white text-[#17171c]">
          <DialogHeader>
            <DialogTitle>删除对标账号</DialogTitle>
          </DialogHeader>
          <p className="text-[13px] leading-relaxed text-[#43434f]">
            确定删除对标账号「{deleting?.nickname}」吗？其名下已录入的 {deleting?.worksRecorded ?? 0} 条作品也会一并删除，且删除后不再参与选题/脚本参考。
          </p>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeleting(null)}>取消</Button>
            <Button
              disabled={removeMutation.isPending}
              className="bg-[#e11d48] hover:bg-[#be123c]"
              onClick={() => deleting && removeMutation.mutate(deleting.id)}
            >
              {removeMutation.isPending ? '删除中…' : '确认删除'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </ReviewShell>
  );
};

export default BenchmarksPage;
