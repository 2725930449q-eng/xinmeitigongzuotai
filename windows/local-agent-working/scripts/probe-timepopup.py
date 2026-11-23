"""最后定位：时间弹层出现后，打印所有候选容器的位置和内容，并截图。"""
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

DUMP = """() => {
    const vis = el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    const out = [];
    document.querySelectorAll('div, ul, section').forEach(el => {
        if (!vis(el)) return;
        const r = el.getBoundingClientRect();
        if (r.width < 40 || r.width > 500) return;
        if (r.height < 40 || r.height > 700) return;
        const nums = Array.from(el.querySelectorAll('*')).filter(x =>
            x.children.length === 0 && /^\\d{1,2}$/.test((x.innerText || '').trim())).length;
        if (nums < 5) return;
        out.push({
            cls: (el.className || '').toString().slice(0, 50),
            x: Math.round(r.left), y: Math.round(r.top),
            w: Math.round(r.width), h: Math.round(r.height),
            nums,
            sh: el.scrollHeight, ch: el.clientHeight,
            text: (el.innerText || '').replace(/\\s+/g, ' ').slice(0, 60),
        });
    });
    return out.slice(-25);
}"""


def main():
    profile = ROOT / "browser_profiles" / ACCOUNT_ID / "sph"
    pw, context, page = sph.launch_context(headless=False, profile_dir=str(profile))
    try:
        sph.ensure_login(page)
        sph.upload_video(page, str(VIDEO))
        sph.set_cover(page)
        sph.fill_description(page, TITLE, TAGS)
        frame = sph._form_frame(page)

        sph._scroll_page_to_bottom(page)
        time.sleep(1)
        frame.evaluate("""() => {
            const els = Array.from(document.querySelectorAll('label, span, div'))
                .filter(el => (el.innerText || '').trim() === '定时');
            const el = els[els.length - 1];
            if (el) { el.scrollIntoView({block: 'center'}); el.click(); }
        }""")
        time.sleep(2)

        # 打开日历 + 选 21
        sph._click_at(page, sph._schedule_input_point(frame))
        time.sleep(2)
        sph._click_at(page, sph._calendar_point(frame, 21))
        time.sleep(2)

        # 点时钟图标打开时间列
        ok = sph._open_time_list(page, frame)
        print(f"时间列已打开: {ok}")
        time.sleep(1)

        print("\n=== 候选容器 ===")
        for item in frame.evaluate(DUMP) or []:
            print(f"  {item}")

        try:
            path = OUT / "sph-timepopup.png"
            page.screenshot(path=str(path))
            print(f"\n截图: {path.name}")
        except Exception as e:
            print(f"截图失败: {e}")

        print("\n浏览器保持打开 5 分钟")
        for i in range(5 * 60):
            time.sleep(1)
            if i % 60 == 0:
                print(f"   剩余 {5 - i // 60} 分钟")
    except Exception as e:
        print(f"\n❌ 失败: {type(e).__name__}: {e}")
        try:
            page.screenshot(path=str(OUT / "sph-timepopup-error.png"))
        except Exception:
            pass
        time.sleep(300)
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
