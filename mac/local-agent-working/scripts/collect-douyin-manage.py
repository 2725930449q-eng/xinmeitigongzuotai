"""用本地登录态抓取抖音创作者中心作品数据（从页面自身接口读取，字段最全）。

用法：python -u scripts/collect-douyin-manage.py --account <uuid> [--limit 100] [--dump]
"""
import argparse
import json
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from publish import douyin  # noqa: E402

MANAGE_URL = "https://creator.douyin.com/creator-micro/content/manage"

# 页面上出现作品列表的接口特征
LIST_API_HINTS = ("work_list",)


def pick_url(url_list) -> str:
    if isinstance(url_list, list) and url_list:
        return str(url_list[0])
    if isinstance(url_list, str):
        return url_list
    return ""


def extract_awemes(payload) -> list[dict]:
    """创作者中心列表接口：作品在 aweme_list 里。"""
    if isinstance(payload, dict):
        value = payload.get("aweme_list")
        if isinstance(value, list):
            return [item for item in value if isinstance(item, dict)]
    return []


def to_post(item: dict) -> dict | None:
    aweme_id = str(item.get("aweme_id") or item.get("awemeId") or "")
    if not aweme_id:
        return None

    stats = item.get("statistics") or {}
    video = item.get("video") or {}
    cover = (
        pick_url((item.get("Cover") or {}).get("url_list"))
        or pick_url((video.get("cover") or {}).get("url_list"))
        or pick_url((video.get("origin_cover") or {}).get("url_list"))
    )
    desc = str(item.get("desc") or item.get("title") or "")
    create_time = int(item.get("create_time") or 0)

    return {
        "platformPostId": aweme_id,
        "title": desc[:500],
        "content": desc[:5000],
        "coverUrl": cover,
        "publishedAt": (
            time.strftime("%Y-%m-%dT%H:%M:%S+08:00", time.localtime(create_time))
            if create_time
            else None
        ),
        "plays": int(stats.get("play_count") or 0),
        "likes": int(stats.get("digg_count") or 0),
        "comments": int(stats.get("comment_count") or 0),
        "shares": int(stats.get("share_count") or 0),
        "collects": int(stats.get("collect_count") or 0),
        "tags": [
            str(t.get("hashtag_name"))
            for t in (item.get("text_extra") or [])
            if isinstance(t, dict) and t.get("hashtag_name")
        ],
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--account", required=True)
    parser.add_argument("--limit", type=int, default=100)
    parser.add_argument("--expect", default="")
    parser.add_argument("--start", default="")
    parser.add_argument("--end", default="")
    parser.add_argument("--dump", action="store_true")
    args = parser.parse_args()

    collected: dict[str, dict] = {}
    creator_nickname = {"value": ""}

    def on_user_info(response):
        try:
            if "/creator/pc/user/info" not in response.url:
                return
            payload = response.json()
        except Exception:
            return
        user = (payload or {}).get("user_info") or (payload or {}).get("user") or {}
        name = user.get("nickname") or user.get("name") or ""
        if name:
            creator_nickname["value"] = str(name)
    raw_samples: list[dict] = []

    profile = ROOT / "browser_profiles" / args.account / "douyin"
    pw, context, page = douyin.launch_context(headless=False, profile_dir=str(profile))

    def on_response(response):
        try:
            if not any(hint in response.url for hint in LIST_API_HINTS):
                return
            payload = response.json()
        except Exception:
            return
        if args.dump and len(raw_samples) < 2:
            raw_samples.append({"url": response.url, "keys": list(payload.keys()) if isinstance(payload, dict) else type(payload).__name__})
        for item in extract_awemes(payload):
            post = to_post(item)
            if post:
                collected[post["platformPostId"]] = post

    page.on("response", on_response)
    page.on("response", on_user_info)

    try:
        douyin.ensure_login(page)
        page.goto(MANAGE_URL, wait_until="domcontentloaded")
        time.sleep(6)

        # 滚动加载更多：够数、或已翻到区间起点之前就停
        for _ in range(12):
            if len(collected) >= args.limit:
                break
            if args.start:
                dates = [p.get("publishedAt") or "" for p in collected.values()]
                dates = [d for d in dates if d]
                if dates and min(dates)[:10] < args.start:
                    break
            page.mouse.move(800, 600)
            for _ in range(6):
                page.mouse.wheel(0, 900)
                time.sleep(0.35)
            time.sleep(2)

        # 防串号：核对当前登录账号与任务期望账号
        actual = creator_nickname["value"]
        if args.expect and actual and args.expect not in actual and actual not in args.expect:
            print(json.dumps({
                "ok": False,
                "message": f"账号不匹配：期望「{args.expect}」，实际登录的是「{actual}」，已中止采集",
            }, ensure_ascii=False))
            return

        posts = list(collected.values())
        if args.start:
            posts = [p for p in posts if (p.get("publishedAt") or "")[:10] >= args.start]
        if args.end:
            # 定时发布的作品时间在未来，不属于「超出区间」，必须保留
            now_str = time.strftime("%Y-%m-%dT%H:%M:%S")
            posts = [
                p
                for p in posts
                if (p.get("publishedAt") or "")[:10] <= args.end
                or (p.get("publishedAt") or "") > now_str
            ]
        posts = posts[: args.limit]

        if args.dump:
            print(json.dumps({"samples": raw_samples, "count": len(posts), "first": posts[:2]}, ensure_ascii=False, indent=2))
            return

        print(json.dumps({"ok": True, "message": f"抓取 {len(posts)} 条作品", "posts": posts}, ensure_ascii=False))
    except Exception as exc:  # noqa: BLE001
        print(json.dumps({"ok": False, "message": f"{type(exc).__name__}: {exc}"}, ensure_ascii=False))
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
