"""截图式探测：把日历展开、选完日期、点开时刻框三个状态各截一张图。"""
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from publish import sph  # noqa: E402

ACCOUNT_ID = "5dc1f378-7be6-46c7-b71b-d9fceeb7b7ca"
VIDEO = ROOT.parent / "local-workbench" / "data" / "uploads" / "videos" / "36f98e2b-606f-4f09-bb72-f4ec500cd507.mp4"
TITLE = "吕总大白话：工厂做AI出海，先做小闭环还是大平台"
TAGS = ["工厂AI", "AI出海"]
OUT = ROOT / "logs"


def shot(page, name):
    path = OUT / f"sph-{name}.png"
    try:
        page.screenshot(path=str(path), full_page=False)
        print(f"   截图: {path.name}")
    except Exception as e:
        print(f"   截图失败: {e}")


def main():
    profile = ROOT / "browser_profiles" / ACCOUNT_ID / "sph"
    pw, context, page = sph.launch_context(headless=False, profile_dir=str(profile))
    try:
        sph.ensure_login(page)
        sph.upload_video(page, str(VIDEO))
        sph.set_cover(page)
        sph.fill_description(page, TITLE, TAGS)
        frame = sph._form_frame(page)

        # 滚到底并选「定时」
        sph._scroll_page_to_bottom(page)
        time.sleep(1)
        frame.evaluate("""() => {
            const els = Array.from(document.querySelectorAll('label, span, div'))
                .filter(el => (el.innerText || '').trim() === '定时');
            const el = els[els.length - 1];
            if (el) { el.scrollIntoView({block: 'center'}); el.click(); }
        }""")
        time.sleep(2)
        shot(page, "01-after-timed")

        # 点发表时间框
        opened = frame.evaluate("""() => {
            const inputs = Array.from(document.querySelectorAll('input'));
            const box = inputs.filter(i => /\\d{4}-\\d{2}-\\d{2}/.test(i.value || ''))
                              .filter(i => i.getBoundingClientRect().width > 0)[0];
            if (!box) return false;
            box.scrollIntoView({block: 'center'});
            box.click();
            return true;
        }""")
        print(f"点开时刻输入框: {opened}")
        time.sleep(2)
        shot(page, "02-calendar-open")

        # 选 21 号
        res = sph._pick_calendar_day(frame, 21)
        print(f"选日期: {res}")
        time.sleep(2)
        shot(page, "03-date-picked")

        # 在日历里找可见的 HH:MM 并点击
        clicked = frame.evaluate("""() => {
            const vis = el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
            const leaves = Array.from(document.querySelectorAll('*')).filter(el =>
                el.children.length === 0 && /^\\d{1,2}:\\d{2}$/.test((el.innerText || '').trim()) && vis(el));
            if (!leaves.length) return false;
            const el = leaves[leaves.length - 1];
            el.scrollIntoView({block: 'center'});
            el.click();
            return true;
        }""")
        print(f"点可见 HH:MM: {clicked}")
        time.sleep(2)
        shot(page, "04-time-clicked")

        print("\n浏览器保持打开 8 分钟")
        for i in range(8 * 60):
            time.sleep(1)
            if i % 60 == 0:
                print(f"   剩余 {8 - i // 60} 分钟")
    except Exception as e:
        print(f"\n❌ 失败: {type(e).__name__}: {e}")
        shot(page, "99-error")
        time.sleep(480)
    finally:
        try:
            context.close()
        except Exception:
            pass
        try:
            pw.stop()
        except Exception:
            pass


if __name__ == "__main__":
    main()
