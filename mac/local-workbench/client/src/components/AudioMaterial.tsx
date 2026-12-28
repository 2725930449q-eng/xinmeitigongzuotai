import { useState } from 'react';
import { assistantAudioOptions, transcribeAssistantAudio } from '@client/src/api/ai-assistant';

/** 只把完整文本交给已有资料接口，原始录音保存在本机音频任务目录。 */
export function AudioMaterial({ save, disabled }: { save: (file: File) => Promise<unknown>; disabled: boolean }) {
  const [route,setRoute]=useState('');
  const [file,setFile]=useState<File>();
  const [busy,setBusy]=useState(false);
  const [note,setNote]=useState('');
  const [unknown,setUnknown]=useState(false);
  const run=async(file: File,route: string,unknown: boolean)=>{
    if(!file||!route||disabled) return;
    if(!window.confirm(`将录音交给 ${route} 转写，可能产生费用。${unknown?'请核对上次账单，确认允许重试计费未知片段，可能重复付费。':''}完整逐字稿将存入当前资料。`)) return;
    setBusy(true); setNote('正在分段转写；已成功片段不会重复提交。');
    try {
      const result=await transcribeAssistantAudio(file,route,unknown);
      await save(new File([result.text],`${file.name}.逐字稿.txt`,{type:'text/plain'}));
      setNote(`已保存 ${result.text.length} 字逐字稿 · ${result.provider} · 原录音留存本机`);
      setRoute(''); setFile(undefined); setUnknown(false);
    } catch(e) {
      const err=e as {response?:{data?:{message?:string}};message?:string};
      const msg=String(err.response?.data?.message||err.message||'转写或资料保存失败');
      setNote(msg); setUnknown(msg.includes('计费'));
    } finally {setBusy(false);}
  };
  return <div className="space-y-2 rounded-md border p-3 text-xs">
    <label>录音资料 · 最多 500MB　<input type="file" accept="audio/*,.m4a,.flac,.opus" disabled={disabled||busy} onChange={async e=>{
      const selected=e.target.files?.[0]; e.target.value=''; setFile(selected); setRoute(''); setUnknown(false); setNote('');
      if(!selected) return;
      if(selected.size>500*1024*1024){setNote('超过 500MB，未发送');return;}
      setBusy(true);
      try {const list=await assistantAudioOptions();if(!list.length)setNote('请先在 AI 设置验证语音或配置独立转写');else {setRoute(list[0]); await run(selected,list[0],false);}}
      catch {setNote('无法读取转写通道，未发送');} finally {setBusy(false);}
    }}/></label>
    {file && <div className="flex flex-wrap items-center gap-2"><span>{file.name}</span><span>{route}</span><button type="button" className="text-primary disabled:opacity-50" disabled={!route||disabled||busy} onClick={()=>void run(file,route,unknown)}>{unknown?'核账后重试':'转写 / 续传并保存'}</button></div>}
    <div role="status">{note}</div>
  </div>;
}
