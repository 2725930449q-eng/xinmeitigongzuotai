"""独立只读核验：不创建新账号，不删除锁，不等待扫码。"""
import contextlib
import json
import re
import signal
import sys
from agent.browser_profile import ROOT, ProfileBusyError, effective_profile_dir, profile_in_use
from agent.nickname import needs_login, compare_names, expected_nickname, IdentityError
from publish import douyin, sph


def probe(root, account, platform, expected):
    if not re.fullmatch(r'[A-Za-z0-9_-]+', account) or platform not in ('douyin', 'shipinhao'):
        raise ValueError('参数异常')
    module, folder = (sph, 'sph') if platform == 'shipinhao' else (douyin, 'douyin')
    profile = root / account / folder
    try:
        actual = effective_profile_dir(profile)
        if not actual.is_dir():
            return 'unknown', '本机未找到账号浏览器目录'
        if any(profile_in_use(p) for p in {profile, actual}):
            return 'busy', '后台正在使用'
        pw, context, page = module.launch_context(headless=True, profile_dir=str(profile), existing_only=True)
    except ProfileBusyError as exc:
        return 'busy', str(exc)
    except Exception as exc:
        return 'error', '后台检测启动失败，请检查浏览器和目录权限：' + type(exc).__name__
    try:
        page.set_default_navigation_timeout(15000)
        try:
            identity = module.read_identity(page)
            name = identity.get('nickname')
            reason = identity.get('reason', '')
        except Exception as exc:
            name = None
            reason = '后台检测超时' if type(exc).__name__ == 'TimeoutError' else '后台页面读取异常'
        if needs_login(page):
            return 'pending_qr', '平台要求重新登录，请扫码'
        if not name and reason:
            return 'unknown', '昵称识别失败：' + reason
        try:
            compare_names(expected_nickname(account, platform, expected), name)
        except IdentityError as exc:
            return 'unknown', str(exc)
        return 'logged_in', ''
    finally:
        try:
            context.close()
        finally:
            pw.stop()


def _on_sigterm(_signum, _frame):
    raise SystemExit(130)


if __name__ == '__main__':
    signal.signal(signal.SIGTERM, _on_sigterm)
    with contextlib.redirect_stdout(sys.stderr):
        try:
            status, remark = probe(ROOT, sys.argv[1], sys.argv[2], json.load(sys.stdin))
        except Exception as exc:
            status, remark = 'error', '后台检测异常：' + type(exc).__name__
    print(json.dumps(dict(status=status, remark=remark)))
