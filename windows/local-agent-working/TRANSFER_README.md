# 本地发布源码安全包

已包含：
- local_agent.py
- agent/ 源码
- publish/ 源码
- requirements.txt

已排除：
- venv/：Python 虚拟环境
- browser_data/：抖音登录状态/浏览器缓存
- browser_data_sph/：视频号登录状态/浏览器缓存
- config.json：本地配置及可能的 API Key
- *.sqlite、日志及运行时缓存

本地工作台模式默认使用 `http://127.0.0.1:3000` 作为任务队列地址，不需要 API Key；可通过 `LC_AGENT_BASE_URL`、`LC_AGENT_API_KEY`、`LC_AGENT_WORKER_ID` 环境变量覆盖。

启动前请先启动 local-workbench，并保留 `browser_data/` 与 `browser_data_sph/` 在本机用于登录态；这些目录不会进入安全源码包。

已提供脱敏模板：`agent/config.example.json`。复制为 `agent/config.json` 后即可按需修改；该真实配置文件仍不应上传。
