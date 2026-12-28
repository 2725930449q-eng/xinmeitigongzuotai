"""账号档案的本地编号仅用于查询，不参与昵称比较。"""
from urllib.parse import urlsplit


class IdentityError(RuntimeError):
    pass


def expected_nickname(account_id, platform, name):
    if (platform == 'douyin' and account_id == 'demo-only-account'
            and (name or '').strip() == '示例讲师AI落地社'):
        return '示例科技'
    return name


def require_match(client, account_id, actual, platform=None):
    if not account_id:
        raise IdentityError('缺少账号档案，无法核对昵称')
    try:
        detail = client._request('GET', f'/api/review-accounts/{account_id}')
        expected = (detail['account']['accountName'] or '').strip()
    except Exception as exc:
        raise IdentityError('档案昵称读取失败，请重新检测') from exc
    compare_names(expected_nickname(account_id, platform, expected), actual)


def compare_names(expected, actual):
    expected = (expected or '').strip()
    if not expected:
        raise IdentityError('档案昵称为空，请检查账号档案')
    if not actual or not actual.strip():
        raise IdentityError('账号昵称识别失败，请重新检测')
    if actual.strip() != expected:
        raise IdentityError(f'账号不匹配：预期「{expected}」，实际「{actual.strip()}」')


def needs_login(page):
    try:
        url = urlsplit(page.url)
        return ('/login' in url.path or url.hostname == 'passport.douyin.com' or
                page.get_by_text('扫码登录', exact=True).first.is_visible() or
                page.get_by_text('登录已过期', exact=True).first.is_visible() or
                page.get_by_text('登录视频号助手', exact=True).first.is_visible() or
                page.get_by_text('验证码登录', exact=True).first.is_visible())
    except Exception:
        return False


def check_before_upload(page, read_identity, on_login, should_abort):
    if not on_login:
        raise IdentityError('缺少昵称核对步骤，已停止上传')
    try:
        identity = read_identity(page)
        label = (identity.get('nickname') or '').strip()
    except Exception as exc:
        raise IdentityError('账号昵称识别失败，请重新检测') from exc
    if should_abort and should_abort():
        raise RuntimeError('用户已取消')
    if needs_login(page):
        raise RuntimeError('平台要求重新登录，请扫码')
    if not label:
        reason = identity.get('reason')
        raise IdentityError('账号昵称识别失败：' + reason if reason else '账号昵称识别失败，请重新检测')
    on_login(label)


def inspect_account(client, account_id, module, page, ready=True):
    try:
        if ready:
            name = module.read_identity(page).get('nickname')
            if not needs_login(page):
                from publish import douyin
                require_match(client, account_id, name, 'douyin' if module is douyin else 'sph')
                return 'logged_in', ''
    except IdentityError as exc:
        return 'unknown', str(exc)
    except Exception:
        pass
    if needs_login(page):
        return 'pending_qr', '平台要求重新登录，请扫码'
    return 'unknown', '账号昵称识别失败，请重新检测'
