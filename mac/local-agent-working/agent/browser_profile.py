"""Mac 账号目录：统一路径、互斥启动、显式清除。绝不手动解除 Chromium 锁。"""
import os
import re
import socket
import stat
import subprocess
import sys
from contextlib import ExitStack, contextmanager
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / 'browser_profiles'


class ProfileBusyError(RuntimeError):
    pass


def roots(root):
    root = Path(root)
    yield root
    # 仅正式安装可识别历史系统目录，开发副本不得跨界。
    if sys.platform == 'darwin' and root == Path.home() / '良策新媒体工作台/local-agent-working/browser_profiles':
        yield Path.home() / 'Library/Application Support/LiangceWorkbench/browser_profiles'


def candidates(base):
    base = Path(base)
    account = base.parent.name
    if not re.fullmatch(r'[A-Za-z0-9_-]+', account) or base.name not in ('sph', 'douyin'):
        raise ValueError('账号目录参数无效')
    aliases = ('sph', 'shipinhao') if base.name == 'sph' else ('douyin',)
    result = []
    for root in roots(base.parent.parent):
        parent = root / account
        if parent.resolve() != root.parent.resolve() / root.name / account or parent.is_symlink() or root.is_symlink():
            raise ValueError('账号目录异常')
        if not parent.exists():
            continue
        for path in sorted(parent.iterdir()):
            if not any(path.name == a or path.name.startswith(a + '-') for a in aliases):
                continue
            if path.is_symlink() or not path.is_dir():
                raise ValueError('账号目录异常')
            if path.name not in aliases:
                # 仅识别实际浏览器目录，不碰同名前缀的备份及其他文件夹。
                if not (path / 'Local State').is_file() or not (path / 'Default').is_dir():
                    continue
                if re.search(r'backup|bak|copy|old|备份|副本', path.name, re.I):
                    continue
            result.append(path)
    return result


def effective_profile_dir(base):
    base = Path(base)
    if base.name not in ('sph', 'douyin') or base.parent.parent.name == '_temp':
        return base
    if base.parent.name == '_temp':
        raise ValueError('非法账号目录')
    paths = candidates(base)
    if base in paths and ((base / 'Local State').exists() or len(paths) == 1):
        return base
    others = [p for p in paths if p != base]
    if len(others) > 1:
        raise ProfileBusyError('存在多个候选目录，请核对账号目录')
    return others[0] if others else base


def lock_state(profile):
    lock = Path(profile) / 'SingletonLock'
    try:
        raw = os.readlink(lock)
    except FileNotFoundError:
        return 'none'
    except OSError:
        return 'unknown'
    host, _, tail = raw.rpartition('-')
    if not host or not re.fullmatch(r'[1-9][0-9]{0,9}', tail) or host != socket.gethostname():
        return 'unknown'
    try:
        os.kill(int(tail), 0)
    except ProcessLookupError:
        return 'stale'
    except PermissionError:
        return 'active'
    except (OverflowError, OSError):
        return 'unknown'
    return 'active'


def profile_in_use(profile):
    if lock_state(profile) in ('active', 'unknown'):
        return True
    # 软链本身残留不代表活跃；只有仍存在的 socket 才作为额外占用信号。
    try:
        return stat.S_ISSOCK((Path(profile) / 'SingletonSocket').stat().st_mode)
    except FileNotFoundError:
        return False
    except OSError:
        return True


@contextmanager
def reserve(path):
    """在 Chromium 建锁之前就互斥；进程退出由系统释放，不写入用户目录。"""
    path = Path(path)
    with ExitStack() as stack:
        if os.name == 'posix':
            import fcntl
            fd = os.open(path, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
            stack.callback(os.close, fd)
            try:
                fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError as exc:
                raise ProfileBusyError('后台正在使用') from exc
            if not os.path.samestat(os.fstat(fd), path.stat()):
                raise ProfileBusyError('目录已变更')
        if profile_in_use(path):
            raise ProfileBusyError('后台正在使用')
        yield


def launch(factory, once, base, headless, existing_only=False):
    path = effective_profile_dir(base)
    if path != Path(base) and profile_in_use(base):
        raise ProfileBusyError('后台正在使用')
    if not existing_only:
        path.mkdir(parents=True, exist_ok=True)
    stack = ExitStack()
    try:
        stack.enter_context(reserve(path))
        pw = factory().start()
        stop = pw.stop
        def release():
            try:
                stop()
            finally:
                stack.close()
        pw.stop = release
        try:
            for channel in ('chrome', None):
                try:
                    context = once(pw, path, headless, channel)
                    break
                except ProfileBusyError:
                    raise
                except Exception as exc:
                    if profile_in_use(path) or any(k in str(exc).lower() for k in ('processsingleton', 'singletonlock', 'profile in use', 'already in use')):
                        raise ProfileBusyError('后台正在使用') from exc
                    if channel is None:
                        raise RuntimeError('浏览器启动失败，请检查浏览器安装和目录权限') from exc
            try:
                page = context.pages[0] if context.pages else context.new_page()
            except BaseException:
                context.close()
                raise
            return pw, context, page
        except BaseException:
            pw.stop()
            raise
    except BaseException:
        stack.close()
        raise


def _trash(path):
    if sys.platform != 'darwin':
        raise OSError('仅适用于 Mac 版')
    # 用户明确确认后由系统移入废纸篓。不拼接路径、不强杀、不递归永久删除。
    script = '''function run(argv) {
      ObjC.import('Foundation');
      const url = $.NSURL.fileURLWithPath(argv[0]);
      if (!$.NSFileManager.defaultManager.trashItemAtURLResultingItemURLError(url, null, null)) throw Error('trash failed');
    }'''
    subprocess.run(['/usr/bin/osascript', '-l', 'JavaScript', '-e', script, str(path)],
                   check=True, capture_output=True, timeout=15)


def clear_confirmed(base):
    paths = candidates(base)
    with ExitStack() as stack:
        for path in paths:
            stack.enter_context(reserve(path))
        for path in paths:
            if path.is_symlink() or profile_in_use(path):
                raise ProfileBusyError('目录占用或已变更')
            _trash(path)
        if candidates(base):
            raise OSError('目录未全部清除')


if __name__ == '__main__':
    # 仅由服务端已确认的清除操作调用，根路径不接受外部输入。
    if len(sys.argv) != 4 or sys.argv[1] != '--clear-confirmed' or not re.fullmatch(r'[0-9a-fA-F-]{8,64}', sys.argv[2]) or sys.argv[3] not in ('douyin', 'shipinhao'):
        sys.exit(2)
    try:
        clear_confirmed(ROOT / sys.argv[2] / ('sph' if sys.argv[3] == 'shipinhao' else 'douyin'))
    except ProfileBusyError:
        sys.exit(3)
    except Exception:
        sys.exit(4)
    print('cleared')
