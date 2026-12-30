"""One-shot inspection. This entry point never imports or starts the task runner."""
import contextlib
import json
import signal
import sys
import threading
import _thread
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from agent import browser_profile as profiles
from agent.nickname import IdentityReadError, inspect_account


def probe(account_id, platform, expected, clear=False, check_only=False):
    pw = context = None
    try:
        base = profiles.profile_dir(account_id, platform)
        if check_only:
            with profiles.profile_lease(base):
                profiles.ensure_available(base)
            return dict(status='available', remark='目录可用')
        if clear:
            profiles.clear_session(base)
            return dict(status='cleared', remark='已手动清除，请重新扫码')
        if not profiles.effective_profile_dir(base).is_dir():
            raise FileNotFoundError()
        from publish import douyin, sph
        module = douyin if platform == 'douyin' else sph
        pw, context, page = profiles.launch_context(True, base, existing_only=True)
        page.set_default_timeout(6000)
        status, remark = inspect_account(None, account_id, module, page,
                                         expected=expected, platform=platform)
        return dict(status=status, remark=remark)
    except profiles.ProfileBusyError as exc:
        return dict(status='busy', remark=str(exc))
    except FileNotFoundError:
        reason = '本机未找到账号浏览器目录' if not clear else '无法清除登录目录，请重试'
    except IdentityReadError as exc:
        reason = str(exc)
    except (KeyboardInterrupt, SystemExit):
        reason = '后台检测超时，已停止'
    except Exception as exc:
        reason = ('清除失败，请关闭窗口并检查权限' if clear else '后台检测失败，请检查浏览器或网络')
        reason += f'（{type(exc).__name__}）'
    finally:
        profiles.close_browser(pw, context)
    return dict(status='unknown', remark=reason, inconclusive=True)


def _terminate(*_):
    raise SystemExit(130)


if __name__ == '__main__':
    signal.signal(signal.SIGTERM, _terminate)
    # On Windows Node's hard timeout bypasses finally. Interrupt Python first.
    timer = threading.Timer(70, _thread.interrupt_main)
    timer.daemon = True
    timer.start()
    try:
        with contextlib.redirect_stdout(sys.stderr):
            params = json.load(sys.stdin)
            if sys.argv[3:] not in ([], ['--clear'], ['--check-only']):
                raise ValueError('参数错误')
            result = probe(sys.argv[1], sys.argv[2], params['expected'],
                           clear=sys.argv[3:] == ['--clear'], check_only=sys.argv[3:] == ['--check-only'])
        print(json.dumps(result))
    finally:
        timer.cancel()
