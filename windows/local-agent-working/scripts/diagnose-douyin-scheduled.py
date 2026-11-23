"""单跑抖音定时发布：只做到「发布前检查」，不点发布，浏览器保持打开供人工检查。

用法：python -u scripts/diagnose-douyin-scheduled.py 2026-11-21 12:50
"""
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from publish import douyin  # noqa: E402

ACCOUNT_ID = "5dc1f378-7be6-46c7-b71b-d9fceeb7b7ca"  # 多发货跨境物流
VIDEO = ROOT.parent / "local-workbench" / "data" / "uploads" / "videos" / "f0e565f0-59b8-4c41-bd3f-437f5a247af9.mp4"
TITLE = "2026跨境物流三个关键词：合规、近岸、多渠道"
TAGS = ["跨境物流", "合规经营", "近岸外包", "多渠道布局", "2026趋势"]
KEEP_OPEN_MINUTES = 30


def main():
    scheduled_at = f"{sys.argv[1]} {sys.argv[2]}" if len(sys.argv) >= 3 else "2026-11-21 12:50"
    print(f"定时时间: {scheduled_at}")

    profile = ROOT / "browser_profiles" / ACCOUNT_ID / "douyin"
    pw, context, page = douyin.launch_context(headless=False, profile_dir=str(profile))
    try:
        douyin.ensure_login(page)
        douyin.upload_video(page, str(VIDEO))
        douyin.fill_title(page, TITLE, "", TAGS)
        douyin.set_cover_default(page)
        douyin.set_download_disabled(page)
        douyin.set_scheduled_time(page, scheduled_at)

        print("⏸  停留 5 秒复核设置...")
        for remain in range(5, 0, -1):
            print(f"   倒计时 {remain}")
            time.sleep(1)

        douyin.preflight_check(
            page, TITLE, TAGS, scheduled_at,
            repairs={
                "封面已设置": lambda: douyin.set_cover_default(page),
                "标题正确": lambda: douyin.fill_title(page, TITLE, "", TAGS),
                "标签已写入": lambda: douyin.fill_title(page, TITLE, "", TAGS),
                "保存权限=不允许": lambda: douyin.set_download_disabled(page),
                "已选定时发布": lambda: douyin.set_scheduled_time(page, scheduled_at),
                "定时时间正确": lambda: douyin.set_scheduled_time(page, scheduled_at),
            },
        )

        print(f"\n✅ 已到发布前一步，未点「发布」；浏览器保持打开 {KEEP_OPEN_MINUTES} 分钟供检查")
        for i in range(KEEP_OPEN_MINUTES * 60):
            time.sleep(1)
            if i % 60 == 0:
                print(f"   保持打开中... 剩余 {KEEP_OPEN_MINUTES - i // 60} 分钟")
    except Exception as e:
        print(f"\n❌ 失败: {type(e).__name__}: {e}")
        print("   浏览器保持打开 30 分钟，便于排查")
        time.sleep(1800)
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
