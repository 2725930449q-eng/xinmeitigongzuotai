"""单跑视频号定时：验证 1-5 步流程，不点发表。"""
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from publish import sph  # noqa: E402

ACCOUNT_ID = "5dc1f378-7be6-46c7-b71b-d9fceeb7b7ca"  # 多发货跨境物流
VIDEO = ROOT.parent / "local-workbench" / "data" / "uploads" / "videos" / "36f98e2b-606f-4f09-bb72-f4ec500cd507.mp4"
TITLE = "吕总大白话：工厂做AI出海，先做小闭环还是大平台"
TAGS = ["工厂AI", "AI出海", "小闭环"]
SCHEDULE = "2026-11-21 12:00"


def main():
    if not VIDEO.exists():
        print(f"视频不存在: {VIDEO}")
        return
    profile = ROOT / "browser_profiles" / ACCOUNT_ID / "sph"
    pw, context, page = sph.launch_context(headless=False, profile_dir=str(profile))
    try:
        sph.ensure_login(page)
        sph.upload_video(page, str(VIDEO))
        sph.set_cover(page)
        sph.fill_description(page, TITLE, TAGS)
        sph.set_scheduled(page, SCHEDULE)
        print("\n✅ 定时设置完成，未点「发表」")
        print("   浏览器保持打开 10 分钟供检查")
        for i in range(10 * 60):
            time.sleep(1)
            if i % 60 == 0:
                print(f"   保持中... 剩余 {10 - i // 60} 分钟")
    except Exception as e:
        print(f"\n❌ 失败: {type(e).__name__}: {e}")
        time.sleep(600)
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
