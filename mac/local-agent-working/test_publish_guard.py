"""离线测试：临时目录、虚拟档案、拦截页面，禁止真实上传。"""
import contextlib
import io
import os
import socket
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch
from playwright.sync_api import sync_playwright
from agent import browser_profile as bp, runner, nickname
from publish import douyin, sph
import refresh_login as refresh
import local_agent


class Guard(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.base = self.root / 'demo' / 'sph'
        self.base.mkdir(parents=True)
        self.lock = self.base / 'SingletonLock'

    def test_active_never_removed_or_retried(self):
        self.lock.symlink_to(f'{socket.gethostname()}-{os.getpid()}')
        with patch.object(sph, '_launch_once') as start:
            self.assertEqual(refresh.probe(self.root, 'demo', 'shipinhao', 'A')[0], 'busy')
            with self.assertRaises(bp.ProfileBusyError):
                sph.launch_context(profile_dir=str(self.base))
            start.assert_not_called()
        self.assertTrue(self.lock.is_symlink())

    def test_stale_can_probe(self):
        self.lock.symlink_to(f'{socket.gethostname()}-99999999')
        (self.base / 'SingletonSocket').symlink_to(self.root / 'gone')
        with patch.object(sph, 'launch_context', side_effect=ValueError('private')) as launch:
            status, detail = refresh.probe(self.root, 'demo', 'shipinhao', 'A')
            self.assertEqual(status, 'error')
            self.assertNotIn('private', detail)
            launch.assert_called_once()
        self.assertTrue(self.lock.is_symlink())

    def test_unrecognised_lock_stays(self):
        self.lock.symlink_to('malformed')
        self.assertTrue(bp.profile_in_use(self.base))
        self.assertTrue(self.lock.is_symlink())

    def test_double_open_before_browser_lock(self):
        with bp.reserve(self.base):
            with self.assertRaises(bp.ProfileBusyError):
                with bp.reserve(self.base):
                    self.fail('重复打开')
        with bp.reserve(self.base):
            pass

    def test_busy_never_falls_back(self):
        factory, once = Mock(), Mock(side_effect=bp.ProfileBusyError('busy'))
        with self.assertRaises(bp.ProfileBusyError):
            bp.launch(factory, once, self.base, True)
        once.assert_called_once()
        with bp.reserve(self.base):
            pass

    def test_legacy_only_and_ambiguous(self):
        for suffix in ('-a', '-b'):
            path = self.base.with_name('douyin' + suffix)
            (path / 'Default').mkdir(parents=True)
            (path / 'Local State').touch()
            if suffix == '-a':
                self.assertEqual(bp.effective_profile_dir(self.base.with_name('douyin')), path)
        with self.assertRaises(bp.ProfileBusyError):
            bp.effective_profile_dir(self.base.with_name('douyin'))

    def test_clear_exact_scope(self):
        alternate = self.root / 'alternate'
        legacy = alternate / 'demo' / 'shipinhao'
        legacy.mkdir(parents=True)
        other = self.base.with_name('douyin')
        other.mkdir()
        backup = self.base.with_name('sph-backup')
        backup.mkdir()
        with patch.object(bp, 'roots', return_value=[self.root, alternate]), patch.object(bp, '_trash', side_effect=lambda p: p.rename(p.with_name('gone'))) as trash:
            bp.clear_confirmed(self.base)
            self.assertEqual(trash.call_count, 2)
        self.assertTrue(other.exists() and backup.exists())

    def test_clear_refuses_busy_and_partial(self):
        with bp.reserve(self.base), patch.object(bp, '_trash') as trash:
            with self.assertRaises(bp.ProfileBusyError):
                bp.clear_confirmed(self.base)
            trash.assert_not_called()
        with patch.object(bp, '_trash'):
            with self.assertRaises(OSError):
                bp.clear_confirmed(self.base)

    def test_reject_symlink(self):
        self.base.with_name('shipinhao').symlink_to(self.root)
        with self.assertRaises(ValueError):
            bp.candidates(self.base)

    def test_sigterm_releases_resources(self):
        pw, ctx, page = Mock(), Mock(), Mock()
        with patch.object(sph, 'launch_context', return_value=(pw, ctx, page)), patch.object(sph, 'read_identity', side_effect=lambda _: refresh._on_sigterm(None, None)):
            with self.assertRaises(SystemExit):
                refresh.probe(self.root, 'demo', 'shipinhao', 'A')
        ctx.close.assert_called_once()
        pw.stop.assert_called_once()

    def test_detached_frame_isolated(self):
        a, b, foreign = Mock(url=sph.PLATFORM_URL), Mock(url=sph.PLATFORM_URL), Mock(url='https://example.test')
        a.evaluate.side_effect = RuntimeError()
        b.evaluate.return_value = '视频管理'
        self.assertEqual(local_agent._same_host_text(Mock(frames=[a, foreign, b]), 'channels.weixin.qq.com'), '视频管理')
        foreign.evaluate.assert_not_called()

    def test_new_header_and_broken_json(self):
        with sync_playwright() as pw:
            browser = pw.chromium.launch(channel='chrome', headless=True)
            page = browser.new_page(service_workers='block')
            html = '''<div class="header-a"><button class="account-trigger-x"><span class="name-y">甲</span></button>
            <div role="menu"><div class="user-info"><span class="nickname">乙</span></div></div></div>
            <article class="comment"><span class="name-y">丙</span></article><script>fetch('/web/api/media/user/info/')</script>'''
            def respond(route):
                if route.request.url == douyin.HOME_URL:
                    route.fulfill(content_type='text/html; charset=utf-8', body=html)
                else:
                    route.fulfill(content_type='application/json', body='not-json')
            page.route('**/*', respond)
            self.assertEqual(douyin.read_identity(page)['nickname'], '甲')
            self.assertEqual(page.url, douyin.HOME_URL)
            page.evaluate("document.documentElement.appendChild(document.createElement('body'))")
            self.assertIn('甲', local_agent._same_host_text(page, 'creator.douyin.com'))
            browser.close()

    def test_guard_missing_cancel_and_no_archive(self):
        with self.assertRaises(nickname.IdentityError):
            nickname.check_before_upload(Mock(), Mock(), None, None)
        callback = Mock()
        with self.assertRaisesRegex(RuntimeError, '取消'):
            nickname.check_before_upload(Mock(), lambda _: {'nickname': 'A'}, callback, lambda: True)
        callback.assert_not_called()
        with self.assertRaises(nickname.IdentityError):
            nickname.require_match(Mock(), None, 'A')

    def test_successful_guard_calls_once(self):
        callback = Mock()
        with patch.object(nickname, 'needs_login', return_value=False):
            nickname.check_before_upload(Mock(), lambda _: {'nickname': ' 甲 '}, callback, None)
        callback.assert_called_once_with('甲')

    def test_missing_account_is_not_guest(self):
        def simulated(**kwargs):
            kwargs['on_login']('甲')
        with patch.object(runner, 'task_store') as store, patch.object(runner, 'CloudClient'), patch.object(runner, '_report_cloud'), patch.object(runner, '_log'), patch.object(douyin, 'run', side_effect=simulated), contextlib.redirect_stderr(io.StringIO()):
            res = runner.execute_task({'id':'fake', 'platform':'douyin', 'profile_dir':'unrelated_temp/fake/douyin', 'video_path':'unused'})
            self.assertEqual(res['status'], 'failed')
            store.mark_failed.assert_called_once()

    def test_guest_only_records_visible_name(self):
        def simulated(**kwargs):
            kwargs['on_login']('演示昵称')
        with patch.object(runner, 'task_store'), patch.object(runner, '_cleanup_temp_profile'), patch.object(runner, '_report_cloud') as report, patch.object(runner, '_log'), patch.object(douyin, 'run', side_effect=simulated):
            res = runner.execute_task({'id':'fake', 'platform':'douyin', 'profile_dir':str(bp.ROOT / '_temp/fake/douyin'), 'video_path':'unused'})
            self.assertEqual(res['status'], 'success')
            self.assertEqual(report.call_args.kwargs['result']['guestLabel'], '演示昵称')

    def test_blocking_not_retry(self):
        for exc in (bp.ProfileBusyError('timeout 登录'), nickname.IdentityError('timeout 登录')):
            with patch.object(runner, 'task_store') as store, patch.object(runner, '_report_cloud'), patch.object(runner, '_log'), patch.object(douyin, 'run', side_effect=exc), contextlib.redirect_stderr(io.StringIO()):
                result = runner.execute_task({'id':'fake', 'platform':'douyin', 'video_path':'unused'})
                self.assertFalse(result['waiting_login'])
                store.requeue.assert_not_called()
                store.mark_failed.assert_called_once()
