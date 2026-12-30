"""Only a single, verified platform nickname can authorize an upload."""
import re
from urllib.parse import urlsplit


class IdentityError(RuntimeError):
    """A blocked identity check is never a retryable publishing failure."""


class IdentityReadError(IdentityError):
    """No conclusion: do not replace an existing login record."""


# (account id, platform) -> (confirmed original profile name, platform nickname).
# No machine-specific aliases are enabled by default.
_CROSS_PLATFORM_OVERRIDES = {}


def _name(value):
    return value.strip() if isinstance(value, str) else ''


def expected_nickname(account_id, platform, original):
    name = _name(original)
    key = (account_id, 'shipinhao' if platform == 'sph' else platform)
    override = _CROSS_PLATFORM_OVERRIDES.get(key)
    if name and override and name == override[0]:
        return _name(override[1])
    return name


def compare_names(expected, actual):
    expected, actual = _name(expected), _name(actual)
    if not expected:
        raise IdentityReadError('档案昵称为空，请先补全账号档案')
    if not actual:
        raise IdentityReadError('昵称识别失败：未读到当前账号昵称')
    if expected != actual:
        raise IdentityError(f'昵称不一致：当前「{actual}」，档案预期「{expected}」。请核对账号后重新扫码')
    return actual


def require_match(client, account_id, actual, platform):
    if not isinstance(account_id, str) or not re.fullmatch(r'[a-zA-Z0-9_-]+', account_id):
        raise IdentityReadError('缺少有效账号档案，已阻止上传')
    try:
        detail = client._request('GET', f'/api/review-accounts/{account_id}')
        account = detail['account']
        if account.get('id', account_id) != account_id:
            raise ValueError('wrong account')
        name = account['accountName']
    except Exception as exc:
        raise IdentityReadError('无法读取匹配的账号档案，请检查工作台连接和档案') from exc
    return compare_names(expected_nickname(account_id, platform, name), actual)


_LOGIN_TEXT = re.compile(r'^(扫码登录|登录已过期|登录视频号助手|验证码登录|二维码已失效|请重新登录|请先登录|请使用微信扫一扫|微信扫一扫)$')


def needs_login(page):
    url = urlsplit(page.url)
    if url.hostname == 'passport.douyin.com' or '/login' in url.path.lower() or '/login' in url.fragment.lower():
        return True
    for frame in (getattr(page, 'frames', None) or [page]):
        try:
            if urlsplit(frame.url).hostname != url.hostname:
                continue
            if any(el.is_visible() for el in frame.get_by_text(_LOGIN_TEXT).all()):
                return True
        except Exception:
            # A detached iframe cannot certify a login; the reader must still
            # supply a unique, same-origin nickname to pass.
            continue
    return False


def _read(page, reader):
    try:
        value = reader(page)
        if isinstance(value, dict):  # Legacy adapters: never substitute an ID.
            value = value.get('nickname'), value.get('reason')
        if not isinstance(value, tuple) or len(value) != 2:
            raise ValueError('invalid identity result')
        return _name(value[0]), _name(value[1])
    except IdentityError:
        raise
    except Exception as exc:
        raise IdentityReadError('昵称识别失败：页面暂时不可用，请重试') from exc


def check_before_upload(page, read_identity, on_login, should_abort=None):
    if not callable(on_login):
        raise IdentityError('缺少身份核验回调，禁止上传')
    def guard():
        if should_abort and should_abort():
            raise IdentityError('任务已取消，禁止上传')
        if needs_login(page):
            raise IdentityError('平台要求重新登录，禁止上传')
    try:
        guard()
        name, reason = _read(page, read_identity)
        guard()
        if not name:
            raise IdentityReadError('昵称识别失败：' + (reason or '未读到当前账号昵称'))
        if on_login(name) is False:
            raise IdentityError('档案核验未通过，禁止上传')
        guard()
        return name
    except IdentityError:
        raise
    except Exception as exc:
        raise IdentityReadError('上传前核验异常，已阻止上传') from exc


def inspect_account(client, account_id, module, page, expected=None, platform=None):
    platform = platform or ('douyin' if module.__name__.endswith('douyin') else 'shipinhao')
    pending = ('pending_qr', '平台要求重新登录，请扫码')
    if needs_login(page):
        return pending
    actual, reason = _read(page, module.read_identity)
    if needs_login(page):
        return pending
    if not actual:
        raise IdentityReadError('昵称识别失败：' + (reason or '未读到当前账号昵称'))
    try:
        if expected is None:
            require_match(client, account_id, actual, platform)
        else:
            compare_names(expected_nickname(account_id, platform, expected), actual)
    except IdentityReadError:
        raise
    except IdentityError as exc:
        return 'unknown', str(exc)
    return 'logged_in', f'已核验昵称：{actual}'
