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
from urllib.parse import urlsplit
import subprocess
import sys

# Windows 下子进程不要弹黑窗（代理本身是隐藏运行的）
_NO_WINDOW = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0
from datetime import datetime, timezone, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from agent.browser_profile import profile_dir, close_browser, ProfileBusyError, profile_in_use
from agent.nickname import inspect_account, needs_login, IdentityReadError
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
            if (child.is_dir() and child.resolve() == child.absolute() and child.stat().st_mtime < cutoff
                    and not any(profile_in_use(p) for p in child.iterdir() if p.is_dir())):
                shutil.rmtree(child, ignore_errors=True)
                removed += 1
        except Exception:
            continue
    if removed:
        print(f"🧹 已清理 {removed} 个过期的临时登录目录")
    return removed


def _profile_dir(account_id: str, platform: str) -> str:
    """每个账号每个平台一份独立浏览器数据目录，避免多账号串号。"""
    return str(profile_dir(account_id, platform))


def _temp_profile_dir(cloud_id: str, platform: str) -> str:
    """临时发布的浏览器目录：每个任务每个平台一份，用完即删，登录态不保留。"""
    base = Path(__file__).parent / "browser_profiles" / "_temp"
    safe = (cloud_id or "unknown").replace("/", "_").replace("\\", "_")
    if not safe.isalnum() and not safe.replace('-', '').replace('_', '').isalnum():
        raise ValueError('临时任务 ID 无效')
    if platform not in ('douyin', 'sph'):
        raise ValueError('平台无效')
    target = base / safe / platform
    target.mkdir(parents=True, exist_ok=True)
    return str(target)


def _same_host_text(tab, host):
    parts = []
    for frame in tab.frames:
        try:
            if urlsplit(frame.url).hostname == host:
                parts.append(frame.evaluate("() => document.body?.innerText || ''"))
        except Exception:
            continue
    return chr(10).join(parts)


def _watch_login(context, client, account_id, platform, module, dashboard):
    is_dy = platform == 'douyin'
    host = 'creator.douyin.com' if is_dy else 'channels.weixin.qq.com'
    markers = ('内容管理', '作品发布', '数据中心', '创作服务', '作品管理', '发布作品') if is_dy else (
        '视频管理', '发表视频', '视频号ID', '视频号 ID', '昨日数据', '发表动态', '内容管理')
    cloud = 'douyin' if is_dy else 'shipinhao'
    last = None
    while context.pages:
        # New tabs opened after QR confirmation take precedence over the old login tab.
        for tab in reversed(list(context.pages)):
            try:
                url = urlsplit(tab.url)
                if url.scheme != 'https' or url.hostname != host or tab.is_closed():
                    continue
                if needs_login(tab):
                    if dashboard and last is None and len(context.pages) == 1:
                        last = ('pending_qr', '平台要求重新登录，请扫码')
                        client.report_login(cloud, last[0], account_id=account_id, remark=last[1])
                    continue
                text = _same_host_text(tab, host)
                if not any(x in text for x in markers) or any(x in text for x in (
                        '二维码已失效', '登录已过期', '登录视频号助手', '请使用微信扫一扫')):
                    continue
                result = inspect_account(client, account_id, module, tab, platform=cloud)
            except IdentityReadError as exc:
                print(f'⚠️ {exc}，未覆盖上次的核验结果')
                if not dashboard:
                    return
                last = ('unknown', str(exc))
                break
            except Exception:
                continue  # A tab may disappear during a redirect.
            if result[0] == 'pending_qr':
                continue
            if result != last:
                client.report_login(cloud, result[0], account_id=account_id, remark=result[1])
                print('账号核验结果已上报：', result[0])
                last = result
            if not dashboard:
                return
            break
        if dashboard and last and last[0] != 'pending_qr':
            while context.pages:
                try:
                    context.pages[0].wait_for_timeout(700)
                except Exception:
                    if not context.pages:
                        break
            return
        try:
            if context.pages:
                context.pages[0].wait_for_timeout(600)
        except Exception:
            time.sleep(0.15)


def _account_window(account_id, platform, dashboard):
    from publish import douyin, sph
    from agent.platform_identity import HOME_URL
    module = douyin if platform == 'douyin' else sph
    url = HOME_URL if platform == 'douyin' else sph.PLATFORM_URL
    pw = context = None
    try:
        pw, context, page = module.launch_context(headless=False, profile_dir=_profile_dir(account_id, platform))
        try:
            page.goto(url, wait_until='domcontentloaded', timeout=25000)
        except Exception:
            if not context.pages:
                return
        _watch_login(context, CloudClient(), account_id, platform, module, dashboard)
    except ProfileBusyError as exc:
        print(str(exc))
        raise SystemExit(2)
    except Exception as exc:
        print(f'账号窗口或上报失败（{type(exc).__name__}），请检查浏览器和工作台连接')
        raise SystemExit(1)
    finally:
        close_browser(pw, context)


def open_dashboard(account_id, platform):
    _account_window(account_id, platform, True)


def _enqueue_cloud(item: dict):
    platform = PLATFORM_TO_LOCAL.get(item.get("platform"), item.get("platform"))
    # 同一云端任务只入队一次，避免崩溃恢复后重复执行
    existing = task_store.find_by_cloud_id(item["id"])
    if existing and existing.get("status") in ("pending", "running", "success", "scheduled"):
        return
    account_id = item.get("accountId") or None
    login_mode = item.get("loginMode") or "account"
    if login_mode == "guest" and not account_id:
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


def login_account(account_id, platform):
    _account_window(account_id, platform, False)


def _log_publish_guard_loaded():
    from publish import douyin, sph
    from agent.nickname import check_before_upload
    guarded = all(m.check_before_upload is check_before_upload and
                  'check_before_upload' in m.run.__code__.co_names for m in (douyin, sph))
    if not guarded:
        raise RuntimeError('发布核验缺失，禁止运行任务')
    from agent.platform_identity import _response_names
    media_info = '/web/api/media/user/info' in _response_names.__code__.co_consts
    print(f'🔒 发布核验已加载：pid={os.getpid()} douyin=guard sph=guard upload_guard={guarded} media_info={media_info}')


def main():
    parser = argparse.ArgumentParser(description="本地常驻发布代理")
    parser.add_argument("--once", action="store_true", help="跑一轮队列后退出")
    parser.add_argument("--list", action="store_true", help="列出本地任务")
    parser.add_argument("--report-login", action="store_true", help="检测并上报云端登录态")
    parser.add_argument("--list-accounts", action="store_true", help="列出工作台账号档案")
    parser.add_argument("--login-account", default=None, metavar="ACCOUNT_ID", help="指定账号登录")
    parser.add_argument("--open-dashboard", default=None, metavar="ACCOUNT_ID", help="打开指定账号的平台后台")
    parser.add_argument(
        "--dashboard-platform",
        default="douyin",
        choices=["douyin", "sph", "shipinhao"],
        help="配合 --open-dashboard",
    )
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

    if args.list_accounts:
        list_accounts()
        return
    if args.login_account:
        # 统一成内部平台名：shipinhao → sph
        login_platform = "sph" if args.login_platform == "shipinhao" else args.login_platform
        login_account(args.login_account, login_platform)
        return
    if args.open_dashboard:
        dash_platform = "sph" if args.dashboard_platform == "shipinhao" else args.dashboard_platform
        open_dashboard(args.open_dashboard, dash_platform)
        return
    task_store.init_db()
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

    _log_publish_guard_loaded()
    _cleanup_stale_temp()
    run_loop(once=args.once)


if __name__ == "__main__":
    main()
