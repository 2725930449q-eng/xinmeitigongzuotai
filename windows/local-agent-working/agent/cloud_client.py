"""
云端工作台接口客户端（openapi，API Key 鉴权）。
仅依赖标准库 urllib，不引入 requests。
接口契约：
  POST  /openapi/publish-task-queue/claim              拉取待执行任务
  PATCH /openapi/publish-task-queue/:id/result        回写执行结果
  POST  /openapi/publish-task-queue/login-status/report 上报登录态
"""
import json
import urllib.request
import urllib.error
from agent import config

OPENAPI_PREFIX = "/openapi/publish-task-queue"

# 云端平台值 -> 本地模块标识
PLATFORM_TO_LOCAL = {"douyin": "douyin", "shipinhao": "sph"}
# 本地模块标识 -> 云端平台值
LOCAL_TO_PLATFORM = {"douyin": "douyin", "sph": "shipinhao"}


class CloudError(Exception):
    pass


class CloudClient:
    def __init__(self, base_url: str = None, api_key: str = None, worker_id: str = None):
        self.base_url = (base_url or config.get("base_url") or "").rstrip("/")
        self.api_key = api_key or config.get("api_key") or ""
        self.worker_id = worker_id or config.get("worker_id") or "local-worker-01"

    def available(self) -> bool:
        """是否配置了可用的云端地址。"""
        return bool(self.base_url)

    def _headers(self) -> dict:
        headers = {"Content-Type": "application/json"}
        if self.api_key:
            # 平台网关鉴权头名以实际为准，两种常见形式都带上
            headers["Authorization"] = f"Bearer {self.api_key}"
            headers["X-API-Key"] = self.api_key
        return headers

    def _request(self, method: str, path: str, payload: dict = None) -> dict:
        if not self.base_url:
            raise CloudError("未配置 base_url")
        url = self.base_url + path
        body = None if method == 'GET' else json.dumps(payload or {}).encode("utf-8")
        req = urllib.request.Request(url, data=body, headers=self._headers(), method=method)
        try:
            with urllib.request.urlopen(req, timeout=15) as resp:
                raw = resp.read().decode("utf-8")
                return json.loads(raw) if raw.strip() else {}
        except urllib.error.HTTPError as e:
            detail = e.read().decode("utf-8", errors="replace")[:300]
            raise CloudError(f"HTTP {e.code}: {detail}") from e
        except urllib.error.URLError as e:
            raise CloudError(f"网络不可达: {e.reason}") from e

    # ---- 业务接口 ----

    def claim(self, platform: str = None, limit: int = 5) -> list:
        body = {"limit": limit, "workerId": self.worker_id}
        if platform:
            body["platform"] = platform
        data = self._request("POST", f"{OPENAPI_PREFIX}/claim", body)
        return data.get("items", []) or []

    def get_task(self, task_id: str) -> dict:
        """查询云端任务当前状态（用于扫码等待时判断是否已被用户取消）。"""
        if not task_id:
            return {}
        try:
            data = self._request("GET", f"/api/publish-task-queue/{task_id}")
            return data or {}
        except Exception:
            return {}

    def recover(self, stale_minutes: int = 3) -> int:
        """启动时把卡在 running 的任务放回队列，返回恢复条数。"""
        try:
            data = self._request("POST", f"{OPENAPI_PREFIX}/recover", {"staleMinutes": stale_minutes})
            return int((data or {}).get("recovered", 0))
        except Exception:
            return 0

    def report_result(self, task_id: str, status: str, result: dict = None, failure_reason: str = None):
        body = {"status": status}
        if result is not None:
            body["result"] = result
        if failure_reason:
            body["failureReason"] = failure_reason
        return self._request("PATCH", f"{OPENAPI_PREFIX}/{task_id}/result", body)

    def report_log(self, task_id: str, message: str, level: str = "info"):
        """逐行上报执行日志；失败不影响发布主流程。"""
        try:
            return self._request(
                "POST", f"{OPENAPI_PREFIX}/{task_id}/log",
                {"level": level, "message": str(message)[:3900]},
            )
        except Exception:
            return None

    def report_login(self, platform: str, status: str, account_id: str = None, remark: str = None):
        body = {"platform": platform, "status": status}
        if account_id:
            body["accountId"] = account_id
        if remark:
            body["remark"] = remark
        return self._request("POST", f"{OPENAPI_PREFIX}/login-status/report", body)

    # ---- 本地采集任务（复盘模块） ----
    def claim_collect(self, platform: str = ""):
        data = self._request("POST", "/openapi/review-collect/claim", {"platform": platform})
        return (data or {}).get("items", []) or []

    def report_collect(self, job_id: str, ok: bool, message: str, posts=None):
        body = {"ok": ok, "message": message}
        if posts is not None:
            body["posts"] = posts
        return self._request("POST", f"/openapi/review-collect/{job_id}/result", body)

    def report_collect_progress(self, job_id: str, phase: str, message: str):
        try:
            return self._request("POST", f"/openapi/review-collect/{job_id}/progress", {"phase": phase, "message": message})
        except Exception:
            return None
