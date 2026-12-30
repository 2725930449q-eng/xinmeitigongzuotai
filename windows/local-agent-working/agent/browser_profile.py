"""One profile policy for sign-in, refresh, publishing and explicit sign-out."""
import hashlib
import os
from pathlib import Path
import re
import shutil
import socket
import subprocess
import tempfile


class ProfileBusyError(RuntimeError):
    pass


def roots():
    local = Path(__file__).resolve().parents[1] / 'browser_profiles'
    result = [local]
    if os.name == 'nt' and os.environ.get('LOCALAPPDATA'):
        result.append(Path(os.environ['LOCALAPPDATA']) / 'LiangceWorkbench' / 'browser_profiles')
    return result


def _platform(platform):
    return {'douyin': 'douyin', 'shipinhao': 'sph', 'sph': 'sph'}[platform]


def _safe(path):
    if path.is_symlink() or getattr(path, 'is_junction', lambda: False)() or path.resolve() != path.absolute():
        raise ProfileBusyError('目录存在重定向，请人工核对浏览器配置')
    return path


def profile_dir(account_id, platform):
    if not re.fullmatch(r'[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}', account_id or ''):
        raise ValueError('账号 ID 格式错误')
    return _safe(roots()[0] / account_id.lower() / _platform(platform))


def candidates(base):
    base = Path(base)
    if base.parent.parent not in roots() or base.name not in ('douyin', 'sph'):
        return [_safe(base)]
    if base != profile_dir(base.parent.name, base.name):
        raise ValueError('非账号目录')
    result = []
    names = ('sph', 'shipinhao') if base.name == 'sph' else ('douyin',)
    for root in roots():
        parent = _safe(root / base.parent.name)
        if parent.is_dir():
            for p in parent.iterdir():
                if any(p.name == n or p.name.startswith(n + '-') for n in names):
                    _safe(p)
                    if not p.is_dir():
                        raise ProfileBusyError('浏览器目录异常，请人工检查')
                    result.append(p)
    return result


def effective_profile_dir(profile):
    base = Path(profile)
    available = [p for p in candidates(base) if p.is_dir() and any(p.iterdir())]
    if base in available:
        return base
    if len(available) > 1:
        raise ProfileBusyError('存在多个浏览器目录，无法确认登录身份，请人工核对')
    return available[0] if available else base


def _alive(pid):
    if os.name != 'nt':
        try:
            os.kill(pid, 0)
        except ProcessLookupError:
            return False
        except PermissionError:
            return True
        return True
    import ctypes
    from ctypes import wintypes as w
    k = ctypes.WinDLL('kernel32', use_last_error=True)
    k.OpenProcess.argtypes = (w.DWORD, w.BOOL, w.DWORD)
    k.OpenProcess.restype = w.HANDLE
    k.WaitForSingleObject.argtypes = (w.HANDLE, w.DWORD)
    k.CloseHandle.argtypes = (w.HANDLE,)
    handle = k.OpenProcess(0x00100000, False, pid)
    if not handle:
        return ctypes.get_last_error() != 87
    try:
        return k.WaitForSingleObject(handle, 0) != 0
    finally:
        k.CloseHandle(handle)


def lock_state(profile):
    lock = Path(profile) / 'SingletonLock'
    try:
        lock.lstat()
        raw = os.readlink(lock) if lock.is_symlink() else lock.read_text(encoding='utf8').strip()
        host, _, pid = raw.rpartition('-')
        if not host or not pid.isdecimal() or not 0 < int(pid) < 2**32:
            return 'unknown'
        if host.lower() != socket.gethostname().lower():
            return 'stale'
        return 'active' if _alive(int(pid)) else 'stale'
    except FileNotFoundError:
        return 'none'
    except (OSError, ValueError):
        return 'unknown'


def profile_in_use(profile):
    if lock_state(profile) in ('active', 'unknown'):
        return True
    try:
        if os.name == 'nt':
            # Only the browser's user-data-dir flag is needed. Never log full command lines.
            query = r'''$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.Encoding]::UTF8;
            Get-CimInstance Win32_Process -Filter "Name='chrome.exe' OR Name='msedge.exe' OR Name='chromium.exe' OR Name='headless_shell.exe'" | ForEach-Object {
            if ($_.CommandLine -match '(?:^|\s)"?--user-data-dir(?:=|\s+)"?([^"\r\n]+?)(?:"|\s+--|$)') { $Matches[1] }}'''
            out = subprocess.run(['powershell.exe', '-NoProfile', '-NonInteractive', '-Command', query],
                                 creationflags=subprocess.CREATE_NO_WINDOW, capture_output=True, check=True, timeout=8)
            paths = out.stdout.decode('utf-8-sig').splitlines()
        else:
            out = subprocess.run(['ps', '-axo', 'command='], capture_output=True, check=True, timeout=5)
            paths = re.findall(r'--user-data-dir=([^\n]+?)(?=\s+--|\n|$)', out.stdout.decode())
        return any(Path(p.strip(' "')).resolve() == Path(profile).resolve() for p in paths if p.strip())
    except (OSError, ValueError, subprocess.SubprocessError):
        raise ProfileBusyError('无法确认浏览器占用状态，请稍后再试') from None


def ensure_available(profile):
    actual = effective_profile_dir(profile)
    for p in {Path(profile), actual}:
        if profile_in_use(p):
            raise ProfileBusyError('后台正在使用，请先关闭该账号的浏览器窗口')
    return actual


def profile_lease(base):
    # Cross-process, automatically released even on an abnormal exit.
    key = hashlib.sha256(os.path.normcase(str(Path(base).resolve())).encode()).hexdigest()
    folder = Path(os.environ.get('LOCALAPPDATA') or tempfile.gettempdir()) / 'LiangceWorkbench' / 'locks'
    folder.mkdir(parents=True, exist_ok=True)
    f = (folder / (key + '.lock')).open('a+b')
    try:
        if os.name == 'nt':
            import msvcrt
            f.seek(0)
            msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl
            fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
        return f
    except OSError:
        f.close()
        raise ProfileBusyError('账号正在使用，请稍后重试') from None


def launch_context(headless, profile_dir, *, existing_only=False):
    from playwright.sync_api import sync_playwright
    lease = profile_lease(profile_dir)
    pw = context = None
    try:
        actual = ensure_available(profile_dir)
        if existing_only and not actual.is_dir():
            raise FileNotFoundError('本机未找到账号浏览器目录')
        if not existing_only:
            actual.mkdir(parents=True, exist_ok=True)
        pw = sync_playwright().start()
        for channel in ('chrome', None):
            try:
                context = pw.chromium.launch_persistent_context(
                    str(actual), headless=headless, no_viewport=True, channel=channel, timeout=18000,
                    args=['--test-type', '--deny-permission-prompts', '--window-size=1920,1080',
                          '--use-fake-ui-for-media-stream'])
                break
            except Exception as exc:
                msg = str(exc).lower()
                if any(x in msg for x in ('singleton', 'already in use', 'processsingleton', '另一个会话')):
                    raise ProfileBusyError('后台正在使用，请先关闭窗口') from None
                if not channel or not any(x in msg for x in ('not found', 'doesn\'t exist', 'not installed')):
                    raise RuntimeError('浏览器启动失败，请检查 Chrome 安装及目录权限') from None
                ensure_available(profile_dir)
        context.on('close', lambda *_: lease.close())
        return pw, context, context.pages[0] if context.pages else context.new_page()
    except BaseException:
        try:
            close_browser(pw, context)
        finally:
            lease.close()
        raise


def close_browser(pw, context):
    # A Playwright persistent context owns its browser; close flushes its storage.
    for fn in (context and context.close, pw and pw.stop):
        if fn:
            try:
                fn()
            except Exception:
                pass


def clear_session(base):
    with profile_lease(base):
        targets = candidates(base)
        if any(profile_in_use(p) for p in targets):
            raise ProfileBusyError('请先关闭该账号后台窗口，再清除登录数据')
        for target in targets:
            shutil.rmtree(_safe(target))
        if candidates(base):
            raise OSError('登录目录尚未清除完成')
