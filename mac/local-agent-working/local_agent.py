"""
本地常驻代理入口
- 常驻模式：拉取云端待执行任务 -> 入本地队列 -> 执行 -> 回写云端
- 自测：python local_agent.py --once  跑一轮本地队列后退出
- 登录态上报：python local_agent.py --report-login
"""
import argparse
import json
import time
import os
import socket
import subprocess
import sys

# Windows 下子进程不要弹黑窗（代理本身是隐藏运行的）
_NO_WINDOW = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0
from datetime import datetime, timezone, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from agent import task_store, config
from agent.runner import execute_task, install_cloud_log
from agent.cloud_client import CloudClient, PLATFORM_TO_LOCAL

CST = timezone(timedelta(hours=8))

# 输出被重定向到文件时，Windows 默认用 GBK，遇到 emoji/特殊字符会抛
# UnicodeEncodeError 导致代理启动即崩。这里统一改成 UTF-8 并容错。
for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass


def _iso_to_local(iso: str = None) -> str | None:
    if not iso:
        return None
    try:
        dt = datetime.fromisoformat(iso.replace("Z", "+00:00"))
        return dt.astimezone(CST).strftime("%Y-%m-%d %H:%M")
    except Exception:
        return None


def _cleanup_stale_temp(max_age_hours: int = 2) -> int:
    """清理 _temp 下超过 2 小时的残留浏览器目录（崩溃/断电留下的）。"""
    import shutil
    import time as _time

    base = Path(__file__).parent / "browser_profiles" / "_temp"
    if not base.exists():
        return 0
    cutoff = _time.time() - max_age_hours * 3600
    removed = 0
    for child in base.iterdir():
        try:
            if child.is_dir() and child.stat().st_mtime < cutoff:
                shutil.rmtree(child, ignore_errors=True)
                removed += 1
        except Exception:
            continue
    if removed:
        print(f"🧹 已清理 {removed} 个过期的临时登录目录")
    return removed


def _profile_dir(account_id: str, platform: str) -> str:
    """每个账号每个平台一份独立浏览器数据目录，避免多账号串号。"""
    base = Path(__file__).parent / "browser_profiles"
    safe_account = (account_id or "default").replace("/", "_").replace("\\", "_")
    target = base / safe_account / platform
    target.mkdir(parents=True, exist_ok=True)
    return str(target)


def _temp_profile_dir(cloud_id: str, platform: str) -> str:
    """临时发布的浏览器目录：每个任务每个平台一份，用完即删，登录态不保留。"""
    base = Path(__file__).parent / "browser_profiles" / "_temp"
    safe = (cloud_id or "unknown").replace("/", "_").replace("\\", "_")
    target = base / safe / platform
    target.mkdir(parents=True, exist_ok=True)
    return str(target)


def _enqueue_cloud(item: dict):
    platform = PLATFORM_TO_LOCAL.get(item.get("platform"), item.get("platform"))
    # 同一云端任务只入队一次，避免崩溃恢复后重复执行
    existing = task_store.find_by_cloud_id(item["id"])
    if existing and existing.get("status") in ("pending", "running", "success", "scheduled"):
        return
    account_id = item.get("accountId") or None
    login_mode = item.get("loginMode") or ("guest" if not account_id else "account")
    if login_mode == "guest":
        profile_dir = _temp_profile_dir(item["id"], platform)
    else:
        profile_dir = _profile_dir(account_id, platform) if account_id else None

    task_store.add_task(
        platform=platform,
        video_path=item.get("videoPath") or "",
        title=item.get("title") or "",
        description=item.get("description") or "",
        tags=item.get("hashtags") or [],
        private=(item.get("visibility") == "private"),
        scheduled_at=_iso_to_local(item.get("scheduledTime")),
        cloud_id=item["id"],
        source="cloud",
        account_id=account_id,
        profile_dir=profile_dir,
        drill=bool(item.get("drill")),
    )


def fetch_cloud_tasks() -> list:
    """从云端工作台拉取待执行任务并入本地队列。未配置云端地址时静默跳过。"""
    client = CloudClient()
    if not client.available():
        return []
    try:
        items = client.claim(limit=1)
    except Exception as e:
        print(f"⚠️ 云端拉取失败: {e}")
        return []
    for item in items:
        _enqueue_cloud(item)
    if items:
        print(f"📥 从云端领取 {len(items)} 条任务")
    return items


def report_cloud_login():
    """检测两端登录态并上报云端。"""
    from agent import health
    client = CloudClient()
    for local_platform, cloud_platform in (("douyin", "douyin"), ("sph", "shipinhao")):
        result = health.health_check(local_platform)
        status = "logged_in" if result["logged_in"] else "pending_qr"
        print(f"   {cloud_platform}: {status} {result.get('error', '')}")
        if client.available():
            try:
                client.report_login(cloud_platform, status, remark=result.get("error", ""))
            except Exception as e:
                print(f"   ⚠️ 登录态上报失败: {e}")



def run_collect_jobs() -> bool:
    """处理复盘模块的本地采集任务：用登录态打开创作者中心抓数据。"""
    client = CloudClient()
    if not client.available():
        return False
    try:
        jobs = client.claim_collect()
    except Exception as e:
        print(f"⚠️ 采集任务拉取失败: {e}")
        return False
    if not jobs:
        return False

    ran = False
    for job in jobs:
        ran = True
        job_id = job["id"]
        account_id = job.get("accountId")
        platform = job.get("platform", "douyin")
        print(f"=== 开始采集任务 {job_id[:8]} [{platform}] account={str(account_id)[:8]} ===")
        client.report_collect_progress(job_id, "start", "开始采集，准备打开浏览器")
        try:
            script_name = (
                "collect-sph-manage.py" if platform == "shipinhao" else "collect-douyin-manage.py"
            )
            script = Path(__file__).parent / "scripts" / script_name
            env = dict(os.environ)
            env.update({"PYTHONIOENCODING": "utf-8", "PYTHONUTF8": "1"})
            client.report_collect_progress(job_id, "browser", "正在用登录态打开创作者中心…")
            proc = subprocess.run(
                [sys.executable, "-u", str(script), "--account", str(account_id), "--limit", "200", "--expect", job.get("accountName") or "",
                "--start", job.get("startDate") or "",
                "--end", job.get("endDate") or "",],
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                env=env,
                creationflags=_NO_WINDOW,
                timeout=600,
            )
            payload = None
            for line in (proc.stdout or "").splitlines():
                line = line.strip()
                if line.startswith("{") and line.endswith("}"):
                    try:
                        payload = json.loads(line)
                    except Exception:
                        continue
            if not payload:
                raise RuntimeError((proc.stderr or "采集脚本没有输出结果")[-400:])

            posts = payload.get("posts") or []
            if not posts:
                client.report_collect(job_id, False, payload.get("message") or "没有抓到作品")
                print("   没有抓到作品")
                continue

            client.report_collect_progress(job_id, "write", f"抓到 {len(posts)} 条，正在写入工作台…")
            result = client.report_collect(job_id, True, payload.get("message") or "", posts)
            print(f"   回写成功: {result}")
        except Exception as e:
            print(f"   采集失败: {e}")
            try:
                client.report_collect(job_id, False, f"{type(e).__name__}: {e}")
            except Exception:
                pass
    return ran

def run_loop(once: bool = False):
    task_store.init_db()
    install_cloud_log()
    interval = int(config.get("poll_interval", 15))

    # 启动自愈：清理上次异常退出的残留，把卡住的云端任务放回队列
    cleaned = task_store.reset_running_on_startup()
    if cleaned:
        print(f"🧹 清理上次中断的任务 {cleaned} 条（已标记失败，可重试）")
    recovered = CloudClient().recover(stale_minutes=3)
    if recovered:
        print(f"♻️ 云端恢复卡住任务 {recovered} 条")

    print(f"🤖 本地代理启动（轮询间隔 {interval}s，once={once}）")
    while True:
        ran = False
        # 一条一条地跑：本地有就执行，本地空了才去云端领下一条
        while True:
            task = task_store.claim_next()
            if task:
                ran = True
                execute_task(task)
                continue
            if not fetch_cloud_tasks():
                # 发布任务空了，再看看有没有复盘采集任务
                if not run_collect_jobs():
                    break

        if once:
            print("✅ 单轮结束")
            break
        if not ran:
            time.sleep(interval)


def cmd_list():
    tasks = task_store.list_tasks()
    if not tasks:
        print("（暂无任务）")
        return
    for t in tasks:
        tags = json.loads(t.get("tags") or "[]")
        print(f"[{t['status']:13}] {t['id']} {t['platform']:7} cloud={t.get('cloud_id') or '-'} "
              f"{(t.get('title') or t.get('description') or '')[:24]} tags={tags} err={t.get('error') or ''}")


def list_accounts():
    """列出工作台账号档案及其 id，用于指定账号登录。"""
    client = CloudClient()
    if not client.available():
        print("❌ 未配置工作台地址，无法获取账号列表")
        return
    try:
        items = client._request("GET", "/api/accounts?pageSize=100").get("items", [])
    except Exception as e:
        print(f"❌ 获取账号失败: {e}")
        return
    if not items:
        print("（工作台暂无账号档案）")
        return
    print(f"{'账号ID':38} 名称")
    for a in items:
        print(f"{a.get('id',''):38} {a.get('accountName','')}")


def login_account(account_id: str, platform: str):
    """用该账号专属的浏览器 profile 打开平台，扫码登录后上报登录态。

    platform: douyin | sph
    """
    from publish import douyin, sph
    from agent import task_store  # noqa: F401  确保依赖可用

    module = douyin if platform == "douyin" else sph
    profile = _profile_dir(account_id, platform)
    print(f"📂 使用独立 profile: {profile}")
    print("🌐 正在打开浏览器，请在页面内完成扫码登录...")

    pw, context, page = module.launch_context(headless=False, profile_dir=profile)
    try:
        # ensure_login 内部已包含扫码等待与检测；它正常返回就说明登录成功。
        # 不要再用 check_login 复查一次——那会重新跳转页面，刚登录完页面还没加载好，
        # 很容易被判成未登录，导致"浏览器立刻关闭且状态不更新"。
        ok = False
        try:
            module.ensure_login(page)
            ok = True
        except Exception as e:
            print(f"⚠️ 登录流程异常: {e}")
            # 常见于扫码后页面自我跳转打断检测；稍等后复查几次再判定
            for attempt in range(4):
                time.sleep(3)
                try:
                    if module.check_login(page):
                        ok = True
                        break
                except Exception:
                    continue
            if not ok:
                print("   复查仍未通过，判定为未登录")

        # ---- 身份核对：确认登录的是"这个账号"，而不是别的账号 ----
        remark = ""
        if ok:
            try:
                identity = module.read_identity(page)
            except Exception as e:
                identity = {}
                print(f"⚠️ 读取账号身份失败: {e}")

            expected_name = ""
            expected_sph_id = ""
            try:
                client = CloudClient()
                detail = client._request("GET", f"/api/review-accounts/{account_id}")
                expected_name = (detail.get("account") or {}).get("accountName") or ""
                for binding in detail.get("bindings") or []:
                    if binding.get("platform") == ("shipinhao" if platform == "sph" else platform):
                        expected_sph_id = (binding.get("profileUrl") or "").strip()
            except Exception as e:
                print(f"⚠️ 读取账号档案失败，跳过身份核对: {e}")

            actual_name = ((identity or {}).get("nickname") or "").strip()
            actual_sph_id = ((identity or {}).get("sph_id") or "").strip()

            matched = None  # True/False/None(未知)
            if expected_sph_id and actual_sph_id:
                matched = expected_sph_id == actual_sph_id
            elif expected_name and actual_name:
                matched = expected_name in actual_name or actual_name in expected_name

            if matched is True:
                print(f"🆔 身份核对通过：{actual_name or '（未读到昵称）'} {actual_sph_id}")
            elif matched is False:
                ok = False
                detail_text = f"视频号ID {actual_sph_id}" if actual_sph_id else "昵称不一致"
                remark = (
                    f"当前浏览器登录的是「{actual_name or '未知'}」（{detail_text}），"
                    f"与本账号「{expected_name or expected_sph_id}」不一致，请清空登录态后重新扫码"
                )
                print(f"❌ {remark}")
            else:
                remark = "已登录，但未能读取平台账号身份，建议人工确认登录的是本账号"
                print("⚠️ 身份未知，仅备注提醒")

        status = "logged_in" if ok else "pending_qr"
        print(f"{'✅ 登录成功' if ok else '⚠️ 仍未检测到登录'}（{platform}）")

        client = CloudClient()
        if client.available():
            try:
                # 工作台只认 douyin / shipinhao，本地用的是 sph
                cloud_platform = "shipinhao" if platform == "sph" else platform
                client.report_login(cloud_platform, status, account_id=account_id, remark=remark)
                print("📡 登录态已上报工作台")
            except Exception as e:
                print(f"⚠️ 上报失败: {e}")
        else:
            print("⚠️ 工作台地址未配置，未上报")
        # 留一点时间让页面加载完、让用户确认登录结果，再关闭
        wait_seconds = 8 if ok else 10
        print(f"   {wait_seconds} 秒后关闭浏览器...")
        time.sleep(wait_seconds)
    finally:
        context.close()
        pw.stop()


_PROFILE_LOCK_FILES = ("SingletonLock", "SingletonCookie", "SingletonSocket")


def _clear_profile_locks(profile: str) -> None:
    """清掉 Chromium 单实例锁文件；失败只记日志，不影响后续启动。"""
    for lock_name in _PROFILE_LOCK_FILES:
        target = Path(profile) / lock_name
        try:
            if target.is_symlink() or target.exists():
                target.unlink()
                print(f"🧹 已清理锁文件: {lock_name}")
        except Exception as e:
            print(f"⚠️ 清理锁文件 {lock_name} 失败: {e}")


def _profile_lock_state(profile: str) -> tuple[str, str]:
    """判断 profile 目录是否被占用。

    返回 (state, message)：
    - none   ：没有锁文件，可直接启动
    - stale  ：有锁文件但归属进程已退出（或来自别的主机），可安全清理
    - active ：归属进程仍在运行，不能动，避免打断正在进行的发布任务
    """
    lock = Path(profile) / "SingletonLock"
    socket_lock = Path(profile) / "SingletonSocket"
    if not (lock.is_symlink() or lock.exists()):
        if socket_lock.exists():
            return "stale", f"只剩残余 {socket_lock.name}，没有活跃锁"
        return "none", "没有锁文件"

    raw = ""
    try:
        raw = os.readlink(lock)
    except OSError:
        try:
            raw = lock.read_text(encoding="utf-8", errors="ignore").strip()
        except Exception:
            raw = ""

    host, _, tail = raw.rpartition("-")
    if host and host != socket.gethostname():
        return "stale", f"锁来自另一台主机（{host}），本机可安全清理"
    if not tail.isdigit():
        return "stale", f"锁内容无法解析（{raw or '空'}），按失效锁处理"

    pid = int(tail)
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return "stale", f"锁归属进程 {pid} 已退出，锁已失效"
    except PermissionError:
        return "active", f"锁归属进程 {pid} 存活（无权限探测，按占用处理）"
    except OSError:
        return "stale", f"锁归属进程 {pid} 状态未知，按失效锁处理"
    return "active", f"锁归属进程 {pid} 仍在运行"


def open_dashboard(account_id: str, platform: str):
    """用该账号专属的浏览器 profile 打开对应平台创作者后台，不自动关闭，等待用户手动关闭浏览器。"""
    from publish import douyin, sph

    module = douyin if platform == "douyin" else sph
    target_url = douyin.MANAGE_URL if platform == "douyin" else sph.PLATFORM_URL
    profile = _profile_dir(account_id, platform)
    print(f"📂 使用独立 profile: {profile}")

    # 同一个账号+平台共用一个浏览器目录，重复点击「查看后台」时不能盲目再拉起：
    # 两个 Chromium 争抢同一 profile 会互相踢掉登录态、打断正在执行的发布任务。
    lock_state, lock_detail = _profile_lock_state(profile)
    if lock_state == "active":
        print(f"⚠️ 该账号的浏览器目录正在使用中：{lock_detail}")
        print("   可能后台窗口还开着，或正在执行发布任务。为避免争抢同一 profile，")
        print("   本次不重复拉起，请直接使用已打开的浏览器窗口。")
        return
    if lock_state == "stale":
        print(f"🧹 发现失效锁：{lock_detail}，清理后重新打开")
        _clear_profile_locks(profile)

    print(f"🌐 正在打开后台页面: {target_url}")

    pw, context, page = module.launch_context(headless=False, profile_dir=profile)
    closed = False

    def _on_close(*_args):
        nonlocal closed
        closed = True

    try:
        context.on("close", _on_close)
    except Exception:
        pass

    try:
        try:
            page.goto(target_url, wait_until="domcontentloaded")
        except Exception as e:
            print(f"⚠️ 打开后台页面异常（用户仍可在浏览器中继续操作）: {e}")

        print("✅ 后台浏览器已打开，等待用户手动关闭浏览器窗口...")
        while not closed:
            try:
                pages = context.pages
            except Exception:
                break
            if not pages:
                break
            active_page = next((p for p in pages if not p.is_closed()), None)
            if active_page is None:
                break
            try:
                active_page.wait_for_timeout(500)
            except Exception:
                time.sleep(0.3)
    finally:
        try:
            context.close()
        except Exception:
            pass
        try:
            pw.stop()
        except Exception:
            pass
        _clear_profile_locks(profile)
        print("👋 后台浏览器已关闭，进程退出")


def main():
    _cleanup_stale_temp()
    parser = argparse.ArgumentParser(description="本地常驻发布代理")
    parser.add_argument("--once", action="store_true", help="跑一轮队列后退出")
    parser.add_argument("--list", action="store_true", help="列出本地任务")
    parser.add_argument("--report-login", action="store_true", help="检测并上报云端登录态")
    parser.add_argument("--list-accounts", action="store_true", help="列出工作台账号档案")
    parser.add_argument("--login-account", default=None, metavar="ACCOUNT_ID", help="指定账号登录")
    parser.add_argument("--open-dashboard", action="store_true", help="配合 --login-account，打开对应平台创作者后台查看数据")
    # 工作台用 shipinhao，代理内部用 sph，两个都接受，避免参数名不一致导致进程秒退
    parser.add_argument(
        "--login-platform",
        default="douyin",
        choices=["douyin", "sph", "shipinhao"],
        help="配合 --login-account",
    )
    parser.add_argument("--enqueue-douyin", action="store_true")
    parser.add_argument("--enqueue-sph", action="store_true")
    parser.add_argument("--video", default="")
    parser.add_argument("--title", default="")
    parser.add_argument("--description", default="")
    parser.add_argument("--tags", nargs="*", default=[])
    parser.add_argument("--public", action="store_true", help="抖音公开（默认私密）")
    parser.add_argument("--scheduled", default=None)
    args = parser.parse_args()

    task_store.init_db()

    if args.list_accounts:
        list_accounts()
        return
    if args.login_account:
        # 统一成内部平台名：shipinhao → sph
        login_platform = "sph" if args.login_platform == "shipinhao" else args.login_platform
        if args.open_dashboard:
            open_dashboard(args.login_account, login_platform)
        else:
            login_account(args.login_account, login_platform)
        return
    if args.list:
        cmd_list()
        return
    if args.report_login:
        report_cloud_login()
        return

    if args.enqueue_douyin or args.enqueue_sph:
        platform = "douyin" if args.enqueue_douyin else "sph"
        if not args.video:
            print("❌ 必须用 --video 指定视频路径")
            sys.exit(1)
        tid = task_store.add_task(
            platform=platform,
            video_path=args.video,
            title=args.title,
            description=args.description,
            tags=args.tags,
            private=not args.public,
            scheduled_at=args.scheduled,
        )
        print(f"✅ 已入队任务 {tid}（{platform}）")
        return

    run_loop(once=args.once)


if __name__ == "__main__":
    main()
