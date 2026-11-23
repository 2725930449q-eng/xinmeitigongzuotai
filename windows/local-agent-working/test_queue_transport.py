"""Transport-only integration test: no publisher imports, browser, or upload."""
import sys
from agent.cloud_client import CloudClient, PLATFORM_TO_LOCAL

client = CloudClient(base_url=sys.argv[1], api_key='test-not-real', worker_id='transport-test')
tasks = client.claim(platform='douyin', limit=5)
assert len(tasks) == 3, len(tasks)
assert all(t['status'] == 'running' and t['platform'] == 'douyin' for t in tasks)
by_title = {t['title']: t for t in tasks}
client.report_result(by_title['fixture-success']['id'], 'success', {'workTitle': 'fixture-success'})
client.report_result(by_title['fixture-failed']['id'], 'failed', failure_reason='fixture: missing video')
client.report_result(by_title['fixture-qr']['id'], 'pending_qr', failure_reason='fixture: login needed')
assert client.claim(platform='douyin') == []
client.report_login('douyin', 'pending_qr', remark='fixture login report')
ship = client.claim(platform='shipinhao', limit=5)
assert len(ship) == 1 and ship[0]['title'] == 'fixture-ship-now'
assert PLATFORM_TO_LOCAL[ship[0]['platform']] == 'sph'
client.report_result(ship[0]['id'], 'success', {'workTitle': 'fixture-ship-now'})
assert client.claim() == [], 'future task must remain pending'
print('PASS: real Python client -> isolated local HTTP server; claim, result states, login report, platform mapping. No publishing.')
