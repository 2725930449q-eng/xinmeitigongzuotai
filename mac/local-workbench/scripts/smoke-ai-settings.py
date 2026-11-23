from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parent.parent
with sync_playwright() as p:
    browser = p.chromium.launch(channel='chrome', headless=True)
    page = browser.new_page(viewport={"width": 1440, "height": 1050})
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto('http://127.0.0.1:8080/settings/ai', wait_until='networkidle', timeout=60000)
    page.get_by_role('heading', name='AI 接口配置').wait_for()
    page.get_by_text('未配置', exact=True).wait_for()
    assert page.locator('#ai-key').get_attribute('type') == 'password'
    assert page.locator('#ai-key').input_value() == ''
    page.get_by_role('button', name='测试连接', exact=True).click()
    page.get_by_role('status').filter(has_text='请填写 API Key').wait_for()
    assert not errors, errors
    page.screenshot(path=str(root / 'data' / 'ai-settings-smoke.png'), full_page=True)
    print('PASS: AI settings UI loaded, masked empty key, missing-key validation, no page errors.')
    browser.close()
