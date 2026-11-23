"""修正日历/时间列定位：按"星期表头"和"可滚动数字列"识别真实控件。"""

NEW = r'''def _find_calendar_js(note=""):
    return """() => {
        const all = Array.from(document.querySelectorAll('div, section, ul, table'));
        const cands = all.filter(el => {
            const t = (el.innerText || '').replace(/\\s+/g, '');
            return t.includes('一二三四五六') && t.includes('日');
        });
        if (!cands.length) return null;
        cands.sort((a, b) => (a.innerText || '').length - (b.innerText || '').length);
        return cands[0];
    }"""


def _calendar_dump(frame):
    try:
        return frame.evaluate("""() => {
            const all = Array.from(document.querySelectorAll('div, section, ul, table'));
            const cands = all.filter(el => {
                const t = (el.innerText || '').replace(/\\s+/g, '');
                return t.includes('一二三四五六') && t.includes('日');
            });
            if (!cands.length) return {found: false};
            cands.sort((a, b) => (a.innerText || '').length - (b.innerText || '').length);
            const cal = cands[0];
            return {
                found: true,
                cls: (cal.className || '').toString().slice(0, 80),
                text: (cal.innerText || '').replace(/\\s+/g, ' ').slice(0, 300),
            };
        }""") or {"found": False}
    except Exception as e:
        return {"found": False, "error": str(e)}


def _calendar_month(frame):
    try:
        return frame.evaluate("""() => {
            const all = Array.from(document.querySelectorAll('div, section, ul, table'));
            const cands = all.filter(el => {
                const t = (el.innerText || '').replace(/\\s+/g, '');
                return t.includes('一二三四五六') && t.includes('日');
            });
            if (!cands.length) return '';
            cands.sort((a, b) => (a.innerText || '').length - (b.innerText || '').length);
            const txt = (cands[0].innerText || '');
            const m = txt.match(/(\\d{4})\\s*年\\s*(\\d{1,2})\\s*月/);
            return m ? `${m[1]}-${m[2]}` : '';
        }""") or ""
    except Exception:
        return ""


def _shift_month(frame, go_next: bool) -> bool:
    return bool(frame.evaluate("""(next) => {
        const all = Array.from(document.querySelectorAll('div, section, ul, table'));
        const cands = all.filter(el => {
            const t = (el.innerText || '').replace(/\\s+/g, '');
            return t.includes('一二三四五六') && t.includes('日');
        });
        if (!cands.length) return false;
        cands.sort((a, b) => (a.innerText || '').length - (b.innerText || '').length);
        const cal = cands[0];
        const arrows = Array.from(cal.querySelectorAll('*')).filter(el => {
            const t = (el.innerText || '').trim();
            return el.children.length === 0 && ['<', '>', '‹', '›', '〈', '〉', '«', '»'].includes(t);
        });
        if (!arrows.length) return false;
        const el = next ? arrows[arrows.length - 1] : arrows[0];
        el.click();
        return true;
    }""", go_next))


def _pick_calendar_day(frame, day):
    return frame.evaluate("""(day) => {
        const all = Array.from(document.querySelectorAll('div, section, ul, table'));
        const cands = all.filter(el => {
            const t = (el.innerText || '').replace(/\\s+/g, '');
            return t.includes('一二三四五六') && t.includes('日');
        });
        if (!cands.length) return {ok: false, why: 'no-calendar'};
        cands.sort((a, b) => (a.innerText || '').length - (b.innerText || '').length);
        const cal = cands[0];
        const nodes = Array.from(cal.querySelectorAll('*')).filter(el =>
            el.children.length === 0 && (el.innerText || '').trim() === String(day));
        if (!nodes.length) {
            return {ok: false, why: 'no-cell',
                    text: (cal.innerText || '').replace(/\\s+/g, ' ').slice(0, 160)};
        }
        const ranked = nodes.map(el => {
            const cls = (el.className || '').toString();
            return {el, cls, skip: /disabled|gray|grey|prev|next|outside|other|empty/i.test(cls)};
        });
        const pick = ranked.find(item => !item.skip) || ranked[0];
        pick.el.scrollIntoView({block: 'center'});
        pick.el.click();
        return {ok: true, cls: pick.cls.slice(0, 50), candidates: nodes.length};
    }""", day) or {"ok": False, "why": "exception"}


def _click_time_box_list(frame):
    """点时刻框，让时/分两列滚动列表出现。"""
    return frame.evaluate("""() => {
        const inputs = Array.from(document.querySelectorAll('input'));
        const box = inputs.find(i => /^\\d{2}:\\d{2}$/.test((i.value || '').trim()));
        if (box) { box.scrollIntoView({block: 'center'}); box.click(); return {ok: true, via: 'input'}; }
        const leaf = Array.from(document.querySelectorAll('*')).find(el =>
            el.children.length === 0 && /^\\d{2}:\\d{2}$/.test((el.innerText || '').trim()));
        if (leaf) { leaf.scrollIntoView({block: 'center'}); leaf.click(); return {ok: true, via: 'leaf'}; }
        return {ok: false};
    }""")


def _click_time_column_item(frame, value):
    """在可滚动的数字列里点选时/分（日历格子不可滚动，借此排除）。"""
    return frame.evaluate("""(value) => {
        const scrollable = (el) => {
            let node = el;
            for (let i = 0; i < 6 && node; i += 1, node = node.parentElement) {
                const st = getComputedStyle(node);
                if (/(auto|scroll)/.test(st.overflowY) && node.scrollHeight > node.clientHeight + 10) {
                    return node;
                }
            }
            return null;
        };
        const leaves = Array.from(document.querySelectorAll('*')).filter(el =>
            el.children.length === 0 && (el.innerText || '').trim() === String(value));
        const inColumns = leaves
            .map(el => ({el, col: scrollable(el)}))
            .filter(item => item.col);
        if (!inColumns.length) return {ok: false, why: 'no-column-item', total: leaves.length};
        const item = inColumns[inColumns.length - 1];
        item.el.scrollIntoView({block: 'center'});
        item.el.click();
        return {ok: true, columns: inColumns.length};
    }""", value)


def _read_schedule_value_safe_f(frame):
    try:
        value = frame.evaluate("""() => {
            const inputs = Array.from(document.querySelectorAll('input'));
            const el = inputs.find(i => /\\d{4}-\\d{2}-\\d{2}/.test(i.value || ''));
            return el ? el.value : '';
        }""")
        return (value or "").strip()
    except Exception:
        return ""


def set_scheduled(page: Page, scheduled_at: str = None):
    """视频号定时发表（按 1-5 步）：
    1. 点「发表时间」输入框 → 弹出日历
    2. 日历里选日期
    3. 点时刻框（HH:MM）→ 弹出时/分滚动列
    4. 在列里滚动选择时、分
    5. 点空白处确认，再回读校验
    """
    if not scheduled_at:
        print("📅 不定时（立即发表）")
        return

    target = scheduled_at.strip()[:16]
    date_part, _, hm = target.partition(" ")
    year, month, day = date_part.split("-")
    hour, minute = hm.split(":")
    print(f"📅  设为定时发表: {target}")

    _scroll_page_to_bottom(page)
    time.sleep(0.8)
    frame = _form_frame(page)

    clicked = (_js_click_exact_text(frame, "label, span, div", "定时")
               or _js_click_exact_text(page.main_frame, "label, span, div", "定时"))
    if not clicked:
        raise RuntimeError("视频号：未找到「定时」选项")
    time.sleep(2)

    # 步骤1：点发表时间输入框
    opened = bool(frame.evaluate("""() => {
        const inputs = Array.from(document.querySelectorAll('input'));
        const box = inputs.find(i => /\\d{4}-\\d{2}-\\d{2}/.test(i.value || ''));
        if (!box) return false;
        box.scrollIntoView({block: 'center'});
        box.click();
        return true;
    }"""))
    if not opened:
        raise RuntimeError("视频号：未找到「发表时间」输入框")
    time.sleep(1.5)

    # 翻月到目标
    want = f"{year}-{int(month)}"
    for _ in range(4):
        cur = _calendar_month(frame)
        if cur == want:
            break
        go_next = True
        if cur:
            cy, cm = cur.split("-")
            go_next = (int(year), int(month)) > (int(cy), int(cm))
        if not _shift_month(frame, go_next):
            break
        time.sleep(0.8)

    # 步骤2：选日期
    picked = False
    for attempt in range(3):
        info = _pick_calendar_day(frame, day)
        time.sleep(1.2)
        value = _read_schedule_value_safe_f(frame)
        if value.startswith(date_part):
            picked = True
            print(f"   已选日期 {date_part}（第 {attempt + 1} 次点击生效）")
            break
        print(f"   日期未生效（当前 {value!r}）{info if not info.get('ok') else ''}")
    if not picked:
        raise RuntimeError(
            f"视频号：未能选中日期 {date_part}（当前 {_read_schedule_value_safe_f(frame)!r}，"
            f"日历={_calendar_dump(frame)}）"
        )

    # 步骤3：点时刻框
    time.sleep(0.8)
    timebox = _click_time_box_list(frame)
    if not timebox or not timebox.get("ok"):
        raise RuntimeError("视频号：未能点开时刻选择框")
    time.sleep(1.2)

    # 步骤4：选时、分
    for value in (str(int(hour)), str(int(minute))):
        ok = False
        for _ in range(3):
            res = _click_time_column_item(frame, value)
            time.sleep(0.8)
            if res and res.get("ok"):
                ok = True
                break
        if not ok:
            raise RuntimeError(f"视频号：未能选择时间 {value}")

    # 步骤5：点空白确认 + 回读
    _confirm_by_blank_click(page)
    time.sleep(1.2)
    final_value = _read_schedule_value_safe_f(frame)
    if not final_value.startswith(target):
        _confirm_by_blank_click(page)
        time.sleep(1)
        final_value = _read_schedule_value_safe_f(frame)
    if not final_value.startswith(target):
        raise RuntimeError(f"视频号定时校验失败（当前 {final_value!r}，期望 {target}）")
    print(f"✅ 视频号定时已设为 {final_value}")
'''
