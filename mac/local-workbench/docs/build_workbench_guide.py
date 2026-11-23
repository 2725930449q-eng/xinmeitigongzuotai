from pathlib import Path
from html import escape
import base64

OUT = Path(__file__).parent
modules = [
('总览', '01', '数据仪表盘', '像驾驶舱：一眼看清最近做了多少、还有什么待处理。', '/dashboard', [
('关键数字','查看本周内容生成量、待确认发布数、账号数、爆款内容数。'),('趋势与分布','查看内容生成趋势、选题状态分布。'),('最近选题','快速进入最近正在做的内容。'),('待办提醒','留意待处理内容和待复盘记录。')]),
('基础数据', '02', '客户信息', '先搞清楚：给谁做、卖什么、要达到什么目标。', '/clients', [
('客户列表','查找、筛选、新建和编辑客户。'),('客户档案','记录行业、产品、卖点、资源、对接人、现状等信息。'),('客户资料文件','上传和整理已有资料，供后续理解客户。'),('AI 知识库总结','把档案和资料整理成结构化摘要；需要接通 AI。'),('飞书同步入口','按需把总结同步到飞书；需要另配飞书凭证。')]),
('基础数据', '03', '账号档案', '再搞清楚：在哪个平台做、给谁看、用什么风格做。', '/accounts', [
('账号列表','管理不同账号及其关联客户。'),('账号档案','记录平台、定位、粉丝、人设、目标人群、更新频率和合规要求。'),('资料文件','保存账号相关资料。'),('账号知识库','汇总账号信息、历史爆款、竞品等背景；AI 总结需要密钥。')]),
('运营全流程', '04', '方案制作', '定方向：这段时间为什么做、做给谁看、怎样达成目标。', '/plans', [
('方案列表','管理多份方案并选择要继续处理的一份。'),('AI 生成入口','选择账号、客户并提供需求，生成运营方案。'),('方案详情','查看摘要、运营策略、阶段安排和执行复盘说明。'),('对话编辑','用补充要求调整方案内容。'),('转入内容规划','把选定方案带到下一步，继续安排具体内容。')]),
('运营全流程', '05', '内容规划', '排计划：把大方向拆成一周、一个月真正要做的内容。', '/planning', [
('规划列表与版本','管理规划记录，在详情中编辑和查看不同版本。'),('规划摘要','概括本轮做什么、重点是什么。'),('发布节奏总盘','安排更新频次、内容总量和双平台节奏。'),('阶段规划与日历','安排各阶段目标、内容数量和时间。'),('选题配额表','分配各栏目、形式和平台需要多少条选题。'),('待补充与执行说明','提示信息缺口和执行注意点。')]),
('运营全流程', '06', '选题', '想题目：决定每条内容具体讲什么。', '/topics', [
('选题列表与筛选','按规划、账号、状态等查找选题。'),('批量 AI 生成','选择内容规划及数量，生成一批候选选题。'),('手动新建和编辑','人工录入或修改标题、形式、核心看点、建议时间。'),('选题详情与流转','核对内容方向，再进入脚本制作。')]),
('运营全流程', '07', '脚本', '写清怎么拍：把一个题目变成可执行的内容稿。', '/scripts；/scripts/records', [
('脚本工作台〔子页面〕','围绕选题生成、查看、修改脚本。'),('脚本类型','区分口播出镜、图文图集、素材混剪、直播切片等形式。'),('脚本内容编辑','修改标题、正文、时长、镜头数和状态。'),('脚本记录〔子页面〕','集中查找和管理已保存的脚本记录。')]),
('运营全流程', '08', '素材', '备原料：整理这条内容要用的画面、图片、音频和文件链接。', '/materials', [
('素材列表与筛选','按账号、类型、状态等查找素材。'),('素材登记','记录素材名称、类型、链接和描述。'),('关联选题与脚本','说明这份素材是给哪条内容用的。'),('素材状态','跟踪素材准备到哪一步。')]),
('运营全流程', '09', '剪辑', '管进度：把制作工作安排好，知道谁做、什么时候交。', '/editing', [
('剪辑任务列表','集中查看制作任务。'),('关联内容','把任务与相关内容或素材联系起来。'),('负责人和截止时间','明确谁负责、何时交付。'),('状态与备注','记录待处理、进行中、完成情况和修改要求。')]),
('运营全流程', '10', '发布', '一边安排发布时间，一边把真实发布任务交给本机代理。', '/publish；/publish/task-queue', [
('发布管理〔子页面〕','建立发布计划，关联账号、脚本和目标平台。'),('日历 / 列表视图','按日期或记录查看排期、状态。'),('人工确认与标记','确认内容可发布，维护计划状态；不等于已经自动发布。'),('本地执行队列〔子页面〕','独立登记视频路径、标题、平台等可执行任务。'),('账号登录态','查看代理上报的登录状态；需要实际联调。'),('任务结果','查看待执行、执行中、成功、失败、待扫码等状态及原因。')]),
('运营全流程', '11', '复盘迭代', '看结果：找出哪些内容有效，下一轮怎么改。', '/review', [
('复盘列表与生成','管理复盘记录，按已有发布数据生成分析。'),('数据详情','查看播放、点赞、评论、分享、完播等指标。'),('核心洞察','总结哪些内容表现好、可能有哪些原因。'),('迭代建议与总结','记录下一轮可参考的改进方向。')]),
('设置', '12', '飞书连接配置', '可选的数据连接：需要时再把工作台与飞书接起来。', '/settings/feishu', [
('连接状态','查看是否已配置及连接情况。'),('连接参数','填写 App ID、App Secret、Base Token。'),('保存配置','保存这套连接参数。'),('测试连接','检查填写的凭证是否能连接飞书。')]),
]

css='''body{margin:0;background:#eef3f9;color:#1e293b;font:16px/1.7 "Microsoft YaHei",system-ui,sans-serif}main{max-width:1200px;margin:auto;padding:36px 24px}h1{font-size:32px;margin:0}h2{margin-top:42px;border-left:5px solid #2563eb;padding-left:14px}h3{margin:0;color:#163d6b;font-size:21px}.lead{font-size:18px;color:#475569}.note{background:#fff7e6;border:1px solid #f4cf7a;padding:18px;border-radius:12px}.panel{background:white;border:1px solid #dce5ef;border-radius:16px;padding:22px;margin:20px 0;box-shadow:0 5px 20px #1232}.scroll{overflow:auto}.scroll svg{min-width:900px;width:100%;height:auto}.cards{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px}.card{background:#fff;border:1px solid #dce5ef;border-radius:14px;padding:22px;break-inside:avoid}.tag{color:#64748b;font-size:13px}.purpose{font-size:16px;color:#475569}.branch{margin:12px 0 0 9px;border-left:2px solid #bfdbfe;padding-left:18px}.leaf{position:relative;margin:14px 0}.leaf:before{content:"";position:absolute;left:-18px;top:14px;width:12px;border-top:2px solid #bfdbfe}.leaf strong{display:block}.leaf span{color:#526176;font-size:14px}.status{border-collapse:collapse;width:100%;background:white}.status th,.status td{padding:12px;border:1px solid #dce5ef;text-align:left}small{color:#64748b}a{color:#2563eb}code{background:#e7edf5;padding:2px 5px;border-radius:4px}li{margin:6px 0}@media(max-width:760px){.cards{grid-template-columns:1fr}main{padding:20px 14px}}@media print{body{background:white}main{max-width:none}.card{box-shadow:none}.scroll svg{min-width:0}h2{break-after:avoid}}'''
font='font-family="Microsoft YaHei, sans-serif"'
def txt(x,y,t,size=17,color='#183b63',weight='normal'):
    return f'<text x="{x}" y="{y}" text-anchor="middle" font-size="{size}" font-weight="{weight}" fill="{color}" {font}>{escape(t)}</text>'
def box(x,y,w,h,title,subtitle='',color='#eaf2ff'):
    return f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="12" fill="{color}" stroke="#bbcee5"/>'+txt(x+w/2,y+32,title,18,weight='bold')+(txt(x+w/2,y+59,subtitle,14,'#526176') if subtitle else '')
def line(x1,y1,x2,y2):
    return f'<path d="M{x1},{y1} L{x2},{y2}" stroke="#6b8bab" stroke-width="2" fill="none"/>'
def svg(body,w,h,label):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" role="img" aria-label="{label}"><rect width="{w}" height="{h}" fill="#fff"/>{body}</svg>'
b=box(425,20,350,80,'良策 AI 工作台','单人本地运营工作台','#dbeafe')
b+=line(600,100,600,125)+line(155,125,1045,125)
groups=[('总览','看全局',[('数据仪表盘','趋势、状态、待办')]),('基础数据','备资料',[('客户信息','给谁做、产品与目标'),('账号档案','在哪做、人群与风格')]),('运营全流程','做内容',[('方案 → 规划 → 选题','先定方向，再排计划'),('脚本 → 素材 → 剪辑','写稿、备料、管制作'),('发布 → 复盘','发出去，再看效果')]),('设置','接外部',[('飞书连接配置','可选：连接飞书数据')])]
for i,(name,subtitle,items) in enumerate(groups):
    x=20+i*300
    b+=line(x+135,125,x+135,150)+box(x,150,270,80,name,subtitle)
    for j,(title,desc) in enumerate(items):
        y=260+j*100
        b+=line(x+135,y-30,x+135,y)+box(x,y,270,78,title,desc,'#f7faff')
b+=txt(600,600,'当前菜单：4 大类 · 12 个主要模块；“脚本”和“发布”各含两个子页面。',17)
b+=txt(600,632,'AI、本地数据库、文件存储、本地发布代理属于支撑能力，不额外算菜单模块。',15,'#64748b')
overview=svg(b,1200,660,'工作台功能总架构图')

steps=[('资料准备','客户 + 账号 + 资料文件','产出：清楚的运营背景'),('方案制作','定目标、人群、策略','产出：运营方案'),('内容规划','定阶段、频次、栏目配额','产出：内容计划'),('选题','决定每条讲什么','产出：选题清单'),('脚本','写清台词和内容结构','产出：可拍摄脚本'),('素材','收集并登记画面、音频等','产出：素材清单'),('剪辑任务','安排制作、跟踪交付','成片需用外部软件制作'),('发布管理 + 人工确认','排期并核对内容','发布计划 ≠ 已经发布'),('本地执行队列 → 代理','填写任务，本机浏览器执行','需扫码登录和实际联调'),('复盘迭代','分析真实数据，总结改法','下一轮人工参考改进')]
b=''
for i,(title,desc,result) in enumerate(steps):
    y=25+i*118
    b+=box(215,y,500,95,f'{i+1:02d}  {title}',desc,'#eaf2ff' if i%2==0 else '#f4f8ff')
    b+=txt(915,y+45,result,16,'#526176')
    b+=line(715,y+47,755,y+47)
    if i<9:
        b+=line(465,y+95,465,y+117)+f'<path d="M459,{y+109} L465,{y+117} L471,{y+109}" fill="none" stroke="#6b8bab" stroke-width="2"/>'
b+='<path d="M215,1135 L90,1135 L90,190 L215,190" fill="none" stroke="#d09234" stroke-width="3" stroke-dasharray="8 6"/>'
b+=txt(600,1242,'虚线：复盘建议带回下一轮方案；尚不代表系统已自动回灌。',17,'#a66b16')
flow=svg(b,1200,1270,'从客户资料到发布复盘的业务流程')

warnings=[('AI 功能','后端已写 DeepSeek 适配；API Key 尚未配置，没有可视化 AI 设置页，也未完成真实生成验证。'),('剪辑能力','这是任务管理，不是在线剪辑器；拍摄和成片剪辑仍需人工或外部工具。'),('发布执行','发布管理和执行队列是不同记录；不要假定确认排期会自动进入代理，端到端联动仍需核验。'),('效果数据','“标记发布”现有代码含随机模拟指标；不能当成真实平台播放数据，更不能直接据此做经营判断。'),('复盘闭环','页面有洞察和迭代建议，但未核实自动回写下一轮方案，图中按“人工参考”说明。'),('飞书连接','是可选外部能力；当前本地 PostgreSQL 已初始化，不必把飞书当成本地启动前置条件。')]
head='''<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>良策 AI 工作台｜功能架构与流程图</title>'''
html=f'<!doctype html><html lang="zh-CN"><head>{head}<style>{css}</style></head><body><main>'
html+='<h1>良策 AI 工作台：一张图看懂怎么用</h1><p class="lead">先建资料 → 定方向 → 排内容 → 做成片 → 发出去 → 看结果。</p><p><small>依据当前本地工作副本梳理 · 2026-11-10。子板块按用途归纳，不都对应独立菜单或按钮。</small></p>'
html+='<div class="note"><b>先分清三个层次：</b>4 个菜单大类 → 12 个主要功能模块 → 各模块内的列表、详情、编辑、生成等子板块。<br>其中“脚本”分为脚本工作台 / 脚本记录；“发布”分为发布管理 / 本地执行队列。</div>'
html+='<h2>一、工作台下面分成什么？</h2><div class="panel scroll">'+overview+'</div>'
html+='<h2>二、实际做一轮内容，按什么顺序？</h2><div class="panel scroll">'+flow+'</div>'
html+='<h2>三、每个模块里面有什么，各自做什么？</h2><div class="cards">'
for group,num,name,purpose,route,subs in modules:
    html+=f'<section class="card"><div class="tag">{group} · 模块 {num}</div><h3>{escape(name)}</h3><p class="purpose">{escape(purpose)}</p><div class="branch">'
    for sub,desc in subs:
        html+=f'<div class="leaf"><strong>{escape(sub)}</strong><span>{escape(desc)}</span></div>'
    html+=f'</div><small>页面地址：{escape(route)}</small></section>'
html+='</div><h2>四、背后怎么配合？不讲技术也能懂</h2><div class="panel"><p><b>页面＝操作台</b>：你填资料、点生成、看进度。<br><b>本地后端＝调度员</b>：收请求、读写资料，调用 AI 和任务接口。<br><b>PostgreSQL＋本地文件＝档案柜</b>：保存业务记录和上传文件。<br><b>DeepSeek＝文字助理</b>：生成方案、规划、选题、脚本、总结；目前还没填密钥。<br><b>本地发布代理＝执行员</b>：领取任务，用电脑浏览器操作抖音 / 视频号；需要登录与联调。<br><b>飞书＝可选外部资料通道</b>：配置后才能连接，不是本地运行的必选项。</p></div>'
html+='<h2>五、哪些不能误以为已经全自动？</h2><table class="status"><tr><th>环节</th><th>当前真实边界</th></tr>'
for a,b in warnings: html+=f'<tr><td>{a}</td><td>{b}</td></tr>'
html+='</table><h2>六、新手先做哪几步？</h2><ol><li>先建立一个客户档案，再建立并关联一个账号。</li><li>补充产品、受众、目标和资料，避免 AI 在背景不清时乱猜。</li><li>配置并验证 AI 后，再生成方案 → 内容规划 → 选题 → 脚本；每一步都人工确认。</li><li>准备素材，在外部工具拍摄、剪辑成片，工作台里跟踪任务。</li><li>核对发布计划，单独检查本地执行任务及登录态，先测试后真实发布。</li><li>用真实效果数据做复盘，把建议带回下一轮方案。</li></ol><p><small>说明：图示用于理解功能与目标操作顺序，不是“所有环节已验收、已自动打通”的证明。原始豆包源码和 ZIP 不在本次文档生成范围内，未作修改。</small></p></main></body></html>'
(OUT/'工作台功能架构与流程图.html').write_text(html,encoding='utf-8')
(OUT/'工作台功能总览.svg').write_text(overview,encoding='utf-8')
(OUT/'内容运营全流程.svg').write_text(flow,encoding='utf-8')
md='# 良策 AI 工作台：功能架构与流程\n\n当前为 4 大类、12 个主要模块。子板块按用途归纳。\n\n'
md+='## 总体架构\n\n```text\n良策 AI 工作台\n├─ 总览：数据仪表盘\n├─ 基础数据：客户信息、账号档案\n├─ 运营全流程：方案 → 规划 → 选题 → 脚本 → 素材 → 剪辑 → 发布 → 复盘\n└─ 设置：飞书连接配置\n```\n\n'
for group,num,name,purpose,route,subs in modules:
    md+=f'## {num} {name}（{group}）\n\n{purpose}\n\n'
    for sub,desc in subs: md+=f'- **{sub}**：{desc}\n'
    md+='\n'
md+='## 当前边界\n\n'+''.join(f'- **{a}**：{b}\n' for a,b in warnings)
(OUT/'工作台功能梳理.md').write_text(md,encoding='utf-8')
print('Generated HTML, two SVG charts and Markdown guide.')
