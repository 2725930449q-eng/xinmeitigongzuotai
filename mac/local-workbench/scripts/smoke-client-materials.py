"""Browser-only fixture test: intercept every API request; never write real customers."""
import json
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parent.parent
customer = {'id':'00000000-0000-4000-8000-000000000123','clientName':'资料流程测试客户','accounts':[], 'remark':'测试资料','createdAt':'2026-11-10T00:00:00Z','updatedAt':'2026-11-10T00:00:00Z'}
summary = {'overview':'资料概述','business':'企业服务','targets':'待核实','keyInfo':'测试','todoList':[], 'categories':[{'title':'业务资料','content':'企业服务测试内容'}], 'sources':['测试原始资料.txt']}
docs = []
counts = {'organize':0, 'save':0, 'archive':0}
def handle(route):
    request = route.request
    url = request.url.split('?')[0]
    payload = json.loads(request.post_data or '{}') if request.method in ('POST','PATCH') else {}
    value = {}
    if url.endswith('/organize'):
        counts['organize'] += 1
        customer['kbSummary'] = summary.copy()
        value = {'summary':customer['kbSummary']}
    elif url.endswith('/knowledge/document'):
        counts['archive'] += 1
        value = {'id':'fixture-doc','clientId':customer['id'],'fileName':'客户资料沉淀.md','fileType':'knowledge','fileSize':100,'parsedText':'# 资料沉淀\n\n测试归档','parseStatus':'success','createdAt':'2026-11-10T00:00:00Z','updatedAt':'2026-11-10T00:00:00Z'}
        docs.append(value)
    elif url.endswith('/knowledge'):
        counts['save'] += 1
        customer['kbSummary'] = payload['summary']
        value = customer
    elif url.endswith('/documents'):
        value = {'items':docs,'total':len(docs)}
    elif '/api/clients/' in url:
        value = customer
    elif url.endswith('/api/clients'):
        value = customer if request.method == 'POST' else {'items':[], 'total':0,'page':1,'pageSize':10}
    elif url.endswith('/industries'):
        value = []
    route.fulfill(status=200, content_type='application/json', body=json.dumps(value,ensure_ascii=False))

with sync_playwright() as p:
    browser = p.chromium.launch(channel='chrome', headless=True)
    page = browser.new_page(viewport={'width':1440,'height':1050}, accept_downloads=True)
    errors = []
    page.on('pageerror',lambda error:errors.append(str(error)))
    page.route('**/api/**',handle)
    page.goto('http://127.0.0.1:8080/clients/'+customer['id'],wait_until='networkidle',timeout=60000)
    page.get_by_role('heading',name='资料流程测试客户',exact=True).wait_for()
    page.locator('#client-notes').fill('测试补充资料，不是真实客户')
    page.get_by_role('button',name='一键整理清洗',exact=True).click()
    page.get_by_role('textbox',name='分类 1 内容',exact=True).wait_for()
    page.get_by_role('textbox',name='分类 1 内容',exact=True).fill('人工核实后的分类内容')
    page.get_by_role('button',name='保存分类',exact=True).click()
    page.get_by_text('分类已保存到客户档案',exact=False).wait_for()
    page.reload(wait_until='networkidle')
    assert page.get_by_role('textbox',name='分类 1 内容',exact=True).input_value() == '人工核实后的分类内容'
    page.get_by_role('button',name='存为沉淀文档',exact=True).click()
    with page.expect_download() as info:
        page.get_by_role('button',name='下载 Markdown',exact=True).click()
    assert info.value.suggested_filename.endswith('.md')
    assert counts == {'organize':1,'save':1,'archive':1},counts
    assert not errors,errors
    page.screenshot(path=str(root/'data'/'client-materials-smoke.png'),full_page=True)
    browser.close()
    print('PASS: real browser fixture UI; organize, category edit/save/reload, archive/download. API intercepted; no real customer writes or AI calls.')
