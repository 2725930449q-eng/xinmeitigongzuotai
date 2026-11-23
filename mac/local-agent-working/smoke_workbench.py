"""Read-only local UI smoke test. No publishing or account sign-in."""
import json
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome', headless=True)
    page = browser.new_page()
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto('http://127.0.0.1:8080/dashboard', wait_until='networkidle', timeout=60000)
    print(json.dumps({'title': page.title(), 'url': page.url, 'text': page.locator('body').inner_text()[:1800], 'pageErrors': errors}, ensure_ascii=True))
    browser.close()
