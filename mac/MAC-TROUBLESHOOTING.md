# macOS 常见问题与对策

版本 2.3.7。这份文档来自一次真实部署（macOS 15 / Apple Silicon），遇到的问题和结论都在这里。

---

## 一、双击「一键部署.command」没反应

macOS 对未签名的 `.command` 会拦截。

```text
右键 → 打开 → 仍要打开
```

或者在终端里执行：

```bash
cd <解压目录>
bash scripts-mac/deploy.sh
```

---

## 二、脚本报 `set: pipefail\r: invalid option name`

zip 里是 Windows 换行（CRLF）。从 2.3.7 起打包时会自动转 LF；旧包可以手动修：

```bash
cd <解压目录>
for f in scripts-mac/*.sh 一键部署.command; do
  tr -d '\r' < "$f" > "$f.tmp" && mv "$f.tmp" "$f"
done
chmod +x scripts-mac/*.sh
```

---

## 三、停服时报 `pid: unbound variable`

脚本里变量后面直接跟了中文全角括号，bash 把中文当变量名的一部分。2.3.7 已修（统一 `${pid}`）。

旧包手动修：

```bash
sed -i '' 's/PID \$pid/PID ${pid}/' scripts-mac/stop-all.sh
```

---

## 四、launchd 装不上（`I/O error 5`）

部分 Mac 会给写入 `~/Library/LaunchAgents` 的文件打 `com.apple.provenance` 标记，launchd 拒绝加载，最小 plist 也一样。

**不要在这上面耗时间。** 2.3.7 起部署默认不使用 launchd，改为：

```text
部署脚本启动服务（nohup）
+ 在桌面生成「良策新媒体工作台.app」
+ 之后双击图标即可启动（会自动拉起 PostgreSQL）
```

如果你确实要开机自启，并且确认这台机器 launchd 可用：

```bash
bash scripts-mac/install-autostart.sh
```

失败就回到桌面图标方案。

---

## 五、数据库没起来 / 后端循环重启

症状：日志里 `[local] Schema is not ready` 或连接被拒绝。

```bash
# 1. 看数据库是否在跑
pg_isready -h 127.0.0.1 -p 5432

# 2. 源码安装的 PostgreSQL（常见）
~/pg17/bin/pg_ctl -D ~/pg-data -l ~/pg-data/server.log start

# 3. 补数据库结构（只读 .env.local 里的 DATABASE_URL）
cd local-workbench
set -a && source .env.local && set +a
node scripts/run-migrations.js
```

---

## 六、页面打不开，但后端 3000 是通的

先确认前端产物：

```bash
ls dist/client/index.html        # 必须存在
```

2.3.6 起构建会自动压平 `dist/client/client/`；如果还缺，重跑：

```bash
cd local-workbench && npm run build
```

临时验证：直接访问 `http://127.0.0.1:3000`（后端也会渲染页面）。

---

## 七、`/api/health` 返回 404

2.3.6 起才有这个端点。旧版本用根路径验收：

```bash
curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3000/
```

---

## 八、Homebrew 装不上 / brew install 一直失败

如果 `sandbox-exec` 被系统禁用（`sandbox-exec -p '(version 1)(allow default)' /bin/echo` 也失败），Homebrew 的安装和装包都会失败，绕不过去。

**换路线**：

```text
1. 不要装 Homebrew
2. Node / Python 用官方安装包
3. PostgreSQL 用源码编译到 ~/pg17，或直接用官方安装包
4. 部署脚本会自动识别 ~/pg17/bin、~/pg16/bin、~/bin
```

源码编译 PostgreSQL 的最小参数：

```bash
./configure --prefix="$HOME/pg17" --without-readline --without-zlib --without-icu --without-llvm
make -j4 && make install
```

---

## 九、服务在 AI 会话里启动后掉线

AI 沙箱会话结束时，会回收它启动的 nohup 子进程。这是环境特性，不是脚本问题。

**解法**：由你本人双击桌面图标（或在自己的终端里启动），服务就会留在你的会话里。

---

## 十、 zip 解压后中文文件名乱码

2.3.6 起的包已经带 UTF-8 文件名标记。旧包（GBK）可以这样解：

```bash
python3 - <<'PY'
import zipfile, os
z = zipfile.ZipFile('包名.zip')
for info in z.infolist():
    name = info.filename.encode('cp437').decode('gbk') if not (info.flag_bits & 0x800) else info.filename
    target = os.path.join('解压目录', name)
    if info.is_dir():
        os.makedirs(target, exist_ok=True); continue
    os.makedirs(os.path.dirname(target), exist_ok=True)
    with open(target, 'wb') as f:
        f.write(z.read(info))
PY
```

---

## 十一、备份与升级

```text
备份   停服后复制 local-workbench/data/ 和数据库数据目录（源码安装通常是 ~/pg-data）
升级   保留 data/、.env.local、pg 数据；覆盖程序文件后：
       cd local-workbench && npm install && npm run build
       再双击桌面图标
```

**永远不要删 `local-workbench/data/` 和 PostgreSQL 数据目录。**
