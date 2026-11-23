"""v3：全部用真实鼠标点击（JS 只负责算坐标），符合控件交互要求。"""

NEW = r'''def _center_of(frame, js, arg=None):
    """执行 JS 返回元素中心坐标 [x, y]，找不到返回 None。"""
    try:
        return frame.evaluate(js, arg)
    except Exception:
        return None


def _click_at(page: Page, point) -> bool:
    if not point or len(point) != 2:
        return False
    try:
        page.mouse.move(point[0], point[1])
        time.sleep(0.15)
        page.mouse.click(point[0], point[1])
        return True
    except Exception:
        return False


def _schedule_input_point(frame):
    return _center_of(frame, """() => {
        const vis = el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
        const input = Array.from(document.querySelectorAll('input')).find(i =>
            /\\d{4}-\\d{2}-\\d{2}/.test(i.value || '') && vis(i));
        if (!input) return null;
        input.scrollIntoView({block: 'center'});
        const r = input.getBoundingClientRect();
        return [r.left + r.width / 2, r.top + r.height / 2];
    }""")


def _calendar_visible(frame) -> bool:
    try:
        count = frame.evaluate("""() => {
            const vis = el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
            return Array.from(document.querySelectorAll('*')).filter(el =>
                el.children.length === 0 && /^\\d{1,2}$/.test((el.innerText || '').trim()) && vis(el)).length;
        }""")
        return (count or 0) >= 15
    except Exception:
        return False


def _calendar_point(frame, day):
    return _center_of(frame, """(day) => {
        const vis = el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
        const all = Array.from(document.querySelectorAll('div, section, ul, table'));
        const cands = all.filter(el => {
            const t = (el.innerText || '').replace(/\\s+/g, '');
            return t.includes('一二三四五六') && t.includes('日');
        });
        if (!cands.length) return null;
        cands.sort((a, b) => (a.innerText || '').length - (b.innerText || '').length);
        const cal = cands[0];
        const cells = Array.from(cal.querySelectorAll('*')).filter(el =>
            el.children.length === 0 && (el.innerText || '').trim() === String(day) && vis(el));
        if (!cells.length) return null;
        const ranked = cells.map(el => {
            const cls = (el.className || '').toString();
            return {el, skip: /disabled|gray|grey|prev|next|outside|other/i.test(cls)};
        });
        const pick = ranked.find(item => !item.skip) || ranked[0];
        const r = pick.el.getBoundingClientRect();
        return [r.left + r.width / 2, r.top + r.height / 2];
    }""", day)


def _month_title(frame) -> str:
    try:
        return frame.evaluate("""() => {
            const all = Array.from(document.querySelectorAll('div, section, ul, table'));
            const cands = all.filter(el => {
                const t = (el.innerText || '').replace(/\\s+/g, '');
                return t.includes('一二三四五六') && t.includes('日');
            });
            if (!cands.length) return '';
            cands.sort((a, b) => (a.innerText || '').length - (b.innerText || '').length);
            const m = (cands[0].innerText || '').match(/(\\d{4})\\s*年\\s*(\\d{1,2})\\s*月/);
            return m ? `${m[1]}-${m[2]}` : '';
        }""") or ""
    except Exception:
        return ""


def _shift_month_click(page, frame, go_next: bool) -> bool:
    point = _center_of(frame, """(next) => {
        const vis = el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
        const all = Array.from(document.querySelectorAll('div, section, ul, table'));
        const cands = all.filter(el => {
            const t = (el.innerText || '').replace(/\\s+/g, '');
            return t.includes('一二三四五六') && t.includes('日');
        });
        if (!cands.length) return null;
        cands.sort((a, b) => (a.innerText || '').length - (b.innerText || '').length);
        const cal = cands[0];
        const arrows = Array.from(cal.querySelectorAll('*')).filter(el => {
            const t = (el.innerText || '').trim();
            return el.children.length === 0 && ['<', '>', '‹', '›', '〈', '〉'].includes(t) && vis(el);
        });
        if (!arrows.length) return null;
        const el = next ? arrows[arrows.length - 1] : arrows[0];
        const r = el.getBoundingClientRect();
        return [r.left + r.width / 2, r.top + r.height / 2];
    }""", go_next)
    return _click_at(page, point)


def _time_box_point(frame):
    """日历底部「时间 16:00」里的时刻框。"""
    return _center_of(frame, """() => {
        const vis = el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
        const leaves = Array.from(document.querySelectorAll('*')).filter(el =>
            el.children.length === 0 && /^\\d{1,2}:\\d{2}$/.test((el.innerText || '').trim()) && vis(el));
        if (!leaves.length) return null;
        const el = leaves[leaves.length - 1];
        const r = el.getBoundingClientRect();
        return [r.left + r.width / 2, r.top + r.height / 2];
    }""")


def _time_item_point(frame, value):
    """时/分滚动列里的具体数字。"""
    return _center_of(frame, """(value) => {
        const vis = el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
        const leaves = Array.from(document.querySelectorAll('*')).filter(el =>
            el.children.length === 0 && (el.innerText || '').trim() === String(value) && vis(el));
        if (!leaves.length) return null;
        const scored = leaves.map(el => {
            let node = el;
            let best = 0;
            for (let i = 0; i < 5 && node; i += 1, node = node.parentElement) {
                const nums = Array.from(node.querySelectorAll('*')).filter(x =>
                    x.children.length === 0 && /^\\d{1,2}$/.test((x.innerText || '').trim())).length;
                best = Math.max(best, nums);
            }
            const r = el.getBoundingClientRect();
            return {el, nums: best, r};
        });
        const inColumn = scored.filter(s => s.nums >= 8);
        const pick = (inColumn.length ? inColumn : scored).pop();
        pick.el.scrollIntoView({block: 'center'});
        const r = pick.el.getBoundingClientRect();
        return [r.left + r.width / 2, r.top + r.height / 2];
    }""", value)


def set_scheduled(page: Page, scheduled_at: str = None):
    """视频号定时（1-5 步，全部真实鼠标点击）：
    1 点发表时间 → 2 选日期 → 3 点时刻框 → 4 选时分 → 5 点空白确认后回读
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
    ok = _js_click_exact_text(frame, "label, span, div", "定时")
    if not ok:
        ok = _js_click_exact_text(page.main_frame, "label, span, div", "定时")
    if not ok:
        raise RuntimeError("视频号：未找到「定时」选项")
    time.sleep(2)

    # 步骤1：真实点击发表时间输入框，弹出日历
    opened = False
    for _ in range(3):
        point = _schedule_input_point(frame)
        if _click_at(page, point):
            time.sleep(1.5)
            if _calendar_visible(frame):
                opened = True
                break
    if not opened:
        raise RuntimeError("视频号：点「发表时间」后日历没有弹出")
    print("   日历已弹出")

    # 翻月
    want = f"{year}-{int(month)}"
    for _ in range(4):
        cur = _month_title(frame)
        if cur == want:
            break
        go_next = True
        if cur:
            cy, cm = cur.split("-")
            go_next = (int(year), int(month)) > (int(cy), int(cm))
        if not _shift_month_click(page, frame, go_next):
            break
        time.sleep(1)

    # 步骤2：点日期
    picked = False
    for attempt in range(3):
        point = _calendar_point(frame, day)
        if not _click_at(page, point):
            time.sleep(1)
            continue
        time.sleep(1.2)
        value = _read_schedule_value_safe_f(frame)
        if value.startswith(date_part):
            picked = True
            print(f"   已选日期 {date_part}（第 {attempt + 1} 次生效）")
            break
    if not picked:
        raise RuntimeError(
            f"视频号：未能选中日期 {date_part}（当前 {_read_schedule_value_safe_f(frame)!r}）"
        )

    # 日历可能因选日期而关闭，重新打开以便点时刻框
    if not _calendar_visible(frame):
        _click_at(page, _schedule_input_point(frame))
        time.sleep(1.5)

    # 步骤3：点时刻框
    tb = _time_box_point(frame)
    if not tb:
        raise RuntimeError("视频号：日历里找不到时刻框（HH:MM）")
    _click_at(page, tb)
    time.sleep(1.5)

    # 步骤4：选时、分
    for value in (str(int(hour)), str(int(minute))):
        done = False
        for _ in range(3):
            point = _time_item_point(frame, value)
            if _click_at(page, point):
                time.sleep(0.8)
                done = True
                break
        if not done:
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
