import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, UserRound, Quote, ListChecks, FolderOpen, Users } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@client/src/components/ui/button';
import { Card, CardContent } from '@client/src/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@client/src/components/ui/dialog';
import { Input } from '@client/src/components/ui/input';
import { Label } from '@client/src/components/ui/label';
import { createPersona, listPersonas } from '@client/src/api/personas';
import * as clientsApi from '@client/src/api/clients';
import { extractErrorMessage } from '@client/src/utils/error-message';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@client/src/components/ui/select';

const PersonasPage = () => {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [role, setRole] = useState('');
  const [clientId, setClientId] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['personas'],
    queryFn: () => listPersonas(),
  });
  const { data: clientsData } = useQuery({
    queryKey: ['clients'],
    queryFn: () => clientsApi.getList({ pageSize: 100 }),
  });
  const clients = clientsData?.items ?? [];

  const items = data?.items ?? [];

  const createMutation = useMutation({
    mutationFn: () => createPersona({ name: name.trim(), role: role.trim(), clientId: clientId || undefined }),
    onSuccess: () => {
      toast.success('人物已创建，接下来导入一段素材');
      queryClient.invalidateQueries({ queryKey: ['personas'] });
      setOpen(false);
      setName('');
      setRole('');
      setClientId('');
    },
    onError: (error) => toast.error(extractErrorMessage(error, '创建人物失败')),
  });

  const summary = useMemo(
    () => ({
      episodes: items.reduce((sum, item) => sum + item.episodeCount, 0),
      quotes: items.reduce((sum, item) => sum + item.quoteCount, 0),
    }),
    [items],
  );

  return (
    <div className="p-6 lg:p-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight text-[#17171c]">人物志</h1>
          <p className="mt-1.5 text-[13px] text-[#6f6f7d]">
            把真人说过的话蒸成人物卡：他怎么判断、怎么处理事、怎么说话，供选题与脚本直接调用。
          </p>
        </div>
        <Button size="sm" onClick={() => setOpen(true)}>
          <Plus className="mr-1 h-4 w-4" />
          新建人物
        </Button>
      </div>

      <div className="mt-5 grid gap-4 sm:grid-cols-3">
        {[
          { label: '人物', value: items.length, icon: UserRound },
          { label: '沉淀事件', value: summary.episodes, icon: ListChecks },
          { label: '原话样本', value: summary.quotes, icon: Quote },
        ].map((stat) => {
          const Icon = stat.icon;
          return (
            <Card key={stat.label} className="rounded-[18px]">
              <CardContent className="flex items-center justify-between p-5">
                <div>
                  <div className="text-[12px] text-[#8b8b98]">{stat.label}</div>
                  <div className="mt-1 text-[24px] font-semibold tabular-nums text-[#17171c]">
                    {stat.value}
                  </div>
                </div>
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#f1edff] text-[#5b3df5]">
                  <Icon className="h-4 w-4" />
                </span>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {isLoading ? (
        <div className="mt-6 text-[13px] text-[#8b8b98]">加载中…</div>
      ) : items.length === 0 ? (
        <Card className="mt-6 rounded-[18px]">
          <CardContent className="flex flex-col items-center justify-center gap-3 py-16 text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#f4f2ff] text-[#5b3df5]">
              <UserRound className="h-5 w-5" />
            </span>
            <div className="text-[14px] font-medium text-[#17171c]">还没有人物</div>
            <div className="max-w-md text-[12.5px] leading-relaxed text-[#8b8b98]">
              先建一个人物，再把一段会议或谈话的转写粘进来，系统会自动抽出事件、原话和人格卡。
            </div>
            <Button size="sm" onClick={() => setOpen(true)}>
              <Plus className="mr-1 h-4 w-4" />
              新建第一个人物
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {items.map((item) => (
            <Link key={item.id} to={`/knowledge/personas/${item.id}`} className="group block">
              <Card className="h-full rounded-[18px] transition-shadow group-hover:shadow-[0_2px_4px_rgba(16,24,40,0.04),0_16px_36px_-24px_rgba(16,24,40,0.3)]">
                <CardContent className="flex h-full flex-col p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="truncate text-[15px] font-semibold text-[#17171c]">
                        {item.name}
                      </div>
                      <div className="mt-0.5 truncate text-[12px] text-[#8b8b98]">
                        {item.role || '未填写角色'}
                        {item.clientName ? ` · ${item.clientName}` : ''}
                      </div>
                    </div>
                    <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-[#f4f2ff] text-[13px] font-semibold text-[#5b3df5]">
                      {item.name.charAt(0)}
                    </span>
                  </div>

                  <p className="mt-3 line-clamp-3 text-[12.5px] leading-relaxed text-[#5f5f6d]">
                    {item.positioning || item.summary || '还没有人格卡，导入素材后自动生成'}
                  </p>

                  <div className="mt-auto flex flex-wrap items-center gap-3 pt-4 text-[11.5px] text-[#8b8b98]">
                    <span className="inline-flex items-center gap-1">
                      <ListChecks className="h-3.5 w-3.5" />
                      {item.episodeCount} 事件
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Quote className="h-3.5 w-3.5" />
                      {item.quoteCount} 原话
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <FolderOpen className="h-3.5 w-3.5" />
                      {item.sourceCount} 素材
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Users className="h-3.5 w-3.5" />
                      {item.accountCount} 账号
                    </span>
                  </div>
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>新建人物</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="persona-name">姓名</Label>
              <Input
                id="persona-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="例如：吕总"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="persona-role">角色</Label>
              <Input
                id="persona-role"
                value={role}
                onChange={(event) => setRole(event.target.value)}
                placeholder="例如：良策科技 创始人"
              />
            </div>
            <div className="space-y-2">
              <Label>所属客户</Label>
              <Select value={clientId || '__none__'} onValueChange={(v: string) => setClientId(v === '__none__' ? '' : v)}>
                <SelectTrigger><SelectValue placeholder="选择所属客户" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">暂不指定（可稍后在客户项目或人物志详情中设置）</SelectItem>
                  {clients.map((c) => (
                    <SelectItem key={c.id} value={c.id}>{c.clientName}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setOpen(false)}>
              取消
            </Button>
            <Button
              size="sm"
              disabled={!name.trim() || createMutation.isPending}
              onClick={() => createMutation.mutate()}
            >
              {createMutation.isPending ? '创建中…' : '创建'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default PersonasPage;
