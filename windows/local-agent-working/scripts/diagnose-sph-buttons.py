"""一次性诊断脚本：验证视频号发表页滚动后能否识别「定时」「发表」按钮。

只做上传 + 填写 + 滚动 + 读取 DOM，不点发表，不会真正发布。
"""
import json
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from publish import sph  # noqa: E402

ACCOUNT_ID = "5dc1f378-7be6-46c7-b71b-d9fceeb7b7ca"  # 多发货跨境物流
VIDEO = ROOT.parent / "local-workbench" / "data" / "uploads" / "videos" / "f0e565f0-59b8-4c41-bd3f-437f5a247af9.mp4"
TITLE = "2026跨境物流三个关键词：合规、近岸、多渠道"
TAGS = ["跨境物流", "合规经营", "近岸外包", "多渠道布局", "2026趋势"]


def main():
    if not VIDEO.exists():
        print(f"视频不存在: {VIDEO}")
        return
    profile = ROOT / "browser_profiles" / ACCOUNT_ID / "sph"
    print(f"使用 profile: {profile}")
    print(f"视频: {VIDEO.name} ({VIDEO.stat().st_size} bytes)")

    pw, context, page = sph.launch_context(headless=False, profile_dir=str(profile))
    try:
        sph.ensure_login(page)
        sph.upload_video(page, str(VIDEO))
        sph.fill_description(page, TITLE, TAGS)
        print("填写完成，准备滚动到底部")
        sph._scroll_page_to_bottom(page)
        time.sleep(1.5)

        # 验证：滚动后「发表」按钮是否真的进入可视区域
        form = next((f for f in page.frames if "/micro/" in (f.url or "")), None)
        if form is not None:
            pos = form.evaluate("""() => {
                const btn = Array.from(document.querySelectorAll('button'))
                    .find(b => (b.innerText || '').trim() === '发表');
                if (!btn) return null;
                const r = btn.getBoundingClientRect();
                return {top: Math.round(r.top), bottom: Math.round(r.bottom),
                        innerH: window.innerHeight, inView: r.top >= 0 && r.bottom <= window.innerHeight};
            }""")
            print(f"发表按钮位置: {pos}")

        page.evaluate("window.scrollTo(0, document.body.scrollHeight)")
        time.sleep(2)

        diag = page.evaluate("""() => {
            const vis = (el) => {
                const r = el.getBoundingClientRect();
                return el.offsetParent !== null && r.width > 0 && r.height > 0;
            };
            const buttons = [];
            document.querySelectorAll('button').forEach(b => {
                const t = (b.innerText || '').trim();
                if (!t) return;
                const r = b.getBoundingClientRect();
                buttons.push({text: t, visible: vis(b), disabled: !!b.disabled,
                              top: Math.round(r.top), h: Math.round(r.height)});
            });
            const radios = [];
            document.querySelectorAll('label, span, div').forEach(el => {
                const t = (el.innerText || '').trim();
                if (t === '定时' || t === '不定时') {
                    radios.push({text: t, tag: el.tagName, visible: vis(el)});
                }
            });
            return {
                scrollHeight: document.body.scrollHeight,
                viewportH: window.innerHeight,
                scrollY: window.scrollY,
                buttons,
                radios,
            };
        }""")

        print("=== 页面高度 ===")
        print(f"scrollHeight={diag['scrollHeight']} viewport={diag['viewportH']} scrollY={diag['scrollY']}")

        # 视频号是微前端，表单常在 /micro/ iframe 里，逐帧扫描
        print("=== 各 frame 的按钮与滚动情况 ===")
        for idx, frame in enumerate(page.frames):
            try:
                info = frame.evaluate("""() => {
                    const vis = (el) => {
                        const r = el.getBoundingClientRect();
                        return el.offsetParent !== null && r.width > 0 && r.height > 0;
                    };
                    const buttons = [];
                    document.querySelectorAll('button').forEach(b => {
                        const t = (b.innerText || '').trim();
                        if (!t) return;
                        buttons.push({text: t, visible: vis(b)});
                    });
                    const radios = [];
                    document.querySelectorAll('label, span, div').forEach(el => {
                        const t = (el.innerText || '').trim();
                        if (t === '定时' || t === '不定时') radios.push(t);
                    });
                    return {
                        h: document.body ? document.body.scrollHeight : 0,
                        vh: window.innerHeight,
                        buttons, radios,
                    };
                }""")
            except Exception as e:
                print(f"  frame[{idx}] {frame.url[:70]} 读取失败: {e}")
                continue
            visible_buttons = [b["text"] for b in info["buttons"] if b["visible"]]
            if not visible_buttons and not info["radios"]:
                continue
            print(f"  frame[{idx}] {frame.url[:70]}")
            print(f"    scrollHeight={info['h']} viewport={info['vh']}")
            print(f"    可见按钮: {visible_buttons}")
            if info["radios"]:
                print(f"    定时单选: {info['radios']}")

        # 在表单 frame 内验证「定时」可点选，并确认底部按钮可识别（不点发表）
        form = next((f for f in page.frames if "/micro/" in (f.url or "")), None)
        if form is not None:
            print("=== 尝试选中「定时」 ===")
            picked = form.evaluate("""() => {
                const cands = Array.from(document.querySelectorAll('label, span, div'))
                    .filter(el => (el.innerText || '').trim() === '定时');
                const el = cands[cands.length - 1];
                if (!el) return false;
                el.scrollIntoView({block: 'center'});
                el.click();
                return true;
            }""")
            time.sleep(2)
            state = form.evaluate("""() => {
                const inputs = Array.from(document.querySelectorAll('input'));
                const schedule = inputs.find(i => /^\\d{4}-\\d{2}-\\d{2}/.test(i.value || ''));
                const btns = Array.from(document.querySelectorAll('button'))
                    .filter(b => ['发表', '保存草稿', '手机预览'].includes((b.innerText || '').trim()))
                    .map(b => (b.innerText || '').trim());
                return { scheduleValue: schedule ? schedule.value : null, buttons: btns };
            }""")
            print(f"  点中定时: {picked}")
            print(f"  发表时间当前值: {state['scheduleValue']}")
            print(f"  底部按钮: {state['buttons']}")
            print("  （只识别，不点发表）")

        print("\n15 秒后关闭浏览器（不会点发表）")
        time.sleep(15)
    finally:
        try:
            context.close()
        except Exception as e:
            print(f"关闭浏览器: {e}")
        try:
            pw.stop()
        except Exception:
            pass


if __name__ == "__main__":
    main()
