"""把新的 set_scheduled 实现替换进 sph.py。"""
from pathlib import Path

root = Path(__file__).resolve().parent.parent
sph = root / "publish" / "sph.py"
new_file = Path(__file__).resolve().parent / "_new_set_scheduled.py"

text = sph.read_text(encoding="utf-8")
raw = new_file.read_text(encoding="utf-8")
start = raw.index("NEW = r'''") + len("NEW = r'''")
end = raw.rindex("'''")
replacement = raw[start:end]

begin = text.index("def set_scheduled(page: Page, scheduled_at: str = None):")
finish = text.index("def _scroll_page_to_bottom(page: Page) -> None:")
updated = text[:begin] + replacement + "\n\n" + text[finish:]

sph.write_text(updated, encoding="utf-8")
print("replaced, new length:", len(updated))
