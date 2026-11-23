"""截图验证：用 Playwright 打开本地工作台页面并保存 PNG。"""
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from playwright.sync_api import sync_playwright  # noqa: E402

OUT = ROOT / "logs"


def main():
    urls = [
        ("review-accounts", "http://127.0.0.1:8080/review/accounts"),
        ("dashboard", "http://127.0.0.1:8080/dashboard"),
    ]
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, args=["--test-type", "--deny-permission-prompts"])
        context = browser.new_context(viewport={"width": 1600, "height": 900})
        page = context.new_page()
        for name, url in urls:
            try:
                page.goto(url, wait_until="networkidle", timeout=30000)
            except Exception:
                pass
            time.sleep(2.5)
            path = OUT / f"ui-{name}.png"
            page.screenshot(path=str(path), full_page=False)
            print(f"saved {path.name}")
        context.close()
        browser.close()


if __name__ == "__main__":
    main()
