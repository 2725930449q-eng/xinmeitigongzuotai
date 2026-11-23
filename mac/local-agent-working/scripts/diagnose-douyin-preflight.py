"""单跑抖音：走完上传→标题→封面→保存权限→定时，停在「发布前检查」，不点发布。"""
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


def main():
    if not VIDEO.exists():
        print(f"视频不存在: {VIDEO}")
        return
    profile = ROOT / "browser_profiles" / ACCOUNT_ID / "douyin"
    print(f"profile: {profile}")
    print(f"视频: {VIDEO.name} ({VIDEO.stat().st_size // 1024 // 1024} MB)")

    pw, context, page = douyin.launch_context(headless=False, profile_dir=str(profile))
    try:
        douyin.ensure_login(page)
        douyin.upload_video(page, str(VIDEO))
        douyin.fill_title(page, TITLE, "", TAGS)
        douyin.set_cover_default(page)
        douyin.set_download_disabled(page)
        douyin.set_scheduled_time(page, None)

        print("⏸  停留 5 秒复核设置...")
        for remain in range(5, 0, -1):
            print(f"   倒计时 {remain}")
            time.sleep(1)

        douyin.preflight_check(
            page, TITLE, TAGS, None,
            repairs={
                "封面已设置": lambda: douyin.set_cover_default(page),
                "标题正确": lambda: douyin.fill_title(page, TITLE, "", TAGS),
                "标签已写入": lambda: douyin.fill_title(page, TITLE, "", TAGS),
                "保存权限=不允许": lambda: douyin.set_download_disabled(page),
                "已选立即发布": lambda: douyin.set_scheduled_time(page, None),
            },
        )

        print("\n✅ 已到达发布前一步，未点击「发布」")
        print("   20 秒后关闭浏览器")
        time.sleep(20)
    except Exception as e:
        print(f"\n❌ 失败: {type(e).__name__}: {e}")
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
