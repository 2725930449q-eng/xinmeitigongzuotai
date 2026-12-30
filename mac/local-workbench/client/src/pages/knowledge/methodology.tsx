import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, Layers, Loader2, Pencil, Plus, Trash2 } from 'lucide-react';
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
import { Textarea } from '@client/src/components/ui/textarea';
import {
  EMPTY_METHOD,
  getEffectiveMethod,
  listMethods,
  removeMethod,
  saveMethod,
  type WritingMethod,
  type WritingMethodConfig,
} from '@client/src/api/writing-methods';
import { getList as listAccounts } from '@client/src/api/accounts';
import { getList as listClients } from '@client/src/api/clients';
import { extractErrorMessage } from '@client/src/utils/error-message';
import { cn } from '@client/src/lib/utils';

interface EditorState {
  id?: string;
  scope: 'system' | 'client' | 'account';
  clientId: string;
  accountId: string;
  name: string;
  pillarsText: string;
  anglesText: string;
  hooksText: string;
  structuresText: string;
  bannedText: string;
  notes: string;
}

const toEditor = (method?: WritingMethod): EditorState => {
  const config = method?.config ?? EMPTY_METHOD;
  return {
    id: method?.id,
    scope: method?.scope ?? 'account',
    clientId: method?.clientId ?? '',
    accountId: method?.accountId ?? '',
    name: method?.name ?? '',
    pillarsText: config.pillars.map((item) => `${item.name}|${item.ratio}|${item.note}`).join('\n'),
    anglesText: config.angles.join('\n'),
    hooksText: config.hooks.join('\n'),
    structuresText: config.structures.map((item) => `${item.name}|${item.steps}`).join('\n'),
    bannedText: config.banned.join('\n'),
    notes: config.notes,
  };
};

const parseConfig = (state: EditorState): WritingMethodConfig => ({
  pillars: state.pillarsText
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [name = '', ratio = '', note = ''] = line.split('|').map((part) => part.trim());
      return { name, ratio, note };
    })
    .filter((item) => item.name),
  angles: state.anglesText.split('\n').map((line) => line.trim()).filter(Boolean),
  hooks: state.hooksText.split('\n').map((line) => line.trim()).filter(Boolean),
  structures: state.structuresText
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [name = '', steps = ''] = line.split('|').map((part) => part.trim());
      return { name, steps };
    })
    .filter((item) => item.name),
  banned: state.bannedText.split('\n').map((line) => line.trim()).filter(Boolean),
  notes: state.notes.trim(),
});

const scopeLabel: Record<string, string> = {
  system: '系统默认',
  client: '客户级',
  account: '账号级',
};

const MethodologyPage = () => {
  const queryClient = useQueryClient();
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [previewAccountId, setPreviewAccountId] = useState('');

  const { data } = useQuery({ queryKey: ['writing-methods'], queryFn: listMethods });
  const { data: accountsData } = useQuery({
    queryKey: ['accounts', 'method'],
    queryFn: () => listAccounts({ page: 1, pageSize: 100 }),
  });
  const { data: clientsData } = useQuery({
    queryKey: ['clients', 'method'],
    queryFn: () => listClients({ page: 1, pageSize: 100 }),
  });

  const methods = data?.items ?? [];
  const accounts = accountsData?.items ?? [];
  const clients = clientsData?.items ?? [];

  const { data: effective, isFetching: effectiveLoading } = useQuery({
    queryKey: ['writing-methods-effective', previewAccountId],
    queryFn: () => getEffectiveMethod({ accountId: previewAccountId || undefined }),
    enabled: !!previewAccountId,
  });

  const saveMutation = useMutation({
    mutationFn: (state: EditorState) =>
      saveMethod({
        scope: state.scope,
        clientId: state.scope === 'client' ? state.clientId : undefined,
        accountId: state.scope === 'account' ? state.accountId : undefined,
        name: state.name,
        config: parseConfig(state),
      }),
    onSuccess: () => {
      toast.success('方法论已保存');
      setEditor(null);
      queryClient.invalidateQueries({ queryKey: ['writing-methods'] });
      queryClient.invalidateQueries({ queryKey: ['writing-methods-effective'] });
    },
    onError: (error) => toast.error(extractErrorMessage(error, '保存失败')),
  });

  const removeMutation = useMutation({
    mutationFn: (id: string) => removeMethod(id),
    onSuccess: () => {
      toast.success('已删除');
      queryClient.invalidateQueries({ queryKey: ['writing-methods'] });
    },
    onError: (error) => toast.error(extractErrorMessage(error, '删除失败')),
  });

  const ordered = useMemo(
    () => [...methods].sort((a, b) => ['system', 'client', 'account'].indexOf(a.scope) - ['system', 'client', 'account'].indexOf(b.scope)),
    [methods],
  );

  useEffect(() => {
    if (accounts.length > 0 && !previewAccountId) setPreviewAccountId(accounts[0].id);
  }, [accounts, previewAccountId]);

  const canSave = useMemo(() => {
    if (!editor) return false;
    if (editor.scope === 'client') return !!editor.clientId;
    if (editor.scope === 'account') return !!editor.accountId;
    return true;
  }, [editor]);

  return (
    <div className="p-6 lg:p-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight text-[#17171c]">内容方法论</h1>
          <p className="mt-1.5 text-[13px] text-[#6f6f7d]">
            定义内容支柱、角度、钩子和结构模板。解析顺序：账号级 → 客户级 → 系统默认。
          </p>
        </div>
        <Button size="sm" onClick={() => setEditor(toEditor())}>
          <Plus className="mr-1 h-4 w-4" />
          新建覆盖
        </Button>
      </div>

      <Card className="mt-5 rounded-[18px]">
        <CardContent className="p-5">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 text-[13px] font-semibold text-[#17171c]">
              <Layers className="h-4 w-4 text-[#5b3df5]" />
              查看某账号实际生效的方法论
            </div>
            <select
              value={previewAccountId}
              onChange={(event) => setPreviewAccountId(event.target.value)}
              className="h-8 rounded-[8px] border border-[#e9e9f0] bg-white px-2 text-[12.5px]"
            >
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.accountName}
                </option>
              ))}
            </select>
            {effectiveLoading ? <Loader2 className="h-4 w-4 animate-spin text-[#7c5cfc]" /> : null}
          </div>
          {effective ? (
            <div className="mt-3 rounded-[14px] border border-[#f0f0f4] bg-[#fbfbfd] p-4">
              <div className="text-[12.5px] text-[#8b8b98]">
                生效层级：<span className="font-medium text-[#5b3df5]">{scopeLabel[effective.scope] ?? effective.scope}</span>
                <span className="ml-2">{effective.name}</span>
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {effective.config.pillars.map((pillar) => (
                  <span key={pillar.name} className="tag-pill tag-lavender">
                    {pillar.name} {pillar.ratio}
                  </span>
                ))}
                {effective.config.angles.map((angle) => (
                  <span key={angle} className="tag-pill tag-blue">
                    {angle}
                  </span>
                ))}
              </div>
              {effective.config.notes ? (
                <div className="mt-2 text-[11.5px] text-[#8b8b98]">{effective.config.notes}</div>
              ) : null}
            </div>
          ) : null}
        </CardContent>
      </Card>

      <div className="mt-5 space-y-3">
        {ordered.map((method) => (
          <Card key={method.id} className="rounded-[18px]">
            <CardContent className="p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={cn(
                        'tag-pill',
                        method.scope === 'system' ? 'tag-neutral' : method.scope === 'client' ? 'tag-blue' : 'tag-lavender',
                      )}
                    >
                      {scopeLabel[method.scope]}
                    </span>
                    <span className="text-[14px] font-semibold text-[#17171c]">{method.name}</span>
                    {method.clientName ? (
                      <span className="text-[11.5px] text-[#8b8b98]">客户：{method.clientName}</span>
                    ) : null}
                    {method.accountName ? (
                      <span className="text-[11.5px] text-[#8b8b98]">账号：{method.accountName}</span>
                    ) : null}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {method.config.pillars.map((pillar) => (
                      <span key={pillar.name} className="tag-pill tag-mint">
                        {pillar.name} {pillar.ratio}
                      </span>
                    ))}
                    {method.config.angles.slice(0, 6).map((angle) => (
                      <span key={angle} className="tag-pill tag-neutral">
                        {angle}
                      </span>
                    ))}
                  </div>
                  {method.config.notes ? (
                    <div className="mt-2 line-clamp-2 text-[12px] text-[#5f5f6d]">{method.config.notes}</div>
                  ) : null}
                </div>
                <div className="flex flex-shrink-0 items-center gap-1.5">
                  <Button size="sm" variant="secondary" onClick={() => setEditor(toEditor(method))}>
                    <Pencil className="mr-1 h-3.5 w-3.5" />
                    编辑
                  </Button>
                  {method.scope !== 'system' ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => removeMutation.mutate(method.id)}
                      title="删除"
                    >
                      <Trash2 className="h-3.5 w-3.5 text-[#b4295a]" />
                    </Button>
                  ) : null}
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Dialog open={!!editor} onOpenChange={(open) => !open && setEditor(null)}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>{editor?.id ? '编辑方法论' : '新建方法论覆盖'}</DialogTitle>
          </DialogHeader>
          {editor ? (
            <div className="max-h-[60vh] space-y-4 overflow-y-auto pr-1">
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label className="text-[11.5px] text-[#8b8b98]">层级</Label>
                  <select
                    value={editor.scope}
                    disabled={!!editor.id}
                    onChange={(event) =>
                      setEditor({ ...editor, scope: event.target.value as EditorState['scope'] })
                    }
                    className="h-9 w-full rounded-[9px] border border-[#e9e9f0] bg-white px-2 text-[12.5px] disabled:bg-[#f7f7fa]"
                  >
                    <option value="system">系统默认</option>
                    <option value="client">客户级</option>
                    <option value="account">账号级</option>
                  </select>
                </div>
                {editor.scope === 'client' ? (
                  <div className="space-y-1.5">
                    <Label className="text-[11.5px] text-[#8b8b98]">客户</Label>
                    <select
                      value={editor.clientId}
                      disabled={!!editor.id}
                      onChange={(event) => setEditor({ ...editor, clientId: event.target.value })}
                      className="h-9 w-full rounded-[9px] border border-[#e9e9f0] bg-white px-2 text-[12.5px] disabled:bg-[#f7f7fa]"
                    >
                      <option value="">选择客户</option>
                      {clients.map((client) => (
                        <option key={client.id} value={client.id}>
                          {client.clientName}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : null}
                {editor.scope === 'account' ? (
                  <div className="space-y-1.5">
                    <Label className="text-[11.5px] text-[#8b8b98]">账号</Label>
                    <select
                      value={editor.accountId}
                      disabled={!!editor.id}
                      onChange={(event) => setEditor({ ...editor, accountId: event.target.value })}
                      className="h-9 w-full rounded-[9px] border border-[#e9e9f0] bg-white px-2 text-[12.5px] disabled:bg-[#f7f7fa]"
                    >
                      <option value="">选择账号</option>
                      {accounts.map((account) => (
                        <option key={account.id} value={account.id}>
                          {account.accountName}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : null}
                <div className="space-y-1.5">
                  <Label className="text-[11.5px] text-[#8b8b98]">名称</Label>
                  <Input
                    value={editor.name}
                    onChange={(event) => setEditor({ ...editor, name: event.target.value })}
                    placeholder="例如：示例讲师跨境录 · 账号方法论"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label className="text-[11.5px] text-[#8b8b98]">内容支柱（每行：名称|占比|说明）</Label>
                  <Textarea
                    value={editor.pillarsText}
                    onChange={(event) => setEditor({ ...editor, pillarsText: event.target.value })}
                    className="min-h-[110px] font-mono text-[12px]"
                    placeholder={'专业干货|40%|可执行的步骤\n亲历故事|20%|真实案例'}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-[11.5px] text-[#8b8b98]">结构模板（每行：名称|步骤）</Label>
                  <Textarea
                    value={editor.structuresText}
                    onChange={(event) => setEditor({ ...editor, structuresText: event.target.value })}
                    className="min-h-[110px] font-mono text-[12px]"
                    placeholder={'算账型|结论 → 三笔账 → 动作\n故事型|场景 → 冲突 → 转折 → 结论'}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-[11.5px] text-[#8b8b98]">可选角度（每行一个）</Label>
                  <Textarea
                    value={editor.anglesText}
                    onChange={(event) => setEditor({ ...editor, anglesText: event.target.value })}
                    className="min-h-[90px] font-mono text-[12px]"
                    placeholder={'反常识\n算账\n避坑'}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-[11.5px] text-[#8b8b98]">钩子方向（每行一个）</Label>
                  <Textarea
                    value={editor.hooksText}
                    onChange={(event) => setEditor({ ...editor, hooksText: event.target.value })}
                    className="min-h-[90px] font-mono text-[12px]"
                    placeholder={'数字\n冲突\n提问'}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-[11.5px] text-[#8b8b98]">额外禁用词（每行一个）</Label>
                  <Textarea
                    value={editor.bannedText}
                    onChange={(event) => setEditor({ ...editor, bannedText: event.target.value })}
                    className="min-h-[90px] font-mono text-[12px]"
                    placeholder={'赋能\n闭环'}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-[11.5px] text-[#8b8b98]">补充要求</Label>
                  <Textarea
                    value={editor.notes}
                    onChange={(event) => setEditor({ ...editor, notes: event.target.value })}
                    className="min-h-[90px] text-[12px]"
                    placeholder="例如：每段不超过三句，必须有具体金额或天数"
                  />
                </div>
              </div>
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setEditor(null)}>
              取消
            </Button>
            <Button
              size="sm"
              disabled={!canSave || saveMutation.isPending}
              onClick={() => editor && saveMutation.mutate(editor)}
            >
              {saveMutation.isPending ? '保存中…' : '保存'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default MethodologyPage;
