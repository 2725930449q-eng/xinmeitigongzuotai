"""
登录态健康检测：不开发布流程，单独检测各平台是否仍登录。
供常驻心跳、网页登录态展示复用；用完即关 context，不长期占浏览器。
"""
import time
from publish import douyin, sph


def _detect(launcher, check_fn) -> dict:
    pw = context = page = None
    try:
        pw, context, page = launcher(headless=True)
        ok = check_fn(page)
        return {"logged_in": bool(ok), "error": "" if ok else "未登录或登录态失效"}
    except Exception as e:
        return {"logged_in": False, "error": f"{type(e).__name__}: {e}"}
    finally:
        try:
            if context:
                context.close()
        except Exception:
            pass
        try:
            if pw:
                pw.stop()
        except Exception:
            pass


def check_douyin() -> dict:
    return _detect(douyin.launch_context, douyin.check_login)


def check_sph() -> dict:
    return _detect(sph.launch_context, sph.check_login)


def health_check(platform: str) -> dict:
    if platform == "douyin":
        return {"platform": "douyin", **check_douyin()}
    if platform == "sph":
        return {"platform": "sph", **check_sph()}
    return {"platform": platform, "logged_in": False, "error": "未知平台"}


if __name__ == "__main__":
    # 自测：python -m agent.health douyin|sph
    import sys, json
    p = sys.argv[1] if len(sys.argv) > 1 else "douyin"
    print(json.dumps(health_check(p), ensure_ascii=False, indent=2))
