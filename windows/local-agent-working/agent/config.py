"""
本地代理配置：从 config.json 读取，环境变量优先覆盖。
敏感信息（API Key）不落代码，只放本地 config.json 或环境变量。
"""
import json
import os
from pathlib import Path

CONFIG_PATH = Path(__file__).parent.parent / "agent" / "config.json"

DEFAULTS = {
    # 单人本地模式默认连接本机工作台；仍可用 LC_AGENT_BASE_URL 覆盖。
    "base_url": "http://127.0.0.1:3000",
    "api_key": "",           # 本地模式不需要 API Key，远程模式可配置
    "worker_id": "local-worker-01",
    "poll_interval": 15,
}


def _load_file() -> dict:
    if CONFIG_PATH.exists():
        try:
            return json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
        except Exception:
            return {}
    return {}


def get(key: str, default=None):
    file_val = _load_file().get(key, DEFAULTS.get(key, default))
    env_val = os.environ.get(f"LC_AGENT_{key.upper()}")
    return env_val if env_val not in (None, "") else file_val


def all_config() -> dict:
    out = dict(DEFAULTS)
    out.update(_load_file())
    for k in out:
        env = os.environ.get(f"LC_AGENT_{k.upper()}")
        if env not in (None, ""):
            out[k] = env
    return out
