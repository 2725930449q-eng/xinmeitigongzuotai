"""诊断抖音定时发布：点「定时发布」后打印页面上所有输入框和日期控件的真实结构。"""
import json
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from publish import douyin  # noqa: E402

ACCOUNT_ID = "5dc1f378-7be6-46c7-b71b-d9fceeb7b7ca"
VIDEO = ROOT.parent / "local-workbench" / "data" / "uploads" / "videos" / "f0e565f0-59b8-4c41-bd3f-437f5a247af9.mp4"
TITLE = "2026跨境物流三个关键词：合规、近岸、多渠道"
TAGS = ["跨境物流", "合规经营", "近岸外包", "多渠道布局", "2026趋势"]


def dump(page, tag):
    info = page.evaluate("""() => {
        const inputs = Array.from(document.querySelectorAll('input')).map(i => ({
            type: i.type, placeholder: i.placeholder, value: i.value,
            cls: (i.className || '').toString().slice(0, 60),
            readonly: i.readOnly, visible: i.offsetParent !== null,
        }));
        const pickers = Array.from(document.querySelectorAll(
            "[class*='picker'], [class*='Picker'], [class*='date'], [class*='Date'], [class*='time'], [class*='Time']"
        )).slice(0, 25).map(el => ({
            tag: el.tagName,
            cls: (el.className || '').toString().slice(0, 70),
            text: (el.innerText || '').trim().slice(0, 40),
        }));
        const btns = Array.from(document.querySelectorAll('button'))
            .map(b => (b.innerText || '').trim()).filter(Boolean).slice(0, 40);
        return {inputs, pickers, btns};
    }""")
    print(f"\n===== {tag} =====")
    print("-- 输入框 --")
    for i in info["inputs"]:
        if i["visible"] or i["placeholder"]:
            print(f"  type={i['type']!r} placeholder={i['placeholder']!r} value={i['value']!r} "
                  f"readonly={i['readonly']} visible={i['visible']} cls={i['cls']!r}")
    print("-- 日期/时间相关元素 --")
    for p in info["pickers"]:
        print(f"  <{p['tag']}> cls={p['cls']!r} text={p['text']!r}")
    print("-- 按钮 --")
    print("  " + " | ".join(info["btns"]))


def main():
    profile = ROOT / "browser_profiles" / ACCOUNT_ID / "douyin"
    pw, context, page = douyin.launch_context(headless=False, profile_dir=str(profile))
    try:
        douyin.ensure_login(page)
        douyin.upload_video(page, str(VIDEO))
        douyin.fill_title(page, TITLE, "", TAGS)
        douyin.set_cover_default(page)
        douyin.set_download_disabled(page)

        dump(page, "点定时之前")

        # 点「定时发布」
        clicked = page.evaluate("""() => {
            const labels = Array.from(document.querySelectorAll('label, span, div'))
                .filter(el => (el.innerText || '').trim() === '定时发布');
            for (const el of labels) {
                const box = el.getBoundingClientRect();
                if (box.width > 0 && box.height > 0) {
                    el.scrollIntoView({block: 'center'});
                    el.click();
                    return true;
                }
            }
            return false;
        }""")
        print(f"\n点击「定时发布」: {clicked}")
        time.sleep(3)

        dump(page, "点定时之后")

        print("\n浏览器保持打开 15 分钟，供人工查看")
        for i in range(15 * 60):
            time.sleep(1)
            if i % 60 == 0:
                print(f"   保持中... 剩余 {15 - i // 60} 分钟")
    except Exception as e:
        print(f"\n❌ 失败: {type(e).__name__}: {e}")
        sleep_left = 900
        while sleep_left > 0:
            time.sleep(60)
            sleep_left -= 60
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
