"""离线回归：浏览器使用临时上下文，全部页面请求由测试拦截。"""
import unittest
from unittest.mock import Mock, patch
from playwright.sync_api import sync_playwright
from agent.nickname import IdentityError, inspect_account, require_match
from publish import sph, douyin


class Tests(unittest.TestCase):
    def setUp(self):
        self.client = Mock()
        self.client._request.return_value = {'account': {'accountName': ' 测试A&1 '}}

    def test_douyin_exception(self):
        key = 'demo-only-account'
        name = '示例讲师AI落地社'
        self.client._request.return_value = {'account': {'accountName': name}}
        require_match(self.client, key, '示例科技', 'douyin')
        require_match(self.client, key, name, 'sph')
        for account, platform, actual in [(key,'sph','示例科技'), ('other','douyin','示例科技'), (key,'douyin',name), (key,'douyin','')]:
            with self.assertRaises(IdentityError):
                require_match(self.client, account, actual, platform)

    def test_refresh(self):
        from tempfile import TemporaryDirectory
        from pathlib import Path
        from refresh_login import probe
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            for module, platform, folder in [(sph, 'shipinhao', 'sph'), (douyin, 'douyin', 'douyin')]:
                path = root / 'test' / folder
                with patch.object(module, 'launch_context') as launch, patch.object(module, 'read_identity') as read:
                    def run():
                        return probe(root, 'test', platform, '账号A')[0]
                    self.assertEqual(run(), 'unknown')
                    self.assertFalse(path.exists())
                    path.mkdir(parents=True)
                    pw, ctx, page = Mock(), Mock(), Mock()
                    launch.return_value = pw, ctx, page
                    page.url = 'https://example.test/'
                    page.get_by_text.return_value.first.is_visible.return_value = False
                    for name, result in [(' 账号A ', 'logged_in'), ('账号', 'unknown'), ('', 'unknown')]:
                        read.return_value = {'nickname': name}
                        self.assertEqual(run(), result)
                    if platform == 'douyin':
                        read.return_value = {'nickname': '', 'reason': '检测到多个昵称，结果冲突'}
                        self.assertIn('冲突', probe(root, 'test', platform, '账号A')[1])
                        read.side_effect = TimeoutError('private')
                        self.assertEqual(probe(root, 'test', platform, '账号A'), ('unknown', '昵称识别失败：后台检测超时'))
                        read.side_effect = None
                    page.url += 'login'
                    self.assertEqual(run(), 'pending_qr')
                    expected_calls = 6 if platform == 'douyin' else 4
                    self.assertEqual(ctx.close.call_count, expected_calls)
                    (path / 'SingletonLock').touch()
                    self.assertEqual(run(), 'busy')
                    self.assertEqual(launch.call_count, expected_calls)

    def test_exact(self):
        require_match(self.client, 'a', '测试A&1 ')
        for name in ('测试A', '测试A&12', '测试a&1', '', '测试 A&1'):
            with self.assertRaises(IdentityError):
                require_match(self.client, 'a', name)

    def test_status(self):
        page, module = Mock(), Mock()
        page.url = sph.PLATFORM_URL
        page.get_by_text.return_value.first.is_visible.return_value = False
        for name, status in [('测试A&1', 'logged_in'), ('错误', 'unknown'), ('', 'unknown')]:
            module.read_identity.return_value = {'nickname': name, 'sph_id': 'ignored'}
            self.assertEqual(inspect_account(self.client, 'a', module, page)[0], status)
        page.url += '/login'
        self.assertEqual(inspect_account(self.client, 'a', module, page)[0], 'pending_qr')

    def test_no_upload(self):
        for module in (sph, douyin):
            for name in ('错误', ''):
                for schedule in (None, '2030-01-01 10:00'):
                    with patch.object(module, 'launch_context', return_value=(Mock(), Mock(), Mock())), patch.object(module, 'ensure_login'), patch.object(module, 'read_identity', return_value={'nickname': name}), patch.object(module, 'upload_video') as upload:
                        with self.assertRaises(IdentityError):
                            module.run('fake', 'demo', scheduled_at=schedule, on_login=lambda x: require_match(self.client, 'a', x))
                        upload.assert_not_called()

    def test_publish_guard_reason(self):
        from agent.nickname import check_before_upload
        callback = Mock()
        with patch('agent.nickname.needs_login', return_value=False):
            with self.assertRaisesRegex(IdentityError, '结果冲突'):
                check_before_upload(Mock(), lambda _: {'nickname':'', 'reason':'结果冲突'}, callback, None)
            callback.assert_not_called()

    def test_creator_profile(self):
        page = Mock(url=douyin.MANAGE_URL)
        page.locator.return_value.all.return_value = []
        def load(*args, **kwargs):
            for path, data in [('/creator/pc/user/info/', {'status_code': 0}), ('/web/api/creator/center/user/relation_account', {'user': {'nickname': '其他'}}), ('/web/api/media/user/info/', {'user': {'nickname': '当前账号'}})]:
                response = Mock(url='https://creator.douyin.com' + path, ok=True)
                response.json.return_value = data
                page.on.call_args.args[1](response)
        page.goto.side_effect = load
        self.assertEqual(douyin.read_identity(page)['nickname'], '当前账号')

    def test_douyin_sources(self):
        for payload, visible, expected in [
            ({'user_info': {'nickname':'甲'}}, [], '甲'),
            ({'data': {'userInfo': {'nickName':'乙'}}}, [], '乙'),
            ({}, [' 丙 '], '丙'), ({}, ['申请认证'], ''),
            ({'user': {'nickname':'甲'}}, ['乙'], ''),
            ({}, ['甲', '乙'], ''), ({}, [], ''),
            ({'status_code':1, 'nickname':'甲'}, [], '')]:
            page = Mock(url=douyin.MANAGE_URL)
            response = Mock(url='https://creator.douyin.com/creator/pc/user/info/', ok=True)
            response.json.return_value = payload
            page.goto.side_effect = lambda *a, **kw: page.on.call_args.args[1](response)
            nodes = [Mock() for _ in visible]
            for node, text in zip(nodes, visible):
                node.inner_text.return_value = text
                node.evaluate.return_value = True
            page.locator.return_value.all.return_value = nodes
            result = douyin.read_identity(page)
            self.assertEqual(result['nickname'], expected)
            if not expected:
                self.assertTrue(result.get('reason'))
            if len(visible) > 1:
                self.assertIn('冲突', result['reason'])
            page.remove_listener.assert_called_once()

    def test_simulated_pages(self):
        with sync_playwright() as pw:
            browser = pw.chromium.launch(channel='chrome', headless=True)
            page = browser.new_page(service_workers='block')
            def respond(route):
                if '/creator/pc/user/info' in route.request.url:
                    route.fulfill(json={'user_info': {'nickname': '测试A&1'}})
                else:
                    route.fulfill(content_type='text/html; charset=utf-8', body=html)
            page.route('**/*', respond)
            html = '<div class="user-info"><span class="nickname">测试A&amp;1</span><button>申请认证</button><div>视频号ID:sph123456</div></div>'
            self.assertEqual(sph.read_identity(page)['nickname'], '测试A&1')
            html = '<header><span class="nickname">测试A&amp;1</span></header>'
            self.assertEqual(sph.read_identity(page)['nickname'], '测试A&1')
            html = '<header><span class="nickname">申请认证</span></header>'
            self.assertEqual(sph.read_identity(page)['nickname'], '')
            html = '<script>fetch("/creator/pc/user/info/")</script>'
            self.assertEqual(douyin.read_identity(page)['nickname'], '测试A&1')
            browser.close()


if __name__ == '__main__':
    unittest.main()
