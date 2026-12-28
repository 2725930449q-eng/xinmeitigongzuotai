#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
良策新媒体工作台 · macOS 分发包打包脚本（维护者用）

作用：从当前部署目录生成一个「干净、可直接发给别人」的 ZIP。
     不包含：node_modules / venv / 数据库集群 / 日志 / 密钥 / .env.local / 源码地图，
     包含：程序源码 + dist 构建产物 + 随包 PostgreSQL + 部署脚本 + 文档。

用法：
    python3 scripts-mac/package-mac.py            # 输出到 ~/Desktop
    python3 scripts-mac/package-mac.py --out DIR  # 输出到指定目录

产物：<out>/良策新媒体工作台-v<版本>-Mac.zip 与同名 .sha256
"""

import argparse
import hashlib
import os
import shutil
import sys
import tempfile
import time
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
VERSION_FILE = ROOT / "local-workbench" / "VERSION"

# 目录级排除（相对 ROOT，前缀匹配）
EXCLUDE_DIRS = [
    # 2026-12-23：全离线包不再排除 node_modules（含 .wb-ready，部署时 bootstrap 会跳过 npm install）
    "local-workbench/data",
    "local-workbench/logs",
    "local-workbench/docs",
    "local-workbench/.githooks",
    # 2026-12-23：备份、封存、编译缓存与旧构建不得进入分发包
    "local-workbench/_backup",
    "local-workbench/_sealed",
    "local-workbench/node-compile-cache",
    "local-workbench/dist/client-special2-ready",
    "local-agent-working/venv",
    "local-agent-working/browser_profiles",
    "local-agent-working/logs",
    "local-agent-working/__pycache__",
    ".run",
    ".git",
    ".runtime/node",
    "logs",
    "docs-新版本",
    "__pycache__",
    "tests",
]

# 文件名/后缀排除
EXCLUDE_NAMES = {
    ".DS_Store", ".env.local", ".dbpass", "tasks.db", ".gitkeep",
    "AGENTS.md", "LOCAL_DEVELOPMENT.md", "pnpm-lock.yaml", "start-local.cmd",
    "package-mac.py",
    # 旧文档：内容与当前单端口生产模式不一致，避免误导
    "AI-DEPLOY.md", "DEPLOY-MAC.md", "MAC-TROUBLESHOOTING.md",
    "使用说明.md", "部署卡点与优化.md",
}
EXCLUDE_SUFFIXES = (".map", ".tsbuildinfo", ".pyc", ".cmd", ".ps1", ".vbs", ".log", ".bak")

# 隐藏项：除这些以外一律不带（避免 .env.local / .dbpass 泄漏）
ALLOWED_DOTFILES = {
    ".npmrc", ".env.example", ".prettierrc", ".stylelintrc.js", ".runtime",
}

# 不再使用、且会误导的旧脚本（不属于当前单端口生产形态）
LEGACY_SCRIPTS = {
    "deploy.sh", "setup.sh", "start-all.sh", "stop-all.sh", "stop-everything.sh",
    "configure-ai.sh", "restore-db.sh", "create-desktop-shortcut.sh",
    "make-launcher.sh", "install-autostart.sh", "uninstall-autostart.sh",
}

# 根目录白名单（只打包这些顶层项）
ROOT_ALLOW = {
    "scripts-mac", "local-workbench", "local-agent-working", ".runtime",
    "一键部署.command", "启动工作台.command", "停止工作台.command",
    "部署指南-AI必看.md", "MAC-使用说明.md", "换机部署说明书-AI必读.md",
}


def excluded(rel: Path, is_dir: bool) -> bool:
    parts = rel.as_posix()
    for d in EXCLUDE_DIRS:
        if parts == d or parts.startswith(d + "/"):
            return True
    name = rel.name
    if name == "__pycache__":
        return True
    # 离线包需要保留 node_modules 内的点文件（.bin、.wb-ready、.package-lock.json）
    if name.startswith(".") and name not in ALLOWED_DOTFILES:
        if not parts.startswith("local-workbench/node_modules/"):
            return True
    if is_dir:
        return False
    if name in EXCLUDE_NAMES:
        return True
    if name.endswith(EXCLUDE_SUFFIXES):
        return True
    if rel.parent.name == "scripts-mac" and name in LEGACY_SCRIPTS:
        return True
    return False


def copy_tree(src: Path, dst: Path, stats: dict) -> None:
    """递归复制，保留权限位；符号链接按链接复制（zip 里存成 symlink 条目）。"""
    for entry in sorted(os.scandir(src), key=lambda e: e.name):
        s = Path(entry.path)
        rel = s.relative_to(ROOT)
        d = dst / entry.name
        if entry.is_dir(follow_symlinks=False):
            if excluded(rel, True):
                continue
            d.mkdir(parents=True, exist_ok=True)
            copy_tree(s, d, stats)
            continue
        if excluded(rel, False):
            continue
        if entry.is_symlink():
            if not s.exists():
                continue
            os.symlink(os.readlink(s), d)
            stats["links"] += 1
            continue
        d.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(s, d)
        stats["files"] += 1
        stats["bytes"] += d.stat().st_size


def build_stage(stage_root: Path, version: str) -> Path:
    pkg = stage_root / f"良策新媒体工作台-v{version}-Mac"
    pkg.mkdir(parents=True)
    # 版本统一写正确值
    (ROOT / "VERSION").write_text(version + "\n", encoding="utf-8")
    (ROOT / "local-workbench" / "VERSION").write_text(version + "\n", encoding="utf-8")

    stats = {"files": 0, "bytes": 0, "links": 0}
    for entry in sorted(os.scandir(ROOT), key=lambda e: e.name):
        if entry.name not in ROOT_ALLOW:
            continue
        rel = Path(entry.name)
        if excluded(rel, entry.is_dir(follow_symlinks=False)):
            continue
        if entry.is_dir(follow_symlinks=False):
            (pkg / entry.name).mkdir(exist_ok=True)
            copy_tree(Path(entry.path), pkg / entry.name, stats)
        else:
            shutil.copy2(entry.path, pkg / entry.name)
            stats["files"] += 1
            stats["bytes"] += Path(entry.path).stat().st_size

    # 空目录占位（部署脚本也会自己建，这里只为让用户看得懂结构）
    (pkg / "local-workbench" / "data" / "uploads").mkdir(parents=True, exist_ok=True)

    info = (
        "产品：良策新媒体工作台\n"
        f"版本：v{version}\n"
        "平台：macOS 12+（Intel / Apple 芯片通用）\n"
        f"打包时间：{time.strftime('%Y-%m-%d %H:%M:%S')}\n"
        f"文件数：{stats['files']}（另有 {stats['links']} 个符号链接）\n"
        f"未压缩体积：{stats['bytes'] / 1048576:.1f} MB\n"
        "部署入口：bash scripts-mac/bootstrap.sh\n"
        "部署说明：部署指南-AI必看.md\n"
    )
    (pkg / "BUILD-INFO.txt").write_text(info, encoding="utf-8")
    return pkg


def zip_dir(pkg: Path, out_zip: Path) -> None:
    tmp_zip = out_zip.with_suffix(".part")
    if tmp_zip.exists():
        tmp_zip.unlink()
    with zipfile.ZipFile(tmp_zip, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
        root_name = pkg.name
        zi = zipfile.ZipInfo(root_name + "/", time.localtime()[:6])
        zi.external_attr = (0o040755 << 16) | 0x10
        zf.writestr(zi, "")
        for dirpath, dirnames, filenames in os.walk(pkg):
            dirnames.sort()
            for name in sorted(filenames):
                full = Path(dirpath) / name
                rel = full.relative_to(pkg).as_posix()
                arc = f"{root_name}/{rel}"
                mtime = time.localtime(os.lstat(full).st_mtime)[:6]
                if full.is_symlink():
                    info = zipfile.ZipInfo(arc, mtime)
                    info.compress_type = zipfile.ZIP_STORED
                    info.create_system = 3
                    info.external_attr = (0o120777 << 16)
                    zf.writestr(info, os.readlink(full))
                    continue
                st = full.stat()
                info = zipfile.ZipInfo(arc, mtime)
                info.compress_type = zipfile.ZIP_DEFLATED
                info.create_system = 3
                info.external_attr = (st.st_mode & 0xFFFF) << 16
                with open(full, "rb") as fh:
                    zf.writestr(info, fh.read())
    tmp_zip.replace(out_zip)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=str(Path.home() / "Desktop"), help="输出目录")
    args = ap.parse_args()

    if not VERSION_FILE.exists():
        print(f"找不到版本文件：{VERSION_FILE}", file=sys.stderr)
        return 1
    version = VERSION_FILE.read_text(encoding="utf-8").strip()
    out_dir = Path(args.out).expanduser().resolve()
    out_dir.mkdir(parents=True, exist_ok=True)

    print(f"· 版本 v{version}")
    print("· 复制程序文件（含 node_modules；跳过 data / logs / 密钥）…")
    stage = Path(tempfile.mkdtemp(prefix="lz-pkg-"))
    try:
        pkg = build_stage(stage, version)
        out_zip = out_dir / f"良策新媒体工作台-v{version}-Mac.zip"
        print("· 压缩（保留权限位、符号链接与 UTF-8 文件名）…")
        zip_dir(pkg, out_zip)
    finally:
        shutil.rmtree(stage, ignore_errors=True)

    size_mb = out_zip.stat().st_size / 1048576
    digest = hashlib.sha256(out_zip.read_bytes()).hexdigest()
    (out_dir / (out_zip.name + ".sha256")).write_text(
        f"{digest}  {out_zip.name}\n", encoding="utf-8"
    )
    print("")
    print(f"✅ 已生成：{out_zip}")
    print(f"   体积：{size_mb:.1f} MB")
    print(f"   SHA256：{digest}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
