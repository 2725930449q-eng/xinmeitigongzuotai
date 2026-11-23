"""用本地登录态抓取视频号助手「内容管理」的作品数据，输出 JSON。

用法：python -u scripts/collect-sph-manage.py --account <uuid> [--limit 200] [--start YYYY-MM-DD] [--end YYYY-MM-DD] [--expect 名称]
"""
import argparse
import json
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from publish import sph  # noqa: E402

LIST_URL = "https://channels.weixin.qq.com/platform/post/list"
API_HINT = "post/post_list"


def to_post(item: dict) -> dict | None:
    object_id = str(item.get("objectId") or "")
    if not object_id:
        return None

    desc = item.get("desc") or {}
    media = desc.get("media") or []
    first = media[0] if media else {}
    cover = (
        str(first.get("coverUrl") or "")
        or str(first.get("fullCoverUrl") or "")
        or str(first.get("thumbUrl") or "")
    )
    title = str(desc.get("description") or "")
    create_time = int(item.get("createTime") or 0)

    return {
        "platformPostId": object_id,
        "title": title[:500],
        "content": title[:5000],
        "coverUrl": cover,
        "publishedAt": (
            time.strftime("%Y-%m-%dT%H:%M:%S+08:00", time.localtime(create_time))
            if create_time
            else None
        ),
        "plays": int(item.get("readCount") or 0),
        "likes": int(item.get("likeCount") or 0),
        "comments": int(item.get("commentCount") or 0),
        "shares": int(item.get("forwardCount") or 0),
        "collects": int(item.get("favCount") or 0),
        "tags": [],
        # 视频号：effectiveTime 是「定时生效时间」，未来则为定时发布中
        "effectiveTime": int(item.get("effectiveTime") or 0),
        "scheduledAt": (
            time.strftime("%Y-%m-%dT%H:%M:%S+08:00", time.localtime(int(item["effectiveTime"])))
            if item.get("effectiveTime")
            else None
        ),
        "scheduled": bool(item.get("effectiveTime") and item["effectiveTime"] > time.time()),
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--account", required=True)
    parser.add_argument("--limit", type=int, default=200)
    parser.add_argument("--start", default="")
    parser.add_argument("--end", default="")
    parser.add_argument("--expect", default="")
    args = parser.parse_args()

    collected: dict[str, dict] = {}
    nickname = {"value": ""}

    profile = ROOT / "browser_profiles" / args.account / "sph"
    pw, context, page = sph.launch_context(headless=False, profile_dir=str(profile))

    def on_response(response):
        if API_HINT not in response.url:
            return
        try:
            payload = response.json()
        except Exception:
            return
        data = payload.get("data") or {}
        for item in data.get("list") or []:
            post = to_post(item)
            if post:
                collected[post["platformPostId"]] = post

    page.on("response", on_response)

    try:
        sph.ensure_login(page)
        page.goto(LIST_URL, wait_until="domcontentloaded")

        # 等首屏列表
        for _ in range(15):
            time.sleep(2)
            if collected:
                break

        # 读取账号名（页面左上角）
        try:
            nickname["value"] = page.evaluate(
                "() => { const el = document.querySelector('[class*=nickname], [class*=name]'); return el ? el.innerText.trim() : ''; }"
            )
        except Exception:
            pass

        # 滚动加载更多
        for _ in range(15):
            if len(collected) >= args.limit:
                break
            if args.start:
                dates = [p.get("publishedAt") or "" for p in collected.values()]
                dates = [d for d in dates if d]
                if dates and min(dates)[:10] < args.start:
                    break
            page.mouse.move(800, 600)
            for _ in range(5):
                page.mouse.wheel(0, 1200)
                time.sleep(0.4)
            time.sleep(2.5)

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
        posts.sort(key=lambda p: p.get("publishedAt") or "", reverse=True)
        posts = posts[: args.limit]

        print(
            json.dumps(
                {
                    "ok": True,
                    "message": f"抓取 {len(posts)} 条视频号作品",
                    "nickname": nickname["value"],
                    "posts": posts,
                },
                ensure_ascii=False,
            )
        )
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
