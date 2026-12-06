import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Check, Copy, Flame, Loader2, RefreshCw, Save } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@client/src/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@client/src/components/ui/card';
import { Input } from '@client/src/components/ui/input';
import { Textarea } from '@client/src/components/ui/textarea';
import { getWork, reanalyze, updateWork } from '@client/src/api/viral';
import { extractErrorMessage } from '@client/src/utils/error-message';
import { cn } from '@client/src/lib/utils';

const ViralDetailPage = () => {
  const { id = '' } = useParams();
  const queryClient = useQueryClient();
  const [title, setTitle] = useState('');
  const [transcript, setTranscript] = useState('');
  const [dirty, setDirty] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);

  const { data: work, isLoading } = useQuery({
    queryKey: ['viral-work', id],
    queryFn: () => getWork(id),
    enabled: !!id,
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      return status === 'pending' || status === 'transcribing' || status === 'analyzing' ? 4000 : false;
    },
  });

  useEffect(() => {
    if (!work) return;
    if (!dirty) {
      setTitle(work.title);
      setTranscript(work.transcript);
    }
  }, [work, dirty]);

  const saveMutation = useMutation({
    mutationFn: () => updateWork(id, { title: title.trim(), transcript: transcript.trim() }),
    onSuccess: () => {
      toast.success('已保存');
      setDirty(false);
      queryClient.invalidateQueries({ queryKey: ['viral-work', id] });
    },
    onError: (error) => toast.error(extractErrorMessage(error, '保存失败')),
  });

  const analyzeMutation = useMutation({
    mutationFn: () => reanalyze(id),
    onSuccess: () => {
      toast.success('已重新提交拆解');
      queryClient.invalidateQueries({ queryKey: ['viral-work', id] });
    },
    onError: (error) => toast.error(extractErrorMessage(error, '拆解失败')),
  });

  const copy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      toast.error('复制失败');
    }
  };

  if (isLoading || !work) {
    return <div className="flex items-center gap-2 p-8 text-[13px] text-[#8b8b98]"><Loader2 className="h-4 w-4 animate-spin" /> 读取中…</div>;
  }

  const breakdown = work.breakdown;
  const busy = work.status === 'pending' || work.status === 'transcribing' || work.status === 'analyzing';

  return (
    <div className="p-6 lg:p-8">
      <Link to="/knowledge/viral" className="inline-flex items-center gap-1.5 text-[12.5px] text-[#8b8b98] hover:text-[#17171c]">
        <ArrowLeft className="h-3.5 w-3.5" />
        返回爆款拆解
      </Link>

      <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-[22px] font-semibold tracking-tight text-[#17171c]">
            <Flame className="h-5 w-5 text-[#e8663d]" />
            {work.title || '未命名作品'}
          </h1>
          <div className="mt-1 text-[12px] text-[#8b8b98]">
            {work.sourceType === 'video' ? '视频转写' : '文案'} · {work.transcript.length} 字 · 状态{' '}
            <span className="text-[#e8663d]">{work.progress || work.status}</span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            disabled={!transcript.trim() || analyzeMutation.isPending || busy}
            onClick={() => analyzeMutation.mutate()}
          >
            <RefreshCw className={cn('mr-1 h-4 w-4', (analyzeMutation.isPending || busy) && 'animate-spin')} />
            重新拆解
          </Button>
          <Button size="sm" disabled={!dirty || saveMutation.isPending} onClick={() => saveMutation.mutate()}>
            <Save className="mr-1 h-4 w-4" />
            保存文案
          </Button>
        </div>
      </div>

      <div className="mt-5 grid gap-4 lg:grid-cols-[380px_1fr]">
        <Card className="rounded-[18px]">
          <CardHeader className="pb-2">
            <CardTitle className="text-[14px] text-[#17171c]">文案（可修正）</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            <Input
              value={title}
              onChange={(event) => { setTitle(event.target.value); setDirty(true); }}
              placeholder="作品标题"
            />
            <Textarea
              value={transcript}
              onChange={(event) => { setTranscript(event.target.value); setDirty(true); }}
              className="min-h-[420px] font-mono text-[12px]"
              placeholder="转写结果会出现在这里，可以手动修正错字"
            />
            <div className="text-[11px] text-[#9a9aa6]">改完点右上角「保存文案」，再点「重新拆解」。</div>
          </CardContent>
        </Card>

        <div className="space-y-4">
          {busy ? (
            <Card className="rounded-[18px]">
              <CardContent className="flex items-center gap-2 py-10 text-[13px] text-[#8b8b98]">
                <Loader2 className="h-4 w-4 animate-spin" />
                {work.progress || '处理中'}…
              </CardContent>
            </Card>
          ) : null}

          {work.error ? (
            <Card className="rounded-[18px] border-[#f7d3dd]">
              <CardContent className="py-4 text-[12.5px] text-[#b4295a]">{work.error}</CardContent>
            </Card>
          ) : null}

          {breakdown ? (
            <>
              <Card className="rounded-[18px]">
                <CardHeader className="pb-2">
                  <CardTitle className="text-[14px] text-[#17171c]">钩子</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="tag-pill tag-peach">{breakdown.hookType || '未分类'}</span>
                    <button type="button" onClick={() => copy(breakdown.hookText, 'hook')} className="text-[11px] text-[#9a9aa6] hover:text-[#e8663d]">
                      {copied === 'hook' ? <Check className="inline h-3 w-3" /> : <Copy className="inline h-3 w-3" />} 复制
                    </button>
                  </div>
                  <p className="text-[13px] leading-relaxed text-[#3f3f4a]">{breakdown.hookText}</p>
                  <p className="rounded-[10px] bg-[#fff7f3] px-3 py-2 text-[12px] leading-relaxed text-[#a4552f]">
                    为什么抓人：{breakdown.hookWhy}
                  </p>
                </CardContent>
              </Card>

              <Card className="rounded-[18px]">
                <CardHeader className="pb-2">
                  <CardTitle className="text-[14px] text-[#17171c]">结构</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  {breakdown.structure.map((item, index) => (
                    <div key={`${item.role}-${index}`} className="rounded-[12px] border border-[#f0f0f4] bg-[#fbfbfd] px-3 py-2">
                      <div className="flex items-center justify-between text-[11.5px]">
                        <span className="font-medium text-[#17171c]">{item.role}</span>
                        <span className="text-[#9a9aa6]">{item.ratio}</span>
                      </div>
                      <div className="mt-1 text-[12px] leading-relaxed text-[#5f5f6d]">{item.content}</div>
                    </div>
                  ))}
                </CardContent>
              </Card>

              <div className="grid gap-4 sm:grid-cols-2">
                {[
                  { title: '戳中的痛点', items: breakdown.painPoints, tag: 'tag-blush' },
                  { title: '用的证据', items: breakdown.evidence, tag: 'tag-blue' },
                  { title: '引发的情绪', items: breakdown.emotions, tag: 'tag-lavender' },
                ].map((section) => (
                  <Card key={section.title} className="rounded-[18px]">
                    <CardHeader className="pb-2">
                      <CardTitle className="text-[14px] text-[#17171c]">{section.title}</CardTitle>
                    </CardHeader>
                    <CardContent className="flex flex-wrap gap-1.5">
                      {section.items.map((item) => (
                        <span key={item} className={cn('tag-pill', section.tag)}>
                          {item}
                        </span>
                      ))}
                    </CardContent>
                  </Card>
                ))}
              </div>

              <Card className="rounded-[18px]">
                <CardHeader className="pb-2">
                  <CardTitle className="text-[14px] text-[#17171c]">可复用句式</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  {breakdown.phrases.map((phrase) => (
                    <div key={phrase.text} className="rounded-[12px] border border-[#f0f0f4] bg-[#fbfbfd] px-3 py-2">
                      <div className="flex items-start justify-between gap-3">
                        <div className="text-[12.5px] font-medium text-[#17171c]">{phrase.text}</div>
                        <button type="button" onClick={() => copy(phrase.text, phrase.text)} className="flex-shrink-0 text-[11px] text-[#9a9aa6] hover:text-[#e8663d]">
                          {copied === phrase.text ? '已复制' : '复制'}
                        </button>
                      </div>
                      <div className="mt-1 text-[11.5px] text-[#8b8b98]">用法：{phrase.usage}</div>
                    </div>
                  ))}
                </CardContent>
              </Card>

              <Card className="rounded-[18px] border-[#ffe3d8] bg-[#fffaf7]">
                <CardContent className="p-5">
                  <div className="text-[12px] font-medium text-[#a4552f]">为什么爆</div>
                  <p className="mt-1.5 text-[13px] leading-relaxed text-[#3f3f4a]">{breakdown.whyViral}</p>
                </CardContent>
              </Card>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
};

export default ViralDetailPage;
