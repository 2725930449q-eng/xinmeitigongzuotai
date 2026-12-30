"""仅模拟登录窗口，不访问平台或账号目录。"""
import unittest
from unittest.mock import Mock, patch
import local_agent
from publish import sph, douyin


class LoginWaitTests(unittest.TestCase):
    def simulate(self, module, waits, result, remark=''):
        page, ctx, pw, client = Mock(), Mock(), Mock(), Mock()
        page.url = sph.PLATFORM_URL if module is sph else douyin.MANAGE_URL
        page.frames = [page]
        page.is_closed.return_value = False
        ctx.pages = [page]
        page.evaluate.return_value = '内容管理'
        page.locator.side_effect = AssertionError('多 body 场景不能使用严格定位')
        def tick(ms):
            self.assertEqual(ms, 500)
            if page.wait_for_timeout.call_count > waits:
                self.assertNotEqual(result, 'logged_in', '核验通过后仍在等待')
                ctx.pages = []
        page.wait_for_timeout.side_effect = tick
        with (patch.object(local_agent, '_profile_dir', return_value='mock'),
              patch.object(local_agent, 'CloudClient', return_value=client),
              patch.object(module, 'launch_context', return_value=(pw, ctx, page)),
              patch('agent.nickname.needs_login', side_effect=lambda _: result is None or page.wait_for_timeout.call_count < waits),
              patch('agent.nickname.inspect_account', return_value=(result, remark)) as inspect,
              patch.object(local_agent.time, 'sleep', side_effect=AssertionError('额外倒计时'))):
            local_agent.login_account('demo', 'sph' if module is sph else 'douyin')
        page.goto.assert_called_once()
        ctx.close.assert_called_once()
        pw.stop.assert_called_once()
        self.assertEqual(inspect.call_count, int(result is not None))
        self.assertEqual(client.report_login.call_count, int(result is not None))
        if result is not None:
            self.assertEqual(page.wait_for_timeout.call_count, waits)
            client.report_login.assert_called_once_with('shipinhao' if module is sph else 'douyin', result, account_id='demo', remark=remark)

    def test_long_wait_then_success(self):
        for module in (sph, douyin):
            self.simulate(module, 1250, 'logged_in')

    def test_already_verified(self):
        self.simulate(sph, 0, 'logged_in')

    def test_manual_close(self):
        self.simulate(douyin, 2, None)

    def test_mismatch_closes(self):
        for module in (sph, douyin):
            self.simulate(module, 2, 'unknown', '账号不匹配：预期「甲」，实际「乙」')

    def test_unreadable_closes(self):
        for module in (sph, douyin):
            self.simulate(module, 2, 'unknown', '账号昵称识别失败，请重新检测')


if __name__ == '__main__':
    unittest.main()
