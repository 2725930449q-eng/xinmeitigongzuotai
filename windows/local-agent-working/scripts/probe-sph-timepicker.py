"""专项探测：视频号日历里点开时刻框后，页面到底渲染了什么。"""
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

PROBE = """() => {
    const vis = el => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
    };
    const out = [];
    document.querySelectorAll('*').forEach(el => {
        if (el.children.length > 0) return;
        const t = (el.innerText || '').trim();
        if (!t || t.length > 12) return;
        if (!vis(el)) return;
        const r = el.getBoundingClientRect();
        out.push({t, x: Math.round(r.left), y: Math.round(r.top),
                  cls: (el.className || '').toString().slice(0, 40)});
    });
    return out.slice(0, 120);
}"""


def probe(frame, label):
    print(f"\n===== {label} =====")
    try:
        items = frame.evaluate(PROBE)
    except Exception as e:
        print(f"  读取失败: {e}")
        return
    numeric = [i for i in items if i["t"].isdigit()]
    other = [i for i in items if not i["t"].isdigit()]
    print(f"  可见数字元素 {len(numeric)} 个：")
    for i in numeric[:40]:
        print(f"    {i['t']:>3}  x={i['x']:>4} y={i['y']:>4}  {i['cls']}")
    print(f"  其他可见文本 {len(other)} 个（前 25）：")
    for i in other[:25]:
        print(f"    {i['t']!r}  x={i['x']:>4} y={i['y']:>4}  {i['cls']}")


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

        frame.evaluate("""() => {
            const inputs = Array.from(document.querySelectorAll('input'));
            const box = inputs.find(i => /\\d{4}-\\d{2}-\\d{2}/.test(i.value || ''));
            if (box) { box.scrollIntoView({block: 'center'}); box.click(); }
        }""")
        time.sleep(2)
        probe(frame, "日历展开后")

        # 选 21 号
        res = sph._pick_calendar_day(frame, 21)
        print(f"\n选日期 21: {res}")
        time.sleep(1.5)
        probe(frame, "选完日期后")

        # 点日历里的 HH:MM 时刻框
        clicked = frame.evaluate("""() => {
            const vis = el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
            const leaf = Array.from(document.querySelectorAll('*')).filter(el =>
                el.children.length === 0 && /^\\d{2}:\\d{2}$/.test((el.innerText || '').trim()) && vis(el));
            if (!leaf.length) return false;
            const el = leaf[leaf.length - 1];
            el.scrollIntoView({block: 'center'});
            el.click();
            return true;
        }""")
        print(f"\n点时刻框: {clicked}")
        time.sleep(2)
        probe(frame, "点开时刻框后")

        print("\n浏览器保持打开 8 分钟")
        for i in range(8 * 60):
            time.sleep(1)
            if i % 60 == 0:
                print(f"   剩余 {8 - i // 60} 分钟")
    except Exception as e:
        print(f"\n❌ 失败: {type(e).__name__}: {e}")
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
