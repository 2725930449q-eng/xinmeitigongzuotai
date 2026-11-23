"""替换 sph.set_scheduled 的实现：严格按 1-5 步走。"""

NEW = r'''def _js_leaf_click_text(frame, text, container=None):
    """在指定容器（或整个 frame）里，点击文本完全等于 text 的叶子元素。"""
    return frame.evaluate("""([text, useContainer]) => {
        const roots = useContainer
            ? Array.from(document.querySelectorAll('div')).filter(el => {
                  const t = el.innerText || '';
                  return /\\d{4}\\s*年/.test(t) && /\\d{1,2}\\s*月/.test(t);
              }).slice(-1)
            : [document.body];
        if (!roots.length) return false;
        const root = roots[0];
        const nodes = Array.from(root.querySelectorAll('*')).filter(el => {
            if (el.children.length > 0) return false;
            return (el.innerText || '').trim() === String(text);
        });
        if (!nodes.length) return false;
        const el = nodes[nodes.length - 1];
        el.scrollIntoView({block: 'center'});
        el.click();
        return true;
    }""", [text, container])


def _calendar_dump(frame):
    """失败时把日历面板内容打出来，方便定位。"""
    try:
        info = frame.evaluate("""() => {
            const panels = Array.from(document.querySelectorAll('div')).filter(el => {
                const t = el.innerText || '';
                return /\\d{4}\\s*年/.test(t) && /\\d{1,2}\\s*月/.test(t);
            });
            if (!panels.length) return {found: false};
            const panel = panels[panels.length - 1];
            return {
                found: true,
                cls: (panel.className || '').toString().slice(0, 100),
                text: (panel.innerText || '').replace(/\\s+/g, ' ').slice(0, 400),
            };
        }""")
        return info or {"found": False}
    except Exception as e:
        return {"found": False, "error": str(e)}


def _pick_calendar_day(frame, day):
    """点日历里的某一天。优先当前月份（非灰色/非禁用）的格子。"""
    result = frame.evaluate("""(day) => {
        const panels = Array.from(document.querySelectorAll('div')).filter(el => {
            const t = el.innerText || '';
            return /\\d{4}\\s*年/.test(t) && /\\d{1,2}\\s*月/.test(t);
        });
        if (!panels.length) return {ok: false, why: 'no-panel'};
        const panel = panels[panels.length - 1];
        const nodes = Array.from(panel.querySelectorAll('*')).filter(el => {
            if (el.children.length > 0) return false;
            return (el.innerText || '').trim() === String(day);
        });
        if (!nodes.length) return {ok: false, why: 'no-cell'};
        const ranked = nodes.map(el => {
            const cls = (el.className || '').toString();
            const disabled = /disabled|gray|grey|prev|next|outside|other/i.test(cls);
            return {el, cls, disabled};
        });
        const pick = ranked.find(item => !item.disabled) || ranked[0];
        pick.el.scrollIntoView({block: 'center'});
        pick.el.click();
        return {ok: true, cls: pick.cls.slice(0, 60), candidates: nodes.length};
    }""", day)
    return result or {"ok": False, "why": "exception"}


def _click_time_box(frame):
    """步骤3：点「发表时间」右侧的时刻框（16:00），不是「时间」两个字。"""
    return frame.evaluate("""() => {
        const inputs = Array.from(document.querySelectorAll('input'));
        const box = inputs.find(i => /^\\d{2}:\\d{2}$/.test((i.value || '').trim()));
        if (box) {
            box.scrollIntoView({block: 'center'});
            box.click();
            return {ok: true, via: 'input', value: box.value};
        }
        // 兜底：找文本形如 16:00 的叶子节点
        const leaf = Array.from(document.querySelectorAll('*')).find(el =>
            el.children.length === 0 && /^\\d{2}:\\d{2}$/.test((el.innerText || '').trim()));
        if (leaf) {
            leaf.scrollIntoView({block: 'center'});
            leaf.click();
            return {ok: true, via: 'leaf', value: (leaf.innerText || '').trim()};
        }
        return {ok: false};
    }""")


def _pick_time_item(frame, value):
    """步骤4：在时/分两列里点选目标值（列很长需要滚动）。"""
    return frame.evaluate("""(value) => {
        const leafNumbers = Array.from(document.querySelectorAll('*')).filter(el => {
            if (el.children.length > 0) return false;
            const t = (el.innerText || '').trim();
            return /^\\d{1,2}$/.test(t) && t === String(value);
        });
        if (!leafNumbers.length) return {ok: false, why: 'no-item'};
        const el = leafNumbers[leafNumbers.length - 1];
        el.scrollIntoView({block: 'center'});
        el.click();
        return {ok: true, count: leafNumbers.length};
    }""", value)


def _read_schedule_value_safe(page, frame):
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
    """视频号定时发表，严格按 1-5 步：
    1. 点「发表时间」输入框 → 弹出日历
    2. 在日历里选日期
    3. 点时刻框（16:00）→ 弹出时/分两列
    4. 上下滚动选择时、分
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

    # 选「定时」
    clicked = (_js_click_exact_text(frame, "label, span, div", "定时")
               or _js_click_exact_text(page.main_frame, "label, span, div", "定时"))
    if not clicked:
        raise RuntimeError("视频号：未找到「定时」选项")
    time.sleep(2)

    # 步骤1：点发表时间输入框，弹出日历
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

    # 翻到目标月份（标题里年/月不对就点箭头）
    for _ in range(4):
        header = frame.evaluate("""() => {
            const panels = Array.from(document.querySelectorAll('div')).filter(el => {
                const t = el.innerText || '';
                return /\\d{4}\\s*年/.test(t) && /\\d{1,2}\\s*月/.test(t);
            });
            if (!panels.length) return '';
            const txt = panels[panels.length - 1].innerText || '';
            const m = txt.match(/(\\d{4})\\s*年\\s*(\\d{1,2})\\s*月/);
            return m ? `${m[1]}-${m[2]}` : '';
        }""") or ""
        want = f"{year}-{int(month)}"
        if header == want:
            break
        go_next = True
        if header:
            cur_y, cur_m = header.split("-")
            go_next = (int(year), int(month)) > (int(cur_y), int(cur_m))
        stepped = frame.evaluate("""(next) => {
            const panels = Array.from(document.querySelectorAll('div')).filter(el => {
                const t = el.innerText || '';
                return /\\d{4}\\s*年/.test(t) && /\\d{1,2}\\s*月/.test(t);
            });
            if (!panels.length) return false;
            const panel = panels[panels.length - 1];
            const arrows = Array.from(panel.querySelectorAll('*')).filter(el =>
                el.children.length === 0 && ['<', '>', '‹', '›', '〈', '〉'].includes((el.innerText || '').trim()));
            if (!arrows.length) return false;
            const el = next ? arrows[arrows.length - 1] : arrows[0];
            el.click();
            return true;
        }""", go_next)
        if not stepped:
            break
        time.sleep(0.8)

    # 步骤2：选日期（点完回读确认）
    picked = False
    for attempt in range(3):
        info = _pick_calendar_day(frame, day)
        time.sleep(1.2)
        value = _read_schedule_value_safe(page, frame)
        if value.startswith(date_part):
            picked = True
            print(f"   已选日期 {date_part}（第 {attempt + 1} 次点击生效）")
            break
        print(f"   日期未生效（当前 {value!r}），重试")
    if not picked:
        dump = _calendar_dump(frame)
        raise RuntimeError(
            f"视频号：未能选中日期 {date_part}（当前 {_read_schedule_value_safe(page, frame)!r}，"
            f"日历={dump}）"
        )

    # 步骤3：点时刻框，弹出时/分两列
    time.sleep(0.8)
    timebox = _click_time_box(frame)
    if not timebox or not timebox.get("ok"):
        raise RuntimeError("视频号：未能点开时刻选择框")
    print(f"   已点开时刻框（当前 {timebox.get('value')}）")
    time.sleep(1.2)

    # 步骤4：分别选时、分
    for value in (str(int(hour)), str(int(minute))):
        ok = False
        for _ in range(3):
            res = _pick_time_item(frame, value)
            time.sleep(0.8)
            if res and res.get("ok"):
                ok = True
                break
        if not ok:
            raise RuntimeError(f"视频号：未能选择时间 {value}")

    # 步骤5：点空白处确认，然后回读
    _confirm_by_blank_click(page)
    time.sleep(1.2)

    final_value = _read_schedule_value_safe(page, frame)
    if not final_value.startswith(target):
        # 再给一次空白点击的机会
        _confirm_by_blank_click(page)
        time.sleep(1)
        final_value = _read_schedule_value_safe(page, frame)
    if not final_value.startswith(target):
        raise RuntimeError(f"视频号定时校验失败（当前 {final_value!r}，期望 {target}）")
    print(f"✅ 视频号定时已设为 {final_value}")
'''
