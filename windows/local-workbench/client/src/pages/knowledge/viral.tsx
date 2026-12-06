import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, FileVideo, Flame, Loader2, Plus, Sparkles, Trash2, Type } from 'lucide-react';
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
  createTextWork,
  listPhrases,
  createVideoWork,
  listWorks,
  removeWork,
  type ViralWork,
} from '@client/src/api/viral';
import { extractErrorMessage } from '@client/src/utils/error-message';
import { cn } from '@client/src/lib/utils';

const statusMeta: Record<string, { label: string; className: string }> = {
  pending: { label: '排队中', className: 'tag-peach' },
  transcribing: { label: '转写中', className: 'tag-peach' },
  analyzing: { label: '拆解中', className: 'tag-peach' },
  done: { label: '已拆解', className: 'tag-mint' },
  failed: { label: '失败', className: 'tag-blush' },
};

const platformLabel: Record<string, string> = {
  douyin: '抖音',
  shipinhao: '视频号',
  xiaohongshu: '小红书',
  other: '其他',
};

const ViralPage = () => {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'text' | 'video'>('text');

  const [title, setTitle] = useState('');
  const [platform, setPlatform] = useState('douyin');
  const [content, setContent] = useState('');
  const [plays, setPlays] = useState('');
  const [likes, setLikes] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const { data } = useQuery({ queryKey: ['viral-works'], queryFn: listWorks, refetchInterval: 5000 });
  const { data: phraseData } = useQuery({ queryKey: ['viral-phrases'], queryFn: listPhrases });
  const phrases = phraseData?.items ?? [];

  const copyPhrase = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success('句式已复制');
    } catch {
      toast.error('复制失败');
    }
  };
  const works = data?.items ?? [];

  const textMutation = useMutation({
    mutationFn: () =>
      createTextWork({
        title: title.trim(),
        platform,
        content: content.trim(),
        metrics: {
          ...(plays ? { plays: Number(plays) } : {}),
          ...(likes ? { likes: Number(likes) } : {}),
        },
      }),
    onSuccess: () => {
      toast.success('已提交，正在拆解');
      setOpen(false);
      reset();
      queryClient.invalidateQueries({ queryKey: ['viral-works'] });
    },
    onError: (error) => toast.error(extractErrorMessage(error, '提交失败')),
  });

  const videoMutation = useMutation({
    mutationFn: () => createVideoWork(file!, { title: title.trim() || undefined, platform }),
    onSuccess: () => {
      toast.success('视频已上传，正在转写');
      setOpen(false);
      reset();
      queryClient.invalidateQueries({ queryKey: ['viral-works'] });
    },
    onError: (error) => toast.error(extractErrorMessage(error, '上传失败')),
  });

  const removeMutation = useMutation({
    mutationFn: (id: string) => removeWork(id),
    onSuccess: () => {
      toast.success('已删除');
      queryClient.invalidateQueries({ queryKey: ['viral-works'] });
    },
    onError: (error) => toast.error(extractErrorMessage(error, '删除失败')),
  });

  const reset = () => {
    setTitle('');
    setContent('');
    setPlays('');
    setLikes('');
    setFile(null);
    if (fileRef.current) fileRef.current.value = '';
  };

  return (
    <div className="p-6 lg:p-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-[22px] font-semibold tracking-tight text-[#17171c]">
            <Flame className="h-5 w-5 text-[#e8663d]" />
            爆款拆解
          </h1>
          <p className="mt-1.5 text-[13px] text-[#6f6f7d]">
            上传视频或粘贴文案，拆出钩子、结构、痛点、证据和可复用句式。视频会自动转写。
          </p>
        </div>
        <Button size="sm" onClick={() => setOpen(true)}>
          <Plus className="mr-1 h-4 w-4" />
          新建拆解
        </Button>
      </div>

      {phrases.length > 0 ? (
        <Card className="mt-5 rounded-[18px]">
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <div className="text-[13px] font-semibold text-[#17171c]">句式库（{phrases.length}）</div>
              <div className="text-[11px] text-[#9a9aa6]">写作时会自动引用最近 8 条</div>
            </div>
            <div className="mt-3 grid gap-2 md:grid-cols-2">
              {phrases.slice(0, 8).map((item) => (
                <div key={item.text} className="group rounded-[12px] border border-[#f0f0f4] bg-[#fbfbfd] px-3 py-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-[12.5px] text-[#3f3f4a]">{item.text}</div>
                    <button type="button" onClick={() => copyPhrase(item.text)} className="flex-shrink-0 text-[#9a9aa6] opacity-0 transition group-hover:opacity-100 hover:text-[#e8663d]">
                      <Copy className="h-3 w-3" />
                    </button>
                  </div>
                  {item.usage ? <div className="mt-1 text-[11px] text-[#9a9aa6]">{item.usage}</div> : null}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      ) : null}

      <div className="mt-5 space-y-3">
        {works.length === 0 ? (
          <Card className="rounded-[18px]">
            <CardContent className="py-14 text-center text-[12.5px] text-[#8b8b98]">
              还没有拆解记录。点右上角「新建拆解」，上传一条视频或粘贴一段文案。
            </CardContent>
          </Card>
        ) : (
          works.map((work: ViralWork) => {
            const meta = statusMeta[work.status] ?? statusMeta.pending;
            const busy = work.status === 'pending' || work.status === 'transcribing' || work.status === 'analyzing';
            return (
              <Card key={work.id} className="rounded-[18px]">
                <CardContent className="flex flex-wrap items-start justify-between gap-3 p-5">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={cn('tag-pill', meta.className)}>{meta.label}</span>
                      <Link
                        to={`/knowledge/viral/${work.id}`}
                        className="text-[14px] font-semibold text-[#17171c] hover:text-[#e8663d]"
                      >
                        {work.title || '未命名作品'}
                      </Link>
                      <span className="text-[11px] text-[#9a9aa6]">
                        {work.sourceType === 'video' ? '视频' : '文案'} ·{' '}
                        {platformLabel[work.platform] ?? work.platform} · {work.charCount} 字
                      </span>
                    </div>
                    {work.hookType ? (
                      <div className="mt-2 text-[12.5px] text-[#5f5f6d]">
                        钩子类型：<span className="font-medium text-[#e8663d]">{work.hookType}</span>
                        {work.hookText ? <span className="ml-2 text-[#8b8b98]">{work.hookText.slice(0, 60)}…</span> : null}
                      </div>
                    ) : (
                      <div className="mt-2 text-[12px] text-[#8b8b98]">{work.progress}</div>
                    )}
                    {work.error ? (
                      <div className="mt-1 line-clamp-2 text-[11.5px] text-[#b4295a]">{work.error}</div>
                    ) : null}
                  </div>
                  <div className="flex flex-shrink-0 items-center gap-2">
                    {busy ? <Loader2 className="h-4 w-4 animate-spin text-[#e8663d]" /> : null}
                    <Button size="sm" variant="ghost" onClick={() => removeMutation.mutate(work.id)}>
                      <Trash2 className="h-3.5 w-3.5 text-[#b4295a]" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })
        )}
      </div>

      <Dialog open={open} onOpenChange={(next) => { setOpen(next); if (!next) reset(); }}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>新建拆解</DialogTitle>
          </DialogHeader>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setTab('text')}
              className={cn(
                'flex flex-1 items-center justify-center gap-2 rounded-[10px] border px-3 py-2 text-[13px] transition',
                tab === 'text' ? 'border-[#f4cfc2] bg-[#fff4ef] text-[#c74c22]' : 'border-[#f0f0f4] bg-white text-[#5f5f6d]',
              )}
            >
              <Type className="h-4 w-4" />
              粘贴文案
            </button>
            <button
              type="button"
              onClick={() => setTab('video')}
              className={cn(
                'flex flex-1 items-center justify-center gap-2 rounded-[10px] border px-3 py-2 text-[13px] transition',
                tab === 'video' ? 'border-[#f4cfc2] bg-[#fff4ef] text-[#c74c22]' : 'border-[#f0f0f4] bg-white text-[#5f5f6d]',
              )}
            >
              <FileVideo className="h-4 w-4" />
              上传视频
            </button>
          </div>

          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label className="text-[11.5px] text-[#8b8b98]">标题</Label>
                <Input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="例如：三万八的AI获客系统" />
              </div>
              <div className="space-y-1.5">
                <Label className="text-[11.5px] text-[#8b8b98]">平台</Label>
                <select
                  value={platform}
                  onChange={(event) => setPlatform(event.target.value)}
                  className="h-9 w-full rounded-[9px] border border-[#e9e9f0] bg-white px-2 text-[12.5px]"
                >
                  <option value="douyin">抖音</option>
                  <option value="shipinhao">视频号</option>
                  <option value="xiaohongshu">小红书</option>
                  <option value="other">其他</option>
                </select>
              </div>
            </div>

            {tab === 'text' ? (
              <>
                <div className="space-y-1.5">
                  <Label className="text-[11.5px] text-[#8b8b98]">文案 / 口播稿</Label>
                  <Textarea
                    value={content}
                    onChange={(event) => setContent(event.target.value)}
                    className="min-h-[220px] text-[12.5px]"
                    placeholder="把爆款的正文或口播稿整段粘进来"
                  />
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label className="text-[11.5px] text-[#8b8b98]">播放（可选）</Label>
                    <Input value={plays} onChange={(event) => setPlays(event.target.value)} placeholder="128000" />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-[11.5px] text-[#8b8b98]">点赞（可选）</Label>
                    <Input value={likes} onChange={(event) => setLikes(event.target.value)} placeholder="4300" />
                  </div>
                </div>
              </>
            ) : (
              <div className="space-y-2">
                <input
                  ref={fileRef}
                  type="file"
                  accept="video/*"
                  onChange={(event) => setFile(event.target.files?.[0] ?? null)}
                  className="block w-full cursor-pointer rounded-[10px] border border-dashed border-[#e2dcff] bg-[#fbfaff] px-4 py-8 text-[12.5px] text-[#6f6f7d] file:mr-3 file:rounded-[8px] file:border-0 file:bg-[#5b3df5] file:px-3 file:py-1.5 file:text-[12px] file:text-white"
                />
                <div className="text-[11.5px] text-[#9a9aa6]">
                  支持 mp4 / mov / m4v / webm 等，单文件 ≤300MB。上传后自动抽音频转写，再拆解。
                </div>
              </div>
            )}
          </div>

          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => { setOpen(false); reset(); }}>
              取消
            </Button>
            <Button
              size="sm"
              disabled={
                textMutation.isPending ||
                videoMutation.isPending ||
                (tab === 'text' ? !title.trim() || content.trim().length < 30 : !file)
              }
              onClick={() => (tab === 'text' ? textMutation.mutate() : videoMutation.mutate())}
            >
              {textMutation.isPending || videoMutation.isPending ? (
                <Loader2 className="mr-1 h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="mr-1 h-4 w-4" />
              )}
              {tab === 'text' ? '开始拆解' : '上传并拆解'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default ViralPage;
