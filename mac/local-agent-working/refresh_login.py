"""单次后台检测，不等待扫码，不创建新账号目录。"""
import contextlib
import json
import os
from pathlib import Path
import re
import sys
from agent.nickname import needs_login, compare_names, IdentityError
from publish import douyin, sph


def probe(root, account, platform, expected):
    if not re.fullmatch(r'[A-Za-z0-9_-]+', account) or platform not in ('douyin', 'shipinhao'):
        raise ValueError('参数异常')
    module, folder = (sph, 'sph') if platform == 'shipinhao' else (douyin, 'douyin')
    profile = root / account / folder
    if not profile.is_dir() or profile.resolve() != root.resolve() / account / folder:
        return 'unknown', '本机未找到账号浏览器目录'
    if any(os.path.lexists(profile / lock) for lock in ('SingletonLock', 'SingletonSocket')):
        return 'busy', '后台正在使用'
    pw, context, page = module.launch_context(headless=True, profile_dir=str(profile))
    try:
        page.set_default_navigation_timeout(15000)
        reason = ''
        try:
            identity = module.read_identity(page)
            name = identity.get('nickname')
            reason = identity.get('reason', '')
        except Exception as exc:
            name = None
            reason = '后台检测超时' if type(exc).__name__ == 'TimeoutError' else '后台页面读取异常'
        if needs_login(page):
            return 'pending_qr', '平台要求重新登录，请扫码'
        if platform == 'douyin' and not name and reason:
            return 'unknown', '昵称识别失败：' + reason
        try:
            from agent.nickname import expected_nickname
            compare_names(expected_nickname(account, platform, expected), name)
        except IdentityError as exc:
            return 'unknown', str(exc)
        return 'logged_in', ''
    finally:
        try:
            context.close()
        finally:
            pw.stop()


if __name__ == '__main__':
    with contextlib.redirect_stdout(sys.stderr):
        status, remark = probe(Path(__file__).parent / 'browser_profiles', sys.argv[1], sys.argv[2], json.load(sys.stdin))
    print(json.dumps(dict(status=status, remark=remark)))
