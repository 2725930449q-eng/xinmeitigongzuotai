"""Read only visible account controls and the creator site's own current-user response."""
from urllib.parse import urlsplit
from agent.nickname import IdentityError, needs_login

DOUYIN = 'creator.douyin.com'
SPH = 'channels.weixin.qq.com'
HOME_URL = 'https://creator.douyin.com/creator-micro/home'
CHANNEL_URL = 'https://channels.weixin.qq.com/platform'


def same_host(page, host):
    url = urlsplit(page.url)
    return url.scheme == 'https' and url.hostname == host and url.port in (None, 443)


def verify_upload_page(page, url):
    if not same_host(page, urlsplit(url).hostname) or needs_login(page):
        raise IdentityError('上传页面身份状态已改变，请重新核验')


def _accept(names, value):
    if not isinstance(value, str):
        return
    value = value.strip()
    if not value or len(value) > 100 or any(s in value for s in (
        '\n', '\r', '…', '...', '申请认证', '账号设置', '扫码登录', '退出登录', '个人中心',
        '切换账号', '视频号ID', '视频号 ID', '已认证', '未认证', '视频号助手', '账号认证')):
        return
    names.add(value)


def _response_names(response, names):
    if not response.ok or not same_host(response, DOUYIN):
        return
    path = urlsplit(response.url).path.rstrip('/')
    if path not in ('/web/api/media/user/info', '/creator/pc/user/info'):
        return
    body = response.json()
    if not isinstance(body, dict) or str(body.get('status_code')) != '0':
        return
    if path == '/web/api/media/user/info':
        _accept(names, (body.get('user') or {}).get('nickname'))
        return
    for part in (body, body.get('data')):
        if isinstance(part, dict):
            for user in (part, part.get('user_info'), part.get('user'), part.get('userInfo')):
                if isinstance(user, dict):
                    _accept(names, user.get('nickname'))


_VISIBLE_NAMES = '''(isDouyin) => {
  const visible = el => el.getClientRects().length && getComputedStyle(el).visibility === 'visible'
    && !el.closest('[hidden],[aria-hidden=true]');
  const header = 'header,[role=banner],[class*="header" i]';
  const account = '[class*="user-info" i],[class*="userInfo" i],[class*="account-info" i],[class*="account-trigger" i]';
  const scopes = isDouyin ? [...document.querySelectorAll(`:is(${header}) :is(${account})`)] :
    [...document.querySelectorAll(`${header},${account},[class*="profile" i],[class*="account-card" i]`)];
  if (!isDouyin) {
    for (const el of document.querySelectorAll('span,div,p,label')) {
      if (el.childElementCount || !/^视频号\\s*ID\\s*[:：]?/i.test(el.textContent.trim()) || !visible(el)) continue;
      const card = el.closest('[class*="card" i],[class*="info" i]') || el.parentElement?.parentElement;
      if (card && !['BODY','HTML'].includes(card.tagName) && card.innerText.length < 350) scopes.push(card);
    }
  }
  const names = [];
  for (const scope of scopes) for (const el of scope.querySelectorAll('[class*="name" i],[data-testid="nickname"],[data-e2e="user-name"]')) {
    if (!visible(el) || el.closest('nav,li,[role=navigation],[role=menu],[role=listbox],[role=dialog],[role=menuitem],[class*="comment" i],[class*="badge" i],[class*="certif" i]')) continue;
    const button = el.closest('button,[role=button]');
    if (button && !(isDouyin && button.matches('[class*="account-trigger" i]'))) continue;
    names.push(el.innerText);
  }
  return names;
}'''


def _dom_names(page, host):
    names = set()
    for frame in page.frames:
        try:
            if same_host(frame, host):
                for value in frame.evaluate(_VISIBLE_NAMES, host == DOUYIN):
                    _accept(names, value)
        except Exception:
            continue
    return names


def douyin_identity(page):
    names = set()
    def receive(response):
        try:
            _response_names(response, names)
        except Exception:
            pass  # One aborted or non-JSON response must not discard other sources.
    page.on('response', receive)
    try:
        for _ in range(2):
            try:
                page.goto(HOME_URL, wait_until='domcontentloaded', timeout=11000)
            except Exception:
                pass
            for _ in range(6):
                page.wait_for_timeout(700)
                if needs_login(page):
                    return '', '平台要求重新登录'
                if same_host(page, DOUYIN):
                    names.update(_dom_names(page, DOUYIN))
            if len(names) > 1:
                return '', '检测到多个昵称，结果冲突'
            if names and same_host(page, DOUYIN) and urlsplit(page.url).path.rstrip('/') == '/creator-micro/home':
                return next(iter(names)), ''
        return '', '创作者首页未识别到唯一昵称'
    finally:
        page.remove_listener('response', receive)


def sph_identity(page):
    if not same_host(page, SPH):
        page.goto(CHANNEL_URL, wait_until='domcontentloaded', timeout=15000)
    last = None
    for _ in range(12):
        page.wait_for_timeout(650)
        if not same_host(page, SPH) or needs_login(page):
            return '', '未进入视频号后台'
        names = _dom_names(page, SPH)
        if len(names) > 1:
            return '', '检测到多个昵称，结果冲突'
        name = next(iter(names), None)
        if name and name == last:
            return name, ''
        last = name
    return '', '视频号后台未识别到稳定昵称'
