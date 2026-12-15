#!/usr/bin/env python3
"""良策新媒体工作台 · macOS 干净分发包打包脚本（脱敏）

用法：
    python3 scripts-mac/package-mac.py --out ~/Desktop

做什么：
  1. 把 local-workbench、local-agent-working、scripts-mac 和部署文档打进一个 zip
  2. 排除数据库配置/数据、登录态、依赖、日志、本地任务库等不该分发的内容
  3. 打包后做一次密钥/敏感文件扫描，打印清单、大小与 SHA256

注意：本脚本只做打包，不会启动/停止任何服务，也不会改源码。
"""
import argparse
import hashlib
import re
import sys
import zipfile
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent  # 部署根目录（含 local-workbench 等）

# 目录级排除（任意层级命中即跳过）
EXCLUDE_DIR_NAMES = {
    "node_modules",
    "dist",
    "data",
    "logs",
    "venv",
    ".venv",
    "browser_profiles",
    "__pycache__",
    ".git",
    ".run",
    ".spark",
    "pip-build-tracker",
    "pip-ephem-wheel-cache",
    "pip-install",
    "tmp",
}
EXCLUDE_DIR_PREFIXES = ("pip-",)
# 文件级排除
EXCLUDE_FILE_NAMES = {
    ".env.local",
    ".env",
    "tasks.db",
    ".DS_Store",
    "hot-collector-token.txt",
    "ai-settings.json",
    "asr-settings.json",
    "db-push.log",
    "db-push-utf8.log",
    "localtest.txt",
}
EXCLUDE_FILE_SUFFIXES = (".log", ".tsbuildinfo", ".pyc", ".pid")
# 敏感内容扫描（命中即拒绝打包）
SECRET_PATTERNS = [
    (re.compile(r"sk-[A-Za-z0-9]{20,}"), "疑似 OpenAI/DeepSeek Key"),
    (re.compile(r"postgres(?:ql)?://[^\s:/]+:[^@\s/]+@"), "含密码的数据库连接串"),
    (re.compile(r"BEGIN (?:RSA |OPENSSH )?PRIVATE KEY"), "私钥"),
    (re.compile(r"(?i)(api[_-]?key|secret)[\"']?\s*[:=]\s*[\"'][A-Za-z0-9_\-]{20,}[\"']"), "疑似硬编码密钥"),
]


def should_skip_dir(rel: Path) -> bool:
    for part in rel.parts:
        if part in EXCLUDE_DIR_NAMES or any(part.startswith(p) for p in EXCLUDE_DIR_PREFIXES):
            return True
    return False


def should_skip_file(rel: Path) -> bool:
    name = rel.name
    if name in EXCLUDE_FILE_NAMES:
        return True
    if name.startswith(".env") and name != ".env.example":
        return True
    return name.endswith(EXCLUDE_FILE_SUFFIXES)


def collect_files() -> tuple[list[tuple[Path, str]], list[str]]:
    """返回 (待打包文件列表[(绝对路径, 包内相对路径)], 打包说明)。"""
    targets = [
        ("local-workbench", ROOT / "local-workbench", True),
        ("local-agent-working", ROOT / "local-agent-working", True),
        ("scripts-mac", ROOT / "scripts-mac", True),
    ]
    files: list[tuple[Path, str]] = []
    notes: list[str] = []
    for arc_base, base_dir, _ in targets:
        if not base_dir.exists():
            notes.append(f"跳过不存在的目录：{arc_base}")
            continue
        for path in sorted(base_dir.rglob("*")):
            if not path.is_file():
                continue
            rel = path.relative_to(base_dir)
            if should_skip_dir(rel) or should_skip_file(rel):
                continue
            files.append((path, f"{arc_base}/{rel.as_posix()}"))

    # 部署文档 / 一键部署脚本（根目录）
    for name in (
        "DEPLOY-MAC.md",
        "MAC-使用说明.md",
        "MAC-TROUBLESHOOTING.md",
        "AI-DEPLOY.md",
        "一键部署.command",
    ):
        src = ROOT / name
        if src.exists() and src.is_file():
            files.append((src, name))
    return files, notes


def scan_secrets(files: list[tuple[Path, str]]) -> list[tuple[str, str, str]]:
    hits: list[tuple[str, str, str]] = []
    text_exts = {".ts", ".tsx", ".js", ".cjs", ".mjs", ".json", ".py", ".sh", ".md", ".yml", ".yaml", ".env", ".example", ".txt", ".command"}
    for path, arc in files:
        if path.suffix.lower() not in text_exts and path.name not in ("无",):
            continue
        try:
            text = path.read_text(encoding="utf-8", errors="ignore")
        except OSError:
            continue
        for pattern, label in SECRET_PATTERNS:
            m = pattern.search(text)
            if m:
                hits.append((arc, label, m.group(0)[:20] + "…"))
                break
    return hits


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def main() -> int:
    parser = argparse.ArgumentParser(description="打包干净的 macOS 分发包")
    parser.add_argument("--out", default=str(Path.home() / "Desktop"), help="输出目录，默认桌面")
    parser.add_argument("--name", default="", help="自定义包名（不含 .zip）")
    parser.add_argument("--allow-secrets", action="store_true", help="跳过密钥扫描（不推荐）")
    args = parser.parse_args()

    if not (ROOT / "local-workbench").exists():
        print(f"❌ 找不到工作台目录：{ROOT / 'local-workbench'}")
        return 1

    version_file = ROOT / "local-workbench" / "VERSION"
    version = version_file.read_text(encoding="utf-8").strip() if version_file.exists() else "unknown"
    stamp = datetime.now().strftime("%Y-%m-%d")
    out_dir = Path(args.out).expanduser().resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    base_name = args.name or f"良策新媒体工作台-Mac-v{version}-{stamp}"
    zip_path = out_dir / f"{base_name}.zip"

    files, notes = collect_files()
    for note in notes:
        print(f"· {note}")

    hits = scan_secrets(files)
    if hits and not args.allow_secrets:
        print("\n❌ 检测到疑似敏感信息，已停止打包：")
        for arc, label, preview in hits[:20]:
            print(f"   - {arc}（{label}）：{preview}")
        print("   请移除相关内容后重试，或确认无风险后加 --allow-secrets。")
        return 1

    total_bytes = 0
    if zip_path.exists():
        zip_path.unlink()
    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for path, arc in files:
            zf.write(path, arc)
            total_bytes += path.stat().st_size

    size_mb = zip_path.stat().st_size / 1024 / 1024
    digest = sha256_file(zip_path)
    print("\n✅ 打包完成")
    print(f"   包路径：{zip_path}")
    print(f"   版本：v{version}   文件数：{len(files)}   源大小：{total_bytes / 1024 / 1024:.2f} MB")
    print(f"   压缩包：{size_mb:.2f} MB")
    print(f"   SHA256：{digest}")
    print("\n已排除：node_modules / dist / data / logs / venv / browser_profiles / tasks.db / .env.local / 日志 等")
    return 0


if __name__ == "__main__":
    sys.exit(main())
