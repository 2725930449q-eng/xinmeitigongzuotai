type Ref = {id:string; fileName:string; mimeType?:string};
type Turn = {attachments?:Ref[]; attachmentModel?:string[]; selectedIds?:string[]; localOnly?:boolean; clarify?:boolean; question?:string; excludedIds?:string[]};
type Selection = {ids:string[]; prompt?:string; question?:string; excludedIds?:string[]};
const numberOf = (s:string) => Number(s) || (s==='两'?2:'零一二三四五六七八九十'.indexOf(s));
const image = (a:Ref)=>!!a.mimeType?.startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(a.fileName);
// 网络动作先独立解析，避免把“无需联网”中的否定词绑定到后面的图片。
const offlineAction = /(?:(?:请勿|切勿|严禁|禁止|关闭|禁用|不要|不需要|不必|不允许|不得|不准|不可(?:以)?|不能|无需|不用|别|不)(?:再|去|进行|使用|开启|调用|做)?\s*(?:联网|上网|访问互联网|网上搜索|网络搜索|公开检索|公开搜索|搜索|检索)(?:搜索|检索|查询|查找)?|(?:联网|上网|公开检索)(?:功能)?(?:关闭|禁用|禁止))/g;
export function forbidsWeb(text:string) {
  return text.replace(offlineAction,'')!==text;
}
const prohibition = /(?:不(?:能|可(?:以)?|允许|准|得|想|要|必|需要|需|再|许|予|适合|方便|应(?:该)?)|禁止|严禁|请勿|切勿|勿|别|无需|不(?=使用|发送|发|参考|读取|引用|分析|上传|看|用|传|给|外发|选|参与|包含|包括|作为)|排除|忽略|跳过|剔除|去掉|除开|除了|除去|禁用)/;
const limited = /(?:仅限|仅可|仅能|只能|只许|限于|唯一|(?:只|仅)(?:允许|需|要|可|准|能)?(?:分析|发|看|用|使用|传|读|选|处理|参考|依据|结合|根据|保留|提取|比较|对比|第|这|那)|(?:只|仅).{0,12}第[一二两三四五六七八九十\d]+(?:张|份|个|批))/;
const object = /图|张|份|附件|文件|文档|表格|录音|逐字稿|材料|资料|上传|批|上一|之前|前面|刚才|历史|它/;
const detail = /(?:左|右)(?:上|下|侧|边)|(?:上|下)(?:方|边|角)|正中间|角落|第[一二三四五六七八九十百\d]+[行列页段章]|倒数第|表头|横轴|纵轴|末尾|结尾处|最后一页|最后一段|中间部分|开头部分|(?:[红黄蓝绿黑白橙紫]色?|方|标注|矩形|圆)[框圈]|框[里内中]|表格[里中内上]|表[里中]的/;
const continuation = /^(?:那|那么|请|再|能否|帮我|请你|继续)*(?:它的|它呢|里面|上面的|写的是什么|还有哪些细节|数据是多少|能看清|能读出|再分析一下|全文|完整提炼|完整总结|总结全文|还有什么|具体说说|提炼要点|再仔细看看|最后说了|中间提到|哪[天个张份一].*(?:高|低|大|小|多|少|好)|分别|两者|差了多少|相差多少|对比一下|比较一下)/;
const compare = /比较|对比|分别|差异|区别|两者|各自|哪[个张份一]|差了多少|相差多少/;

// 编号基于原始上传顺序，不因排除或焦点改变而重新编号。只保存引用，不保存材料副本。
export function selectMaterials(turns:Turn[], raw:string, model:string[], incoming:Ref[]=[]):Selection {
  const batches = turns.filter(t=>(!t.localOnly || t.clarify) && t.attachments?.length);
  const prior = turns.at(-1);
  const focus = prior?.localOnly ? [] : prior?.selectedIds ?? prior?.attachments?.map(a=>a.id) ?? [];
  const seen=new Set<string>();
  const historical=batches.flatMap((b,i)=>b.attachments!.map(a=>({...a,batch:i+1,model:b.attachmentModel}))).filter(a=>!seen.has(a.id)&&seen.add(a.id));
  const fresh=incoming.filter(a=>!seen.has(a.id)).map(a=>({...a,batch:batches.length+1,model}));
  const all=[...historical,...fresh];
  const blocked=new Set(turns.flatMap(t=>t.excludedIds??[]));
  const original=raw.normalize('NFKC').trim();
  const offline=forbidsWeb(original) || !!(prior?.clarify && prior.question && forbidsWeb(prior.question));
  const clean=original.replace(offlineAction,'').trim();
  // 本轮上传的序号指向该批；明确批次、历史、相对位置或文件名时才扩大解析域。
  const current=incoming.map(r=>all.find(a=>a.id===r.id)).filter((a):a is typeof all[number]=>!!a);
  const currentBatch=all.at(-1)?.batch ?? 0;
  const result=(ids:string[],question?:string,prompt?:string):Selection=>({ids,question,prompt,...(blocked.size?{excludedIds:[...blocked]}:{})});
  const ask=(why:string,q?:string)=>result([],q,`${why}请注明文件名、图片序号或批次（如“第一批第二张”）。本次未发送附件。`);
  if(!all.length) return result([]);
  type Item=typeof all[number];
  const named=(text:string,list:Item[])=>list.filter(a=>a.fileName && text.toLowerCase().includes(a.fileName.normalize('NFKC').toLowerCase()));
  // 显式选择器按子句解析，同一句可引用多个批次；相对位置以唯一焦点为锚点。
  function resolve(text:string, list:Item[]):Item[]|null {
    const found:Item[]=[];
    let pool=list;
    const batchRx=/(?:第([一二两三四五六七八九十\d]+)(?:批|次上传)|上一批|这批|最后一批|最新一批)/g;
    const clauses=text.split(/(?=第[一二两三四五六七八九十\d]+(?:批|次上传)|上一批|这批|最后一批|最新一批)/);
    for(const clause of clauses){
      const batch=[...clause.matchAll(batchRx)][0];
      if(batch){
        const index=batch[1]?numberOf(batch[1]):batch[0]==='上一批'?currentBatch-1:currentBatch;
        pool=list.filter(a=>a.batch===index);
        if(!pool.length) return null;
      }
      const files=named(clause,pool);
      if(new Set(files.map(a=>a.fileName.toLowerCase())).size!==files.length) return null;
      found.push(...files);
      const ord=[...clause.matchAll(/第([一二两三四五六七八九十\d]+)(张|份|幅|个附件|个文件|个|幅图)|([上下])一(张|份)/g)];
      for(const [,n,u,d,rel] of ord){
        const unit=u||rel;
        const group=pool.filter(a=>unit==='个附件'||unit==='个'||(unit==='张'||unit.startsWith('幅')?image(a):!image(a)));
        const pos=focus.length===1?group.findIndex(a=>a.id===focus[0]):-1;
        const match=d?(pos<0?undefined:group[pos+(d==='上'?-1:1)]):group[numberOf(n)-1];
        if(!match) return null;
        found.push(match);
      }
      if(batch&&!ord.length&&!files.length){
        const hits=pool.filter(a=>/图片|张图/.test(clause)?image(a):/文档|文件/.test(clause)?!image(a):true);
        if(!hits.length || (hits.length>1&&!/全部|所有|整批/.test(clause))) return null;
        found.push(...hits);
      }
    }
    return [...new Set(found)];
  }
  function domain(part:string) {
    if(/第[一二两三四五六七八九十\d]+(?:批|次上传)|上一批|这批|最后一批|最新一批/.test(part))return all;
    if(/之前|历史|前面|此前|以往|旧的|过去|上次|上一[张份]/.test(part))return historical;
    if(named(part,all).length&&!named(part,current).length)return historical;
    return current.length?current:all;
  }
  function typed(part:string,list:Item[]) {
    if(/图片|照片|截图|张图|这张|那张|幅图/.test(part))return list.filter(image);
    if(/文档|逐字稿|录音|这份|那份/.test(part))return list.filter(a=>!image(a));
    return list;
  }
  function targets(part:string):Item[]|null {
    const list=domain(part);
    if(/(?:第[一二两三四五六七八九十\d]+[张份个幅].*?(?:或|还是|到|至|~|-).*?第?[一二两三四五六七八九十\d]+[张份个幅]|其[中一]|某[张份个]|任意一|随便一|其中一)/.test(part))return null;
    const hits=resolve(part,list);
    if(!hits||hits.length)return hits;
    if(/第.{0,5}(?:张|份|幅|个文件|个附件|批)|上张|前一张|后一个|那个|这个|\.[a-z]{2,5}\b/i.test(part))return null;
    const choices=typed(part,list);
    if(/这张|那张|这份|那份|它|刚才的|这两张|这两份/.test(part)){
      const active=choices.filter(a=>focus.includes(a.id));
      const possible=current.length||!active.length?choices:active;
      return possible.length===(/这两/.test(part)?2:1)?possible:null;
    }
    return [];
  }
  // 按子句解析允许集和禁止集。否定可在对象前或后，禁止集在所有选择路径上最后生效。
  const clauses=clean.replace(/(可以用|允许使用|可以发|不能用|不能发|不许发|不得发)(?=第)/g,'$1,')
    .split(/[,;。!？?\n]|(?:但是|而是|改为|改用|以外|之外)|(?=(?:只|仅)(?:用|看|参考|分析|使用|发送|允许|处理|选取|选择))/)
    .map(x=>x.trim()).filter(Boolean);
  const keep:string[]=[];
  const requested:Item[]=[];
  const only:Item[]=[];
  const exceptAllowed:Item[][]=[];
  let restricted=false;
  const unclear=()=>ask('资料使用范围不明确，请分别说明允许和禁止的资料。',current.length?(offline?'不要联网。':'')+'请按确认的范围分析资料。':undefined);
  for(const part of clauses){
    const hasObject=object.test(part)||named(part,all).length>0||/第.{1,3}[个幅]|照片|其[他余]|剩下/.test(part);
    if(!hasObject){keep.push(part);continue;}
    if(/(?:只|仅|限).*(?:某|随便|任选|挑一|其中一)|(?:第[一二两三四五六七八九十\d]+[张份个幅].*(?:还是|或者|或是|至|到|~|-).*第?[一二两三四五六七八九十\d]+[张份个幅])/.test(part))return unclear();
    if(/(?:第[一二两三四五六七八九十\d]+[张份个幅].*(?:或|还是).*第|其中一[张份]|任意一[张份])/.test(part))return unclear();
    const deny=prohibition.test(part);
    const narrow=limited.test(part);
    // “其余不得发”以本轮明确允许的对象为补集基准，和子句顺序无关。
    if(deny&&/其[他它余]|剩余|剩下/.test(part)&&!part.includes('第')&&!named(part,all).length){
      restricted=true;exceptAllowed.push(typed(part,domain(part)));continue;
    }
    const hits=deny||narrow||current.length ? targets(part) : resolve(part,domain(part));
    if(!hits)return deny||current.length ? unclear() : ask('所指资料不明确。',original);
    if(deny){
      restricted=true;
      // 同一子句中正反谓词同时约束多个对象时，不能把它们视作同一个范围。
      if(hits.length>1&&/可以|允许使用|只分析|仅分析/.test(part))return unclear();
      const denied=hits.length?hits:typed(part,domain(part));
      if(!denied.length && !/历史|之前|以往/.test(part))return unclear();
      for(const item of denied)blocked.add(item.id);
      continue;
    }
    keep.push(part);
    if(narrow&&!hits.length&&!/其[他它余]|剩余|剩下|全部|所有/.test(part)){
      const byType=typed(part,domain(part));
      if(!byType.length||byType.length===domain(part).length||!/(?:图片|照片|截图|文档|录音|逐字稿)/.test(part))return unclear();
      only.push(...byType);
    }
    if(hits.length)(narrow?only:requested).push(...hits);
  }
  const explicitScope=only.length?only:requested;
  if(exceptAllowed.length&&!explicitScope.length)return unclear();
  for(const group of exceptAllowed){
    for(const item of group)if(!explicitScope.includes(item))blocked.add(item.id);
  }
  const body=restricted?keep.join('，'):clean;
  const q=(offline?'不要联网。':'')+body;
  const pending=!restricted&&!incoming.length&&prior?.clarify&&prior.question;
  const question=pending?`${pending}\n指向：${q}`:q;
  const allow=(items:Item[])=>{
    const permitted=[...new Set(items)].filter(item=>!blocked.has(item.id));
    if(!permitted.length)return ask('所指资料已被排除或未找到，请改选其他资料。',current.length?'请按确认的范围分析资料。':undefined);
    if(permitted.length>12)return ask('超出单次 12 份限制。',question);
    if(permitted.some(a=>JSON.stringify(a.model)!==JSON.stringify(model)))return result([],undefined,'模型已变更或旧附件缺少模型记录，未向新模型发送历史附件。如需分析请重新附上资料。');
    return result(permitted.map(a=>a.id),question||'请分析所附资料。');
  };
  if(restricted&&!body)return result([],undefined,'已排除指定资料，本次未发送附件。');
  if(explicitScope.length)return allow(explicitScope);
  if(restricted && /^(?:请|帮我|麻烦)?(?:写|生成|创作|起草|拟)[一条篇个]/.test(body) && !object.test(body))return result([],q);
  if(/其[他它余]|剩余|剩下/.test(body)&&restricted){
    const rest=typed(body,domain(body)).filter(a=>!blocked.has(a.id));
    return rest.length===1 || /全部|所有|都|其余/.test(body)?allow(rest):unclear();
  }
  // 仅无选择限制的正常上传可以默认本批。不能因新上传、对比或续答扩大显式允许范围。
  if(current.length){
    const pool=typed(body,current);
    if(/(?:其中|任意|随便|某|选一|挑一|一个就好|一张就好)|(?:只|仅).{0,10}(?:一张|一份|一个)|(?:前|后|最后|倒数)[一二两三四五六七八九十\d]+[张份个]/.test(body))return unclear();
    if(/这两张|两张图|这两份/.test(body)&&pool.length!==2)return unclear();
    if(restricted&&!/新上传|本次|刚上传|新图|这张|这份|其余|全部|所有|其他|剩余|剩下/.test(body))return result([],q);
    return allow(pool);
  }
  const pic=/这两张|这张|那张|之前的图|图[中里上]|截图[中里]|两张图|所有图片|全部图片|刚才的图|(?:结合|根据|参考|使用|看|分析|对比|比较)(?:这|该|上述|之前的|历史)?(?:图片|图像|截图|照片)|红色?框/.test(q);
  const doc=/这两份|这份|那份|文档[里中]|文件[里中]|逐字稿|这段录音|上次的文件|第[一二三四五六七八九十\d]+页/.test(q);
  const other=/其[他它]|剩下|剩余|另外一/.test(q);
  const direct=/附件|刚才上传|之前上传|上传的|刚发的|这两份|那两份/.test(q)||other&&restricted;
  if(!direct&&!doc&&!/结合|根据|这张|图[中里]|截图|上传/.test(q)&&/工作台|我的客户|客户进度|发布记录|哪些账号|写一条文案|写一篇|画一张|生成图片/.test(q))return result([],q);
  if(!pic&&!doc&&!direct){
    if(restricted) return result([],q);
    if(/工作台|客户进度|天气|今天.*(?:任务|待办)|写一篇|写个|画一张|生成图片|脚本|发布记录|哪些账号|新闻|热点|换个话题|(?:联网|搜索|查一下).*(?:政策|行情|新规)/.test(q)) return result([]);
    if(!detail.test(q)&&!(continuation.test(q)&&focus.length)) return result([]);
    if(!focus.length) return ask('当前没有明确指向的资料。',q);
  }
  const pool=all.filter(a=>!blocked.has(a.id)&&(pic&&!doc?image(a):doc&&!pic?!image(a):true));
  const focused=pool.filter(a=>focus.includes(a.id));
  if(/全部附件|所有附件|所有图片|全部图片/.test(q))return allow(pool);
  if(/这两张|这两份|这两幅|两者/.test(q))return focused.length===2?allow(focused):pool.length===2&&/这两/.test(q)?allow(pool):ask('请确认要对比的两份资料。',q);
  const options=other||/之前|上次|那张|那份/.test(q)?pool:focused.length?focused:pool;
  if(options.length===1||(!other&&focused.length===2&&compare.test(q)&&options===focused))return allow(options);
  return ask('有多种可能或未找到相应资料。',q);
}

export function attachmentTopic(q:string) {
  if (forbidsWeb(q)) return null;
  if (!/联网|上网|互联网|网上|全网|公开(?:资料|信息|报道|关键词)|网络资料|搜索|检索|搜一下|查官网/.test(q)) return null;
  if (/预算|报价|合同|对接|联系人|电话|手机|密码|密钥|身份证|客户名|发给|上传到|外发|\d{5}|@|https?:/i.test(q)) return '';
  const topic=q.match(/(跨境物流|跨境电商|短视频|新媒体|抖音|小红书|视频号|快手|电商|物流)(?:的)?(行业|平台)?(?:的)?(最新|近期|最近)?(政策|新规|规则|热点|新闻|公开报道|行业趋势|趋势|行业动态|动态|行情)/);
  return topic ? topic.slice(1).join('') : '';
}

export function textBudget(model:string) {
  // 仅作保守输入预算；不把中转商未声明的窗口当成保证，预留工具和输出空间。
  return /gemini|gpt-4\.1|gpt-5|claude/i.test(model)?48000:/gpt-4o|qwen|deepseek/i.test(model)?24000:16000;
}
export function splitMaterial(text:string,size:number) {
  const chunks:string[]=[];
  for(let pos=0;pos<text.length;){
    let end=Math.min(text.length,pos+size);
    if(end<text.length){
      const newline=text.lastIndexOf('\n',end-1);
      if(newline>pos+size*0.8) end=newline+1;
      if(/[\uD800-\uDBFF]/.test(text[end-1])) end--;
    }
    chunks.push(text.slice(pos,end));pos=end;
  }
  return chunks;
}
