"""Offline regression: run with python -B -m unittest test_identity. No real accounts."""
import contextlib
import io
import os
from pathlib import Path
import socket
import tempfile
import unittest
from unittest.mock import Mock, patch
from types import SimpleNamespace as NS
from agent import browser_profile as bp, nickname as nick, platform_identity as pi, runner
from publish import douyin, sph
import local_agent as app
import refresh_login

ID = '11111111-1111-4111-8111-111111111111'
PAGE = NS(url=pi.HOME_URL, frames=[])


class Guard(unittest.TestCase):
    def test_equal(self):
        self.assertEqual(nick.compare_names(' 甲 ', '甲'), '甲')

    def test_substrings(self):
        for a, b in [('甲', '甲乙'), ('甲乙', '甲'), ('甲', ''), ('', '甲'), ('', '')]:
            with self.assertRaises(nick.IdentityError): nick.compare_names(a,b)

    def test_scoped_override(self):
        self.assertFalse(nick._CROSS_PLATFORM_OVERRIDES)
        with patch.dict(nick._CROSS_PLATFORM_OVERRIDES, {(ID, 'douyin'):('甲','乙')}):
            self.assertEqual(nick.expected_nickname(ID,'douyin','甲'), '乙')
            self.assertEqual(nick.expected_nickname(ID,'sph','甲'), '甲')
            self.assertEqual(nick.expected_nickname(ID,'douyin','丙'), '丙')

    def test_read_error(self):
        with self.assertRaises(nick.IdentityReadError): nick.require_match(Mock(_request=Mock(side_effect=TimeoutError)),ID,'甲','sph')

    def test_no_callback(self):
        with self.assertRaises(nick.IdentityError): nick.check_before_upload(PAGE,Mock(),None)

    def test_cancel(self):
        read=Mock()
        with self.assertRaises(nick.IdentityError): nick.check_before_upload(PAGE,read,Mock(),lambda:True)
        read.assert_not_called()

    def test_id_not_nickname(self):
        with self.assertRaises(nick.IdentityError): nick.check_before_upload(PAGE,lambda _: {'sph_id':'abc'}, Mock())

    def test_callback_once(self):
        cb=Mock()
        nick.check_before_upload(PAGE,lambda _: ('测试', ''),cb)
        cb.assert_called_once_with('测试')

    def test_login_url(self):
        for u in ('https://passport.douyin.com/',pi.CHANNEL_URL+'/login'):
            self.assertTrue(nick.needs_login(NS(url=u)))

    def test_gate_before_upload(self):
        for m in (douyin,sph):
            with patch.object(m,'launch_context',return_value=(Mock(),Mock(),PAGE)), patch.object(m,'ensure_login'), patch.object(m,'read_identity',return_value=('别的账号','')),patch.object(m,'upload_video') as upload:
                with self.assertRaises(nick.IdentityError):
                    m.run('none','offline',on_login=lambda n:nick.compare_names('原账号',n))
                upload.assert_not_called()

    def test_no_requeue(self):
        for exc in [nick.IdentityError('登录超时 net::ERR_CONNECTION'),bp.ProfileBusyError('登录超时')]:
            with patch.object(douyin,'run',side_effect=exc),patch.object(runner,'task_store') as store,contextlib.redirect_stderr(io.StringIO()):
                result=runner.execute_task({'id':'x','platform':'douyin','video_path':'offline'})
                self.assertFalse(result['waiting_login']);store.requeue.assert_not_called()

    def test_non_guest_missing_id(self):
        with patch.object(douyin,'run',side_effect=lambda **kw:kw['on_login']('甲')),patch.object(runner,'task_store'),contextlib.redirect_stderr(io.StringIO()):
            self.assertEqual(runner.execute_task({'id':'x','platform':'douyin','video_path':'offline'})['status'],'failed')

    def test_guest(self):
        d=Path(runner.__file__).resolve().parents[1]/'browser_profiles'/'_temp'/'task'/'douyin'
        self.assertTrue(runner._guest_profile(d,'task','douyin'))
        self.assertFalse(runner._guest_profile(d,'other','douyin'))
        self.assertFalse(runner._guest_profile(str(d).replace('_temp','abc_temp'),'task','douyin'))

    def test_new_tab(self):
        tab=Mock(url=pi.CHANNEL_URL);tab.is_closed.return_value=False
        tab.frames=[Mock(url=pi.CHANNEL_URL,evaluate=Mock(side_effect=RuntimeError)),Mock(url=pi.CHANNEL_URL,evaluate=Mock(return_value='视频管理'))]
        client=Mock()
        with patch.object(app,'inspect_account',return_value=('logged_in','ok')):
            app._watch_login(NS(pages=[Mock(url='https://other.example'),tab]),client,ID,'sph',sph,False)
        client.report_login.assert_called_once_with('shipinhao','logged_in',account_id=ID,remark='ok')


class Profiles(unittest.TestCase):
    def setUp(self):
        temp=tempfile.TemporaryDirectory();self.addCleanup(temp.cleanup)
        self.roots=[Path(temp.name).resolve()/n for n in ('local','system')]
        p=patch.object(bp,'roots',return_value=self.roots);p.start();self.addCleanup(p.stop)
        self.base=bp.profile_dir(ID,'shipinhao');self.assertEqual(self.base.name,'sph')

    def test_missing(self):
        r=refresh_login.probe(ID,'shipinhao','甲');self.assertTrue(r['inconclusive']);self.assertFalse(self.base.exists())

    def test_suffix(self):
        d=self.roots[1]/ID/'sph-old';d.mkdir(parents=True);(d/'fixture').touch()
        self.assertEqual(bp.effective_profile_dir(self.base),d)

    def test_ambiguous(self):
        for p in ['sph-1','sph-2']:
            d=self.base.parent/p;d.mkdir(parents=True);(d/'fixture').touch()
        with self.assertRaises(bp.ProfileBusyError): bp.effective_profile_dir(self.base)

    def test_active_lock(self):
        self.base.mkdir(parents=True);lock=self.base/'SingletonLock';lock.write_text(f'{socket.gethostname()}-{os.getpid()}')
        self.assertEqual(bp.lock_state(self.base),'active')
        self.assertEqual(refresh_login.probe(ID,'shipinhao','甲')['status'],'busy')
        self.assertEqual(refresh_login.probe(ID,'shipinhao','甲',True)['status'],'busy');self.assertTrue(lock.exists())

    def test_stale_symlink(self):
        self.base.mkdir(parents=True);lock=self.base/'SingletonLock';lock.touch()
        with patch.object(Path,'is_symlink',return_value=True),patch.object(os,'readlink',return_value=f'{socket.gethostname()}-1234'),patch.object(bp,'_alive',return_value=False):
            self.assertEqual(bp.lock_state(self.base),'stale')
        self.assertTrue(lock.exists())

    def test_unknown(self):
        self.base.mkdir(parents=True);(self.base/'SingletonLock').write_text('?');self.assertEqual(bp.lock_state(self.base),'unknown')

    def test_lease(self):
        with bp.profile_lease(self.base):
            with self.assertRaises(bp.ProfileBusyError): bp.profile_lease(self.base)
            self.assertEqual(refresh_login.probe(ID,'sph','',check_only=True)['status'],'busy')

    def test_clear_scope(self):
        for root in self.roots:
            for p in ('sph','sph-1','shipinhao','douyin'):(root/ID/p).mkdir(parents=True)
        with patch.object(bp,'profile_in_use',return_value=False):bp.clear_session(self.base)
        self.assertFalse(bp.candidates(self.base));self.assertTrue(all((r/ID/'douyin').is_dir() for r in self.roots))

    def test_invalid(self):
        with self.assertRaises(ValueError):bp.profile_dir('../x','douyin')

    def test_no_overwrite_on_failure(self):
        self.base.mkdir(parents=True)
        with patch.object(bp,'launch_context',side_effect=RuntimeError('private contents')):
            r=refresh_login.probe(ID,'shipinhao','甲');self.assertTrue(r['inconclusive']);self.assertNotIn('private',r['remark'])


class Browser(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from playwright.sync_api import sync_playwright
        cls.pw=sync_playwright().start();cls.browser=cls.pw.chromium.launch(channel='chrome',headless=True,args=['--disable-background-networking'])

    @classmethod
    def tearDownClass(cls):
        cls.browser.close();cls.pw.stop()

    def setUp(self):
        self.page=self.browser.new_page(service_workers='block');self.addCleanup(self.page.close)
        self.html='';self.body='not JSON'
        def route(r):
            if r.request.url.endswith('/web/api/media/user/info/'):
                r.fulfill(content_type='application/json',body=self.body)
            elif r.request.url in [pi.HOME_URL,pi.CHANNEL_URL]:r.fulfill(content_type='text/html; charset=utf-8',body=self.html)
            else:r.abort()
        self.page.route('**/*',route)

    def test_dy_header(self):
        self.html='''<header><button class="account-trigger-a"><span class="name-x">甲</span></button>
          <div class="user-info"><li class="name">错</li><div role="menu"><span class="name">错</span></div></div></header>
          <span class="name">评论</span><script>fetch('/web/api/media/user/info/')</script>'''
        self.assertEqual(douyin.read_identity(self.page)[0],'甲')

    def test_conflict(self):
        self.body='{"status_code":0,"user":{"nickname":"乙"}}'
        self.html='''<header><div class="account-info"><span class="name">甲</span></div></header><script>fetch('/web/api/media/user/info/')</script>'''
        self.assertIn('冲突',douyin.read_identity(self.page)[1])

    def test_sph_header(self):
        self.html='<header><span class="nickname">乙</span><button><span class="name">错</span></button></header>'
        self.assertEqual(sph.read_identity(self.page)[0],'乙')

    def test_multiple_bodies(self):
        self.html='<body>视频管理</body>';self.page.goto(pi.CHANNEL_URL)
        self.page.evaluate("document.documentElement.appendChild(document.createElement('body'))")
        self.assertEqual(self.page.locator('body').count(),2);self.assertIn('视频管理',app._same_host_text(self.page,pi.SPH))

    def test_pending(self):
        self.html='<div>登录视频号助手</div>';self.page.goto(pi.CHANNEL_URL)
        self.assertEqual(nick.inspect_account(None,ID,sph,self.page,expected='甲')[0],'pending_qr')

    def test_response_scope(self):
        for url in ['https://other.example/creator/pc/user/info',pi.HOME_URL]:
            names=set(); pi._response_names(Mock(ok=True,url=url),names);self.assertFalse(names)
        response=Mock(ok=True,url='https://creator.douyin.com/creator/pc/user/info')
        response.json.return_value={'status_code':'0','data':{'userInfo':{'nickname':'昵称'}}};pi._response_names(response,names);self.assertEqual(names,{'昵称'})

if __name__=='__main__': unittest.main()
