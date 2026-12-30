"""
任务执行器：把本地任务分发给抖音/视频号发布模块，回写本地终态；
若任务来自云端（带 cloud_id），同时把结果回写云端工作台。
"""
import json
import sys
import threading
import time
import traceback
from pathlib import Path

from publish import douyin, sph
from agent import task_store
from agent.cloud_client import CloudClient
from agent.nickname import IdentityError, require_match
from agent.browser_profile import ProfileBusyError, ensure_available


# 当前正在执行的云端任务号；发布模块里的 print 会自动挂到这条任务上
CURRENT = {"cloud_id": None}


class CloudLogTee:
    """把 stdout/stderr 的每一行同时回传工作台，保证网页日志看得到每一步。

    发布模块大量使用 print，逐个改成 _log 不现实；这里做统一的管道分流。
    """

    def __init__(self, stream):
        self._stream = stream
        self._buf = ""

    def write(self, text):
        try:
            self._stream.write(text)
        except Exception:
            pass
        self._buf += text
        while "\n" in self._buf:
            line, self._buf = self._buf.split("\n", 1)
            self._push(line)

    def flush(self):
        try:
            self._stream.flush()
        except Exception:
            pass

    def _push(self, line):
        message = (line or "").strip()
        cloud_id = CURRENT.get("cloud_id")
        if not message or not cloud_id:
            return
        try:
            CloudClient().report_log(cloud_id, message)
        except Exception:
            pass


def install_cloud_log():
    if not isinstance(sys.stdout, CloudLogTee):
        sys.stdout = CloudLogTee(sys.stdout)
    if not isinstance(sys.stderr, CloudLogTee):
        sys.stderr = CloudLogTee(sys.stderr)


def _is_login_error(err: str) -> bool:
    keywords = ("扫码", "登录", "login", "登录态", "超时")
    return any(k in err for k in keywords)


def _is_transient_error(err: str) -> bool:
    """浏览器被意外关闭、网络断开这类可自愈的问题。

    审计 A-6：超时（Timeout/TimeoutError）不再自动重排——超时可能发生在
    「已点发布」之后，自动重试会造成重复发布；改为失败待人工核对。
    """
    keys = (
        "TargetClosedError", "TargetClosed", "ERR_NAME_NOT_RESOLVED", "ERR_CONNECTION",
        "net::", "ConnectionReset", "browser has been closed",
        "浏览器已被关闭", "连接已断开",
    )
    return any(k in err for k in keys)


def _log(task: dict, message: str, level: str = "info"):
    """只负责打印。回传由 CloudLogTee 统一处理，避免重复上报两条。"""
    print(f"   {message}")


def _report_cloud(task: dict, status: str, result: dict = None, failure_reason: str = None):
    """云端任务结果回写；本地手动任务无 cloud_id 则跳过。

    审计 A-6：回写失败不能只打一行日志——网络抖动时云端会显示旧状态。
    这里最多重试 3 次（1s/3s/6s），仍失败时用醒目的错误日志记录。
    """
    cloud_id = task.get("cloud_id")
    if not cloud_id:
        return
    delays = (0, 1, 3, 6)
    last_error = None
    for delay in delays:
        if delay:
            time.sleep(delay)
        try:
            CloudClient().report_result(
                cloud_id, status, result=result, failure_reason=failure_reason
            )
            print(f"   ✅ 云端结果已回写: {status}")
            return
        except Exception as e:  # noqa: BLE001
            last_error = e
    print(f"   ❌ 云端回写最终失败（{status}）: {last_error}；本地状态已写入，请人工核对云端")


def _guest_profile(profile_dir, cloud_id, platform):
    if not profile_dir or not cloud_id or platform not in ('douyin', 'sph'):
        return False
    base = Path(__file__).resolve().parents[1] / 'browser_profiles' / '_temp'
    target = Path(profile_dir).resolve()
    return (target.parent.parent == base and target.parent.name == cloud_id
            and target.name == platform)


def _cleanup_temp_profile(profile_dir: str) -> None:
    """临时发布结束后删除浏览器目录（登录态不保留）。"""
    import shutil
    try:
        target = ensure_available(Path(profile_dir))
    except Exception:
        return  # 正在使用或无法确定时保留，不能误删活动目录。
    if not target.is_dir() or target.parent != Path(profile_dir).parent:
        return
    for attempt in range(5):
        try:
            shutil.rmtree(target, ignore_errors=False)
            print(f"   🧹 已删除临时登录数据: {target}")
            return
        except Exception as exc:  # noqa: BLE001
            if attempt == 4:
                print(f"   ⚠️ 临时目录删除失败: {exc}")
            time.sleep(1)


def execute_task(task: dict) -> dict:
    """执行单个任务，回写终态。返回结果 dict。"""
    platform = task["platform"]
    account_id = task.get("account_id") or None
    profile_dir = task.get("profile_dir") or None
    drill = bool(task.get("drill"))
    is_guest = not account_id and _guest_profile(profile_dir, task.get('cloud_id'), platform)

    guest_labels = {}
    last_poll = {"at": 0.0}

    def on_qr_wait():
        print("   ⏳ 临时发布：等待扫码登录（最长 10 分钟）")
        _log(task, "等待扫码登录（临时发布，登录态不保留）")
        _report_cloud(task, "pending_qr")

    def on_login(label: str):
        if not is_guest:
            require_match(CloudClient(), account_id, label, platform)
        else:
            guest_labels["label"] = label
            print(f"   扫码账号：{label}")
            _log(task, f"扫码账号：{label}")

    def should_abort() -> bool:
        """等待扫码期间每 5 秒查一次云端状态，用户取消就停。"""
        cloud_id = task.get("cloud_id")
        if not cloud_id:
            return False
        now = time.time()
        if now - last_poll["at"] < 5:
            return False
        last_poll["at"] = now
        data = CloudClient().get_task(cloud_id) or {}
        status = str(data.get("status") or "")
        reason = str(data.get("failureReason") or data.get("failure_reason") or "")
        if status == "failed" and "取消" in reason:
            print("   ⛔ 任务已被用户取消，停止扫码等待")
            return True
        return False
    print(f"\n=== 开始执行任务 {task['id']} [{platform}] drill={drill} ===")
    CURRENT["cloud_id"] = task.get("cloud_id")
    _log(task, f"开始执行 {platform}（演练={drill}）")

    # 审计 A-1：执行期间每 30 秒刷新一次任务行，避免被 recover 误判为卡死而重复发布
    stop_heartbeat = threading.Event()

    def heartbeat() -> None:
        while not stop_heartbeat.wait(30):
            try:
                _report_cloud(task, "running")
            except Exception:
                pass

    heartbeat_thread = threading.Thread(target=heartbeat, daemon=True)
    heartbeat_thread.start()
    try:
        if platform == "douyin":
            douyin.run(
                video_path=task["video_path"],
                title=task.get("title") or "",
                description=task.get("description") or "",
                tags=json.loads(task.get("tags") or "[]"),
                private=bool(task.get("private", 1)),
                scheduled_at=task.get("scheduled_at"),
                drill=drill,
                profile_dir=profile_dir,
                login_timeout=600 if is_guest else 300,
                on_qr_wait=on_qr_wait if is_guest else None,
                on_login=on_login,
                should_abort=should_abort,
            )
        elif platform == "sph":
            sph.run(
                video_path=task["video_path"],
                title=task.get("title") or "",
                tags=json.loads(task.get("tags") or "[]"),
                scheduled_at=task.get("scheduled_at"),
                drill=drill,
                profile_dir=profile_dir,
                login_timeout=600 if is_guest else 300,
                on_qr_wait=on_qr_wait if is_guest else None,
                on_login=on_login,
                should_abort=should_abort,
            )
        else:
            raise ValueError(f"未知平台: {platform}")

        task_store.mark_success(task["id"], {"platform": platform})
        # 设置了定时就回写 scheduled，让工作台显示「已设定时」而不是「已发布」
        final_status = "scheduled" if task.get("scheduled_at") else "success"
        _log(task, f"{platform} 执行完成，状态={final_status}")
        result_payload = {"workTitle": task.get("title") or ""}
        if guest_labels.get("label"):
            result_payload["guestLabel"] = guest_labels["label"]
        _report_cloud(task, final_status, result=result_payload)
        print(f"=== 任务 {task['id']} 执行成功 ===")
        return {"status": "success"}

    except Exception as e:
        err = f"{type(e).__name__}: {e}"
        traceback.print_exc()
        blocking = isinstance(e, (IdentityError, ProfileBusyError))
        waiting = not blocking and _is_login_error(err)
        transient = not blocking and _is_transient_error(err)
        attempts = int(task.get("retry_count") or 0)

        # 临时性故障（浏览器被关、网络抖动、超时）自动重排队一次，
        # 让整批任务无人值守继续跑；逻辑性失败（登录失效、检查不通过）不重试。
        if transient and not waiting and attempts < 1:
            task_store.requeue(task["id"], err)
            _log(task, f"{platform} 临时故障，已自动重新排队（第 {attempts + 1} 次）", level="warn")
            _report_cloud(task, "pending", failure_reason=None)
            print(f"=== 任务 {task['id']} 临时故障，自动重排队 ===")
            return {"status": "retry"}

        task_store.mark_failed(task["id"], err, waiting_login=waiting)
        cloud_status = "pending_qr" if waiting else "failed"
        _log(task, f"{platform} 失败：{err}", level="error")
        _report_cloud(task, cloud_status, failure_reason=err)
        print(f"=== 任务 {task['id']} 失败 ({'待扫码' if waiting else '失败'}) ===")
        return {"status": "failed", "error": err, "waiting_login": waiting}
    finally:
        stop_heartbeat.set()
        # 临时发布：删掉一次性浏览器目录，登录态不保留
        if is_guest:
            _cleanup_temp_profile(profile_dir)
        # 任务结束就解绑，避免后续日志串到这条任务上
        CURRENT["cloud_id"] = None
