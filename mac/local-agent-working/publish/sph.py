"""
视频号自动发布模块
基于《良策AI工作台自动化发布流程规格》第8章走查结果
关键差异：登录态脆弱、发表即公开、定时选完点页面空白处确认
"""
from playwright.sync_api import sync_playwright, BrowserContext, Page
from pathlib import Path
import subprocess
import os
import time

BROWSER_DATA_DIR = Path(__file__).parent.parent / "browser_data_sph"
PLATFORM_URL = "https://channels.weixin.qq.com/platform"
CREATE_URL = "https://channels.weixin.qq.com/platform/post/create"
LIST_URL = "https://channels.weixin.qq.com/platform/post/list"


def _kill_profile_chrome(profile_dir: str) -> None:
    """启动前清掉占用该 profile 的残留 Chrome，否则会报"会话已在另一个会话中打开"。"""
    if not profile_dir:
        return
    try:
        subprocess.run(
            [
                "powershell.exe", "-NoProfile", "-Command",
                "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*"
                + profile_dir.replace("\\", "\\\\").replace("'", "''")
                + "*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }",
            ],
            capture_output=True, timeout=20,
        )
        time.sleep(1.5)
    except Exception:
        pass
    # Chrome 崩退会留下单例锁，不清掉会一直报"会话已在另一个会话中打开"
    for name in ("SingletonLock", "SingletonCookie", "SingletonSocket"):
        try:
            (Path(profile_dir) / name).unlink()
        except Exception:
            pass


def _launch_once(pw, data_dir, headless: bool, channel: str | None):
    """按指定 channel 启动持久化 context；channel=None 表示用 Playwright 自带 Chromium。"""
    kwargs = dict(
        user_data_dir=str(data_dir),
        headless=headless,
        no_viewport=True,
        args=[
            "--disable-blink-features=AutomationControlled",
            "--test-type",
            "--deny-permission-prompts",
            "--window-size=1920,1080",
            "--use-fake-ui-for-media-stream",
        ],
    )
    if channel:
        kwargs["channel"] = channel
    return pw.chromium.launch_persistent_context(**kwargs)


def launch_context(headless: bool = False, profile_dir: str = None) -> tuple:
    """启动持久化 context。

    优先用系统已装的 Chrome（channel=chrome）；便携版目标机器可能没装 Chrome，
    这时自动回退到包内自带的 Chromium（PLAYWRIGHT_BROWSERS_PATH 指向便携版 browsers 目录）。
    返回 (playwright, context, page)
    """
    data_dir = Path(profile_dir) if profile_dir else BROWSER_DATA_DIR
    data_dir.mkdir(parents=True, exist_ok=True)
    pw = sync_playwright().start()
    try:
        context = _launch_once(pw, data_dir, headless, "chrome")
    except Exception as chrome_error:  # noqa: BLE001
        print(f"⚠️  系统 Chrome 启动失败，改用内置 Chromium：{chrome_error}")
        try:
            context = _launch_once(pw, data_dir, headless, None)
        except Exception as chromium_error:  # noqa: BLE001
            try:
                pw.stop()
            except Exception:  # noqa: BLE001
                pass
            raise RuntimeError(
                f"浏览器启动失败：系统 Chrome（{chrome_error}）；"
                f"内置 Chromium（{chromium_error}）。"
                "请确认已安装 Chrome，或使用带内置浏览器的便携版。"
            )

    page = context.pages[0] if context.pages else context.new_page()
    return pw, context, page


def _scroll_click(page: Page, locator, timeout: int = 8000) -> bool:
    """视频号发表页较长，元素常在视口外，先滚动再点击。"""
    try:
        locator.scroll_into_view_if_needed(timeout=timeout)
        time.sleep(0.4)
    except Exception:
        pass
    try:
        locator.click(timeout=timeout)
        return True
    except Exception as e:
        print(f"   点击失败: {e}")
        return False


def _confirm_by_blank_click(page: Page):
    """视频号定时没有确认按钮，必须点页面空白处让选择生效。"""
    try:
        page.mouse.click(8, 8)
    except Exception:
        pass
    time.sleep(1)

def _all_text(page: Page) -> str:
    """把主页面和所有 iframe 的可见文本合起来，避免只查主 frame 漏判。"""
    parts = []
    for frame in page.frames:
        try:
            parts.append(frame.inner_text("body"))
        except Exception:
            continue
    return "\n".join(parts)


def check_login(page: Page) -> bool:
    """视频号登录检测：必须先排除登录遮罩，再看后台特征。

    只看 URL 会误判：未登录时 /platform 会显示营销落地页 + 二维码弹窗，
    落地页里也含"发表视频"等词，不能当作已登录。
    """
    page.goto(PLATFORM_URL, wait_until="domcontentloaded")
    time.sleep(3)
    url = page.url
    if "/login" in url:
        return False

    try:
        text = _all_text(page)
    except Exception:
        return False

    # 1) 登录遮罩优先判掉（这是最可靠的未登录信号）
    for marker in ("登录视频号助手", "微信扫一扫", "扫码登录", "请使用微信扫一扫"):
        if marker in text:
            return False
    # 2) 营销落地页
    if "一站式服务" in text and "让创作更简单" in text:
        return False
    # 3) 会话过期
    if "登录已过期" in text or "二维码已失效" in text:
        return False
    # 4) 没有视频号的账号
    if "未开通视频号" in text or "开通视频号" in text:
        return False

    # 5) 必须能看到后台特征才算登录
    for marker in ("视频管理", "发表视频", "视频号ID", "昨日数据"):
        if marker in text:
            return True
    return False


def _logged_in_now(page: Page) -> bool:
    """不跳转，判断当前上下文里是否已有登录后的视频号页面。

    扫码后可能在新标签页打开后台，所以要遍历所有页面，不能只看原来那一个。
    """
    pages = []
    try:
        pages = list(page.context.pages)
    except Exception:
        pages = [page]
    for item in pages:
        try:
            url = item.url or ""
        except Exception:
            continue
        if "channels.weixin.qq.com" in url and "/login" not in url:
            return True
    return False



def read_identity(page: Page) -> dict:
    """仅在视频号后台的账号区域找可见昵称；候选冲突时不猜。"""
    from urllib.parse import urlsplit
    page.goto(PLATFORM_URL, wait_until='domcontentloaded')
    previous = set()
    for _ in range(12):
        page.wait_for_timeout(650)
        names = set()
        for frame in page.frames:
            if urlsplit(frame.url).hostname != 'channels.weixin.qq.com':
                continue
            try:
                names.update(frame.evaluate(r'''() => {
                  const fields = '[class*=nickname i],[class*=nick-name i],[class*=user-name i],[class*=username i],[class*=account-name i],[class*=finder-name i],[data-testid="nickname"],.name';
                  const area = 'header,[class*=account i],[class*=user-info i],[class*=userinfo i],[class*=profile i],[class*=finder-info i]';
                  const result = [];
                  for (const el of document.querySelectorAll(fields)) {
                    if (!el.getClientRects().length || getComputedStyle(el).visibility !== 'visible' || el.closest('button,[role=button],nav,article,[class*=comment i]')) continue;
                    let card = el.parentElement, anchored = false;
                    for (let i=0; card && card !== document.body && i<5; i++,card=card.parentElement) {
                      if (card.innerText?.length < 500 && /视频号ID\s*[:：]/.test(card.innerText)) { anchored=true; break; }
                    }
                    if (!anchored && !el.closest(area)) continue;
                    const copy = el.cloneNode(true);
                    copy.querySelectorAll('button,[role=button],svg,[class*=certif i],[class*=badge i]').forEach(n=>n.remove());
                    const text = copy.textContent.trim();
                    if (text && !/[\r\n]|视频号ID[:：]|申请认证|账号设置|认证信息/.test(text)) result.push(text);
                  }
                  return result;
                }'''))
            except Exception:
                names.clear()
                break
        if len(names) == 1 and names == previous:
            return {'nickname': next(iter(names))}
        previous = names
    return {'nickname': ''}

def ensure_login(page: Page, timeout_seconds: int = 300, on_wait=None, should_abort=None):
    if check_login(page):
        print("✅ 视频号已登录")
        return
    print("⏳ 视频号未登录，请在浏览器里扫码（微信APP扫）...")
    if on_wait:
        try:
            on_wait()
        except Exception:
            pass
    # 只打开一次，之后纯轮询当前页面，避免反复刷新
    page.goto(PLATFORM_URL, wait_until="domcontentloaded")
    loops = max(1, int(timeout_seconds) // 3)
    for i in range(loops):
        if should_abort and should_abort():
            raise RuntimeError("用户已取消")
        time.sleep(3)
        if _logged_in_now(page):
            print("✅ 视频号登录成功")
            return
        # 兜底：每 15 次（约 45 秒）真正跳转确认一次，避免只靠 URL 判断漏检
        if i > 0 and i % 15 == 0:
            try:
                if check_login(page):
                    print("✅ 视频号登录成功（跳转确认）")
                    return
            except Exception:
                # 扫码刚完成时页面会自己跳转，此时再 goto 会互相打断，
                # 属于正常竞态，忽略并继续等待即可。
                pass
        print(f"   等待扫码... ({i+1}/{loops})")
    raise TimeoutError("视频号扫码超时")


def upload_video(page: Page, video_path: str):
    """上传视频"""
    print(f"📤 上传视频: {video_path}")
    page.goto(CREATE_URL, wait_until="domcontentloaded")

    # 等页面内容真正加载出来（"发表动态"标题出现）
    print("   等待页面加载...")
    for i in range(30):
        time.sleep(1)
        if page.locator("text=发表动态").count() > 0:
            print(f"   页面已加载（{i}秒）")
            break
    else:
        print("⚠️ 30秒内页面内容未加载")

    time.sleep(3)

    # 先处理"将此次编辑保留?"弹窗
    try:
        if page.locator("text=将此次编辑保留").count() > 0:
            print("   发现草稿弹窗，点取消...")
            page.locator("button:has-text('取消'), button:has-text('不保留')").first.click(timeout=3000)
            time.sleep(1)
    except Exception:
        pass

    # 直接用 set_input_files 注入文件（上次验证过这个方式能触发上传）
    print("   注入视频文件...")
    try:
        file_input = page.locator("input[type='file']").first
        file_input.wait_for(state="attached", timeout=10000)
        file_input.set_input_files(video_path)
        print("   文件已注入")
    except Exception as e:
        print(f"   注入失败: {e}")
        raise

    # 上传开始标志：出现"封面预览"文字
    started = False
    for i in range(30):
        time.sleep(1)
        if page.locator("text=封面预览").count() > 0:
            print(f"   上传已开始（{i}秒，封面预览出现）")
            started = True
            break
    if not started:
        print("⚠️ 30秒内未检测到'封面预览'")

    # 上传完成标志：出现"删除"按钮
    closed_hits = 0
    for i in range(180):
        time.sleep(2)
        # 浏览器被关闭/崩溃时必须立刻失败，否则会一直空转到超时
        try:
            if page.is_closed():
                raise RuntimeError("视频号：浏览器已被关闭，上传中断")
        except RuntimeError:
            raise
        except Exception:
            closed_hits += 1
            if closed_hits >= 3:
                raise RuntimeError("视频号：浏览器连接已断开，上传中断")
        try:
            if page.locator("button:has-text('删除')").count() > 0:
                time.sleep(3)
                print(f"✅ 上传完成（删除按钮已出现）")
                return
        except Exception:
            closed_hits += 1
            if closed_hits >= 3:
                raise RuntimeError("视频号：浏览器连接已断开，上传中断")
        if i % 10 == 0:
            print(f"   上传中... ({i*2}秒)")
    raise TimeoutError("视频号上传超时")


def _get_micro_frame(page: Page):
    """视频号用 wujie 微前端，封面弹窗在 /micro/ 子应用 frame 里"""
    for f in page.frames:
        if "/micro/" in f.url:
            return f
    return page.main_frame


def _find_confirm_btn(micro):
    """在 micro frame 内用 JS 定位'确认'按钮（wujie 子应用里 Playwright locator 定位失效）。
    返回 (是否可见, 是否找到)。"""
    return micro.evaluate('''
        (() => {
            const btns = Array.from(document.querySelectorAll('button'));
            const b = btns.find(x => x.innerText.trim() === '确认' && x.className.includes('primary'))
                  || btns.find(x => x.innerText.trim() === '确认');
            if (!b) return {found: false, visible: false};
            const r = b.getBoundingClientRect();
            const visible = getComputedStyle(b).display !== 'none' && r.height > 0 && !b.disabled;
            return {found: true, visible: visible, disabled: b.disabled};
        })()
    ''')


def set_cover(page: Page):
    """封面设置（wujie 微前端，弹窗在 /micro/ 子应用 frame 内）：
    1) 鼠标坐标点击 .edit-btn 中心（locator.click 被封面图拦截、dispatch_event 是合成事件触发不了 wujie）
    2) micro frame 内轮询到'确认'按钮可见后，JS .click()（该 frame 里 Playwright locator 定位失效）
    3) 等确认按钮不可见（弹窗关闭）"""
    print("🖼️  设置封面")
    try:
        # 等封面预览生成（.edit-btn 元素出现）
        print("   等待封面生成...")
        btn = page.locator(".edit-btn").first
        btn.wait_for(state="attached", timeout=15000)
        try:
            btn.scroll_into_view_if_needed(timeout=8000)
            time.sleep(0.5)
        except Exception:
            pass
        time.sleep(2)
        print("   封面编辑按钮已出现")

        # 用真实鼠标坐标点击 .edit-btn 中心（穿透 wujie，触发子应用弹窗）
        box = btn.bounding_box()
        cx = box["x"] + box["width"] / 2
        cy = box["y"] + box["height"] / 2
        page.mouse.click(cx, cy)
        print(f"   已鼠标点击编辑按钮({round(cx)},{round(cy)})")

        # 弹窗在 micro 子应用 frame 里，轮询等"确认"按钮可见
        micro = _form_frame(page)
        visible = False
        for i in range(15):
            time.sleep(1)
            try:
                st = _find_confirm_btn(micro)
                if st["found"] and st["visible"]:
                    visible = True
                    print(f"   封面弹窗确认按钮已可见（{i}秒）")
                    break
            except Exception:
                pass
        if not visible:
            print("⚠️ 确认按钮未出现或不可见，跳过封面")
            return

        # JS 点击确认按钮（wujie 子应用内 locator 失效，用 evaluate 触发原生 click）
        clicked = micro.evaluate('''
            (() => {
                const btns = Array.from(document.querySelectorAll('button'));
                const b = btns.find(x => x.innerText.trim() === '确认' && x.className.includes('primary'))
                        || btns.find(x => x.innerText.trim() === '确认');
                if (!b) return false;
                b.scrollIntoView({block: 'center'});
                b.click();
                return true;
            })()
        ''')
        print(f"   已点击确认（JS click={clicked}）")

        # 等弹窗关闭：确认按钮变回不可见
        for i in range(10):
            time.sleep(1)
            try:
                st = _find_confirm_btn(micro)
                if not st["found"] or not st["visible"]:
                    print(f"   弹窗已关闭（{i}秒）")
                    break
            except Exception:
                pass
        time.sleep(1)
        print("✅ 封面已设")
    except Exception as e:
        print(f"   封面设置失败: {e}")
        try:
            page.keyboard.press("Escape")
            time.sleep(1)
        except Exception:
            pass


def fill_description(page: Page, title: str = "", tags: list = None):
    """视频号：标题和话题都写进「视频描述」同一个框，标题在前、话题在后。

    短标题留空不填（工作台不使用该字段）。
    """
    tag_text = " ".join(
        f"#{str(t).strip().lstrip('#')}" for t in (tags or []) if str(t).strip()
    )
    full_text = " ".join(x for x in [(title or "").strip(), tag_text] if x)
    if not full_text:
        print("✏️  无标题与话题，跳过")
        return
    print(f"✏️  填视频描述（标题+话题）: {full_text[:40]}...")
    try:
        desc_input = page.locator("textarea[placeholder*='添加描述'], div[placeholder*='添加描述'], [data-placeholder*='添加描述']").first
        desc_input.click()
        desc_input.fill(full_text)
        print("✅ 视频描述已填（标题在前，话题在后）")
    except Exception as e:
        print(f"   描述填写失败: {e}")


def _js_click_exact_text(frame, selector: str, text: str) -> bool:
    """在指定 frame 内按「文本完全相等」点击元素（避免命中"不定时"）。"""
    try:
        return bool(frame.evaluate(
            """([sel, txt]) => {
                const els = Array.from(document.querySelectorAll(sel));
                const el = els.find(x => ((x.innerText || x.textContent || '').trim()) === txt);
                if (!el) return false;
                el.click();
                return true;
            }""",
            [selector, text],
        ))
    except Exception:
        return False


def _find_schedule_input(page: Page):
    """定位「发表时间」输入框：优先 placeholder，退化为按当前值格式匹配。"""
    loc = page.locator("input[placeholder*='发表时间'], input[placeholder*='请选择']").first
    if loc.count() > 0:
        return loc

    handle = page.evaluate_handle(
        """() => {
            const inputs = Array.from(document.querySelectorAll('input'));
            return inputs.find(i => /^\\d{4}-\\d{2}-\\d{2}/.test(i.value || '')) || null;
        }"""
    )
    element = handle.as_element()
    return element


def _eval_any(page: Page, micro, script: str, arg=None):
    """视频号控件可能在 micro 子应用 frame，也可能在主 frame，两边都试。"""
    for frame in (micro, page.main_frame):
        try:
            return frame.evaluate(script, arg)
        except Exception:
            continue
    return None


def _read_schedule_value(page: Page, micro) -> str:
    """读取「发表时间」当前值（该输入框只读，只能由选择器写入）。"""
    value = _eval_any(page, micro, """() => {
        const inputs = Array.from(document.querySelectorAll('input'));
        const el = inputs.find(i => /^\\d{4}-\\d{2}-\\d{2}/.test(i.value || ''));
        return el ? el.value : '';
    }""")
    return (value or "").strip()


def _open_schedule_panel(page: Page, micro) -> bool:
    """点击「发表时间」输入框，展开日历+时间面板。"""
    opened = _eval_any(page, micro, """() => {
        const inputs = Array.from(document.querySelectorAll('input'));
        const el = inputs.find(i => /^\\d{4}-\\d{2}-\\d{2}/.test(i.value || ''));
        if (!el) return false;
        el.scrollIntoView({block: 'center'});
        el.click();
        el.dispatchEvent(new MouseEvent('mousedown', {bubbles: true}));
        el.dispatchEvent(new MouseEvent('mouseup', {bubbles: true}));
        return true;
    }""")
    return bool(opened)


def _click_calendar_day(page: Page, micro, day: str) -> bool:
    """点日历中的目标日期；返回是否点击到了候选格。"""
    return bool(_eval_any(page, micro, """(day) => {
        const wanted = String(parseInt(day, 10));
        const cells = Array.from(document.querySelectorAll(
            '[class*="picker"] td, [class*="picker"] [class*="day"], [class*="calendar"] td'
        ));
        const hit = cells.find(x => {
            const txt = (x.innerText || x.textContent || '').trim();
            const cls = (x.className || '').toString().toLowerCase();
            if (txt !== wanted) return false;
            if (/disabled|prev|next|other|grey|gray/.test(cls)) return false;
            return true;
        });
        if (!hit) return false;
        hit.scrollIntoView({block: 'center'});
        hit.click();
        return true;
    }""", day))


def _click_time_part(page: Page, micro, column: str, value: str) -> bool:
    """在时/分滚动列里点选目标值。column: 'hour' | 'minute'。"""
    return bool(_eval_any(page, micro, """([col, val]) => {
        // 时/分两列：根据列内文本集合判断（时 00-23，分 00-59），用位置区分
        const cols = Array.from(document.querySelectorAll('[class*="time"] [class*="column"], [class*="picker"] ul'));
        const items = Array.from(document.querySelectorAll('[class*="picker"] li, [class*="time"] li'));
        const pool = items.length ? items : cols.flatMap(c => Array.from(c.children));
        const candidates = pool.filter(x => (x.innerText || '').trim() === val);
        if (candidates.length === 0) return false;
        // 时分两列时，候选可能重复；按列左右位置选
        if (candidates.length > 1) {
            candidates.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
            const pick = col === 'hour' ? candidates[0] : candidates[candidates.length - 1];
            pick.click();
            return true;
        }
        candidates[0].click();
        return true;
    }""", [column, value]))


def _js_leaf_click_text(frame, text, container=None):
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


def _find_calendar_js(note=""):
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



def _time_popup_dump(frame):
    try:
        return frame.evaluate("""() => {
            const leaves = Array.from(document.querySelectorAll('*')).filter(el =>
                el.children.length === 0 && /^\\d{1,2}$/.test((el.innerText || '').trim()));
            return leaves.slice(-40).map(el => {
                const r = el.getBoundingClientRect();
                return {t: (el.innerText || '').trim(), x: Math.round(r.left), y: Math.round(r.top),
                        cls: (el.className || '').toString().slice(0, 36)};
            });
        }""") or []
    except Exception as e:
        return [{'error': str(e)}]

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
    """在可见的时间列里点选时/分；隐藏副本（宽高为 0）一律跳过。"""
    return frame.evaluate("""(value) => {
        const vis = (el) => {
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0;
        };
        const leaves = Array.from(document.querySelectorAll('*')).filter(el =>
            el.children.length === 0
            && (el.innerText || '').trim() === String(value)
            && vis(el));
        if (!leaves.length) return {ok: false, why: 'no-visible-item'};

        // 优先选择"同一容器里有多个数字"的那个（即时间列，而不是日历格子）
        const scored = leaves.map(el => {
            let node = el;
            let best = 0;
            for (let i = 0; i < 5 && node; i += 1, node = node.parentElement) {
                const nums = Array.from(node.querySelectorAll('*')).filter(x =>
                    x.children.length === 0 && /^\\d{1,2}$/.test((x.innerText || '').trim())).length;
                best = Math.max(best, nums);
            }
            const r = el.getBoundingClientRect();
            return {el, nums: best, y: r.top};
        });
        const column = scored.filter(s => s.nums >= 8);
        const pick = (column.length ? column : scored).pop();
        pick.el.scrollIntoView({block: 'center'});
        pick.el.click();
        return {ok: true, nums: pick.nums};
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


def _center_of(frame, js, arg=None):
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
        input.scrollIntoView({block: 'start'});
        const r = input.getBoundingClientRect();
        return [r.left + r.width / 2, r.top + r.height / 2];
    }""")


def _calendar_visible(frame) -> bool:
    """日历是否真的打开。

    注意：时/分选择面板同样有几十个数字，只数数字会误判成日历，
    所以这里要求必须先找到「日 一 二 三 四 五 六」这样的星期表头。
    """
    try:
        return bool(frame.evaluate("""() => {
            const all = Array.from(document.querySelectorAll('div, section, ul, table'));
            const hasWeekday = all.some(el => {
                const t = (el.innerText || '').replace(/\\s+/g, '');
                if (!t.includes('一二三四五六') || !t.includes('日')) return false;
                return (el.innerText || '').length >= 14;
            });
            if (!hasWeekday) return false;
            const vis = el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
            const nums = Array.from(document.querySelectorAll('*')).filter(el =>
                el.children.length === 0 && /^\\d{1,2}$/.test((el.innerText || '').trim()) && vis(el)).length;
            return nums >= 15;
        }"""))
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
            return {el, skip: /disabled|gray|grey|faded|prev|next|outside|other|not-current/i.test(cls)};
        });
        const pick = ranked.find(item => !item.skip) || ranked[0];
        const r = pick.el.getBoundingClientRect();
        return [r.left + r.width / 2, r.top + r.height / 2];
    }""", day)


def _month_title(frame) -> str:
    """读日历当前年月。

    之前只取「文本最短」的候选容器，而它恰好不含年月标题，
    于是永远返回空字符串，翻月逻辑会误判成方向未知。
    """
    try:
        return frame.evaluate("""() => {
            const all = Array.from(document.querySelectorAll('div, section, ul, table'));
            const cands = all.filter(el => {
                const t = (el.innerText || '').replace(/\\s+/g, '');
                return t.includes('一二三四五六') && t.includes('日');
            });
            if (!cands.length) return '';
            const titles = [];
            for (const el of cands) {
                const m = (el.innerText || '').match(/(\\d{4})\\s*年\\s*(\\d{1,2})\\s*月/);
                if (m) titles.push(`${m[1]}-${m[2]}`);
            }
            return titles.length ? titles[titles.length - 1] : '';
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


def _time_slot_points(frame):
    """返回时刻框右侧时钟图标的候选坐标（先内侧、再外侧）。"""
    return _center_of(frame, """() => {
        const vis = el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
        const input = Array.from(document.querySelectorAll('input')).find(i =>
            /^\\d{1,2}:\\d{2}$/.test((i.value || '').trim()) && vis(i));
        if (!input) return null;
        const r = input.getBoundingClientRect();
        const cy = r.top + r.height / 2;
        return [[r.right - 16, cy], [r.right + 16, cy]];
    }""")


def _time_list_visible(frame) -> bool:
    try:
        count = frame.evaluate("""() => {
            const vis = el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
            return Array.from(document.querySelectorAll('*')).filter(el => {
                if (el.children.length > 0) return false;
                const t = (el.innerText || '').trim();
                if (!/^\\d{1,2}$/.test(t)) return false;
                if (!vis(el)) return false;
                const r = el.getBoundingClientRect();
                return r.height >= 12 && r.height <= 44;
            }).length;
        }""")
        return (count or 0) >= 12
    except Exception:
        return False


def _open_time_list(page, frame) -> bool:
    points = _time_slot_points(frame) or []
    for point in points:
        if not _click_at(page, point):
            continue
        time.sleep(1.2)
        if _time_list_visible(frame):
            return True
    return False


def _ensure_time_panel_visible(page, frame) -> bool:
    """时间列常被窗口底部裁掉，先把页面往下滚让面板完整露出。"""
    for _ in range(6):
        info = frame.evaluate("""() => {
            const el = document.querySelector('[class*="picker__panel-fd"]');
            if (!el) return null;
            const r = el.getBoundingClientRect();
            return {bottom: Math.round(r.bottom), h: Math.round(r.height),
                    sh: el.scrollHeight, vh: window.innerHeight};
        }""")
        if not info:
            return False
        if info["bottom"] <= info["vh"] - 20 and info["h"] >= 120:
            return True
        try:
            page.mouse.move(500, 300)     # 停在空白区域，避免滚到列内
            page.mouse.wheel(0, 180)
        except Exception:
            return False
        time.sleep(0.4)
    return False


def _scroll_panel_into_view(page, frame) -> bool:
    """把日历面板整体滚进视野，保证底部时间列完整可见。只滚必要的距离。"""
    for _ in range(4):
        info = frame.evaluate("""() => {
            const el = document.querySelector('[class*="picker__panel"]');
            if (!el) return null;
            const r = el.getBoundingClientRect();
            return {bottom: Math.round(r.bottom), vh: window.innerHeight};
        }""")
        if not info:
            return False
        overflow = info["bottom"] - (info["vh"] - 30)
        if overflow <= 0:
            return True
        try:
            page.mouse.move(400, 400)      # 页面空白处，滚的是整页
            page.mouse.wheel(0, min(overflow, 400))
        except Exception:
            return False
        time.sleep(0.5)
    return True


def _time_columns(frame):
    """定位「时」「分」两列各自的滚动容器，返回滚轮应停留的位置。"""
    return _center_of(frame, """() => {
        const vis = el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
        const roots = [document.querySelector('[class*="picker__panel-fd"]'), document.querySelector('[class*="picker__panel"]')]
            .filter(Boolean);
        if (!roots.length) return null;

        const findHeader = (text) => {
            for (const root of roots) {
                const el = Array.from(root.querySelectorAll('*'))
                    .filter(x => x.children.length === 0 && (x.innerText || '').trim() === text && vis(x))
                    .pop();
                if (el) return el;
            }
            return null;
        };

        const columnOf = (header) => {
            if (!header) return null;
            let node = header.parentElement;
            for (let i = 0; i < 4 && node; i += 1, node = node.parentElement) {
                const scroller = Array.from(node.querySelectorAll('*')).find(el => {
                    const st = getComputedStyle(el);
                    return /(auto|scroll)/.test(st.overflowY)
                        && el.scrollHeight > el.clientHeight + 5
                        && vis(el);
                });
                if (scroller) return scroller.getBoundingClientRect();
            }
            const r = header.getBoundingClientRect();
            return {left: r.left - 10, width: r.width + 40, top: r.top, bottom: window.innerHeight, height: window.innerHeight - r.top};
        };

        const out = {};
        const hRect = columnOf(findHeader('时'));
        const mRect = columnOf(findHeader('分'));
        if (hRect) out.hour = [hRect.left + hRect.width / 2, hRect.top + hRect.height / 2];
        if (mRect) out.minute = [mRect.left + mRect.width / 2, mRect.top + mRect.height / 2];
        return Object.keys(out).length ? out : null;
    }""")


def _time_item_points(frame, value):
    """时间面板里当前可见的目标数字坐标（不滚动，滚动交给滚轮）。"""
    pts = _center_of(frame, """(value) => {
        const vis = el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
        const scope = document.querySelector('[class*="picker__panel-fd"]');
        if (!scope) return null;
        const items = Array.from(scope.querySelectorAll('*')).filter(el =>
            el.children.length === 0 && (el.innerText || '').trim() === String(value) && vis(el));
        const out = [];
        for (const el of items) {
            const r = el.getBoundingClientRect();
            if (r.top >= 0 && r.bottom <= window.innerHeight) {
                out.push([r.left + r.width / 2, r.top + r.height / 2]);
            }
        }
        return out.length ? out : null;
    }""", value)
    if not pts:
        return []
    return sorted(pts, key=lambda p: p[0])


def _point_matches(frame, point, value) -> bool:
    """点击前确认该坐标下面确实是目标数字，避免滚动惯性导致点错。"""
    if not point:
        return False
    try:
        text = frame.evaluate("""([x, y, want]) => {
            const el = document.elementFromPoint(x, y);
            if (!el) return '';
            const t = (el.innerText || el.textContent || '').trim();
            return t === String(want) ? t : '';
        }""", [point[0], point[1], value])
        return bool(text)
    except Exception:
        return False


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


def _scroll_time_to_value(frame, want: str, index: int):
    """把时/分列滚动到目标数字并返回它的可点坐标。

    之前用滚轮 + 惯性判断，遇到「目标在下方」（如 20 → 22）会先往上滚 15 次，
    滚到头顶再往下，常常耗尽重试次数就失败。这里改成直接 scrollIntoView，
    不依赖滚轮速度与惯性。
    """
    try:
        point = frame.evaluate(
            """([want, index]) => {
                const vis = el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
                const scope = document.querySelector('[class*="picker__panel-fd"]')
                    || document.querySelector('[class*="picker__panel"]');
                if (!scope) return null;

                const digits = Array.from(scope.querySelectorAll('*')).filter(el =>
                    el.children.length === 0 && /^\\d{1,2}$/.test((el.innerText || '').trim()) && vis(el));
                if (digits.length < 8) return null;

                // 按横坐标聚成两列，左为「时」，右为「分」
                const xs = digits.map(el => el.getBoundingClientRect().left + el.getBoundingClientRect().width / 2);
                const minX = Math.min(...xs), maxX = Math.max(...xs);
                const midX = (minX + maxX) / 2;

                const inColumn = digits.filter(el => {
                    const cx = el.getBoundingClientRect().left + el.getBoundingClientRect().width / 2;
                    return index === 0 ? cx <= midX : cx > midX;
                });

                const target = inColumn.find(el => (el.innerText || '').trim() === want)
                    || inColumn.find(el => (el.innerText || '').trim() === String(Number(want)));
                if (!target) return null;

                target.scrollIntoView({ block: 'center', inline: 'nearest' });
                const r = target.getBoundingClientRect();
                if (r.top < 0 || r.bottom > window.innerHeight) return null;
                return [r.left + r.width / 2, r.top + r.height / 2];
            }""",
            [want, index],
        )
    except Exception:
        return None

    if not point:
        return None
    time.sleep(0.6)
    return point


def _js_click_day(frame, day) -> bool:
    """兜底：用 JS 直接触发日期格子的 click。

    鼠标坐标偶尔会落在被遮挡的位置（两个月份的格子叠在一起时尤其明显），
    这时值不会变化；直接调用元素的 click() 更可靠。
    """
    try:
        return bool(frame.evaluate("""(day) => {
            const vis = el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
            const all = Array.from(document.querySelectorAll('div, section, ul, table'));
            const cands = all.filter(el => {
                const t = (el.innerText || '').replace(/\\s+/g, '');
                return t.includes('一二三四五六') && t.includes('日');
            });
            if (!cands.length) return false;
            cands.sort((a, b) => (a.innerText || '').length - (b.innerText || '').length);
            for (const cal of cands) {
                const cells = Array.from(cal.querySelectorAll('a, div, span, td')).filter(el =>
                    (el.innerText || '').trim() === String(day) && vis(el));
                const usable = cells.filter(el => {
                    const cls = (el.className || '').toString();
                    return !/disabled|gray|grey|faded|prev|next|outside|other|not-current/i.test(cls);
                });
                const target = usable[0] || cells[0];
                if (target) {
                    target.click();
                    if (target.parentElement) target.parentElement.click();
                    return true;
                }
            }
            return false;
        }""", day))
    except Exception:
        return False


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
    # 日历格子显示的是 "4" 而不是 "04"：点日期时要去掉前导零，
    # 否则 _calendar_point 永远找不到格子（这正是 12 月 4 日/5 日点不中的原因）
    day = str(int(day))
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

    # 面板可能落在视口外：用脚本把它滚进视野（不要用滚轮，滚轮会让弹层收起）
    try:
        frame.evaluate("""() => {
            const panel = document.querySelector('[class*="picker__panel"]');
            if (panel) panel.scrollIntoView({ block: 'center' });
        }""")
        time.sleep(0.6)
    except Exception:
        pass

    # 翻月：读不到当前月份时不要盲翻，否则会把日历翻到别的月份
    want = f"{year}-{int(month)}"
    for _ in range(4):
        cur = _month_title(frame)
        if not cur or cur == want:
            break
        cy, cm = cur.split("-")
        go_next = (int(year), int(month)) > (int(cy), int(cm))
        if not _shift_month_click(page, frame, go_next):
            break
        time.sleep(1)

    # 步骤2：点日期

    current = _read_schedule_value_safe_f(frame)
    if current.startswith(date_part):
        print(f"   日期已是 {date_part}（平台默认选中），跳过点击")
        picked = True
    else:
        picked = False
        for attempt in range(4):
            # 日历没打开（可能点到了时间区域，弹出的是时/分列），先重新唤起日历
            if not _calendar_visible(frame):
                point = _schedule_input_point(frame)
                if point:
                    _click_at(page, (point[0] - 40, point[1]))
                    time.sleep(1.2)
            # 优先 JS 触发：不受浮层遮挡与坐标偏移影响
            _js_click_day(frame, day)
            time.sleep(1.0)
            value = _read_schedule_value_safe_f(frame)
            if value.startswith(date_part):
                picked = True
                print(f"   已选日期 {date_part}（第 {attempt + 1} 次生效，JS 点击）")
                break
            # 退回真实鼠标点击
            point = _calendar_point(frame, day)
            if _click_at(page, point):
                time.sleep(1.2)
                value = _read_schedule_value_safe_f(frame)
                if value.startswith(date_part):
                    picked = True
                    print(f"   已选日期 {date_part}（第 {attempt + 1} 次生效，鼠标点击）")
                    break
            time.sleep(0.8)
    if not picked:
        raise RuntimeError(
            f"视频号：未能选中日期 {date_part}（当前 {_read_schedule_value_safe_f(frame)!r}）"
        )

    # 日历可能因选日期而关闭，重新打开以便点时刻框
    if not _calendar_visible(frame):
        _click_at(page, _schedule_input_point(frame))
        time.sleep(1.5)

    # 步骤3：点时刻框右侧的小时钟图标，弹出时/分两列
    if not _open_time_list(page, frame):
        raise RuntimeError("视频号：点了时钟图标但时/分列没有出现")
    _scroll_panel_into_view(page, frame)
    time.sleep(0.5)
    cols = _time_columns(frame) or {}

    # 步骤4：选时、分（列表里可能显示 00，也可能显示 0，两种都试）
    def variants(raw: str):
        num = int(raw)
        return list(dict.fromkeys([f"{num:02d}", str(num)]))

    def current_parts() -> list:
        value = _read_schedule_value_safe_f(frame)
        if " " in value:
            return value.split(" ")[-1].split(":")
        return ["", ""]

    for index, raw in ((0, hour), (1, minute)):
        want = f"{int(raw):02d}"
        column = "hour" if index == 0 else "minute"
        point = cols.get(column)
        ok = False
        # 先尝试精确滚动：不依赖滚轮惯性，目标在下方（如 20 → 22）也能到
        for attempt in range(4):
            direct = _scroll_time_to_value(frame, want, index)
            if direct and _point_matches(frame, direct, want):
                if _click_at(page, direct):
                    time.sleep(0.5)
                    if current_parts()[index] == want:
                        ok = True
                        break
            time.sleep(0.4)

        for step in range(30):
            if ok:
                break
            hits = _time_item_points(frame, want)
            for candidate in hits:
                if not _point_matches(frame, candidate, want):
                    continue          # 惯性未停稳，跳过本次，等下一轮重新取坐标
                if not _click_at(page, candidate):
                    continue
                time.sleep(0.45)
                if current_parts()[index] == want:
                    ok = True
                    break
            if ok:
                break
            if not point:
                break
            # 先向上滚（目标通常在当前值上方），滚到头再向下
            try:
                page.mouse.move(point[0], point[1])
                page.mouse.wheel(0, -120 if step < 15 else 120)
            except Exception:
                break
            time.sleep(0.55)
        if not ok:
            raise RuntimeError(
                f"视频号：未能把{'时' if index == 0 else '分'}设为 {raw}"
                f"（当前 {'：'.join(current_parts())}）"
            )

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


def _scroll_page_to_bottom(page: Page) -> None:
    """视频号发表页的内容区有自己的滚动容器（不是 body），
    必须找到真正可滚动的元素再滚，否则 scrollTo 无效。"""
    script = """() => {
        const done = [];
        const all = Array.from(document.querySelectorAll('*'));
        for (const el of all) {
            const style = getComputedStyle(el);
            const scrollable = /(auto|scroll)/.test(style.overflowY);
            if (!scrollable) continue;
            if (el.scrollHeight - el.clientHeight < 40) continue;
            el.scrollTop = el.scrollHeight;
            done.push({tag: el.tagName, cls: (el.className || '').toString().slice(0, 40)});
        }
        // 兜底：常规文档滚动
        [document.scrollingElement, document.documentElement, document.body]
            .filter(Boolean)
            .forEach(el => { try { el.scrollTop = el.scrollHeight; } catch (e) {} });
        return done.length;
    }"""
    for frame in page.frames:
        try:
            frame.evaluate(script)
        except Exception:
            continue
    time.sleep(1.2)


def _form_frame(page: Page):
    """发表页表单在 /micro/ 子应用 frame 内，按钮和单选都在这个 frame 里。"""
    candidates = [f for f in page.frames if "/micro/" in (f.url or "")]
    for frame in candidates:
        try:
            has_publish = frame.evaluate("""() => Array.from(document.querySelectorAll('button'))
                .some(b => (b.innerText || '').trim() === '发表')""")
            if has_publish:
                return frame
        except Exception:
            continue
    return candidates[0] if candidates else page.main_frame


def _preflight_state(page: Page) -> dict:
    frame = _form_frame(page)
    return frame.evaluate("""() => {
        const text = document.body.innerText || '';
        const radio = (label) => {
            const els = Array.from(document.querySelectorAll('label, span, div'))
                .filter(el => (el.innerText || '').trim() === label);
            for (const el of els) {
                const input = el.querySelector ? el.querySelector('input') : null;
                if (input) return input.checked;
                let p = el;
                for (let i = 0; i < 3 && p; i += 1, p = p.parentElement) {
                    const inp = p.querySelector && p.querySelector('input');
                    if (inp) return inp.checked;
                }
                if (/checked|active|selected/.test(el.className || '')) return true;
            }
            return null;
        };
        const inputs = Array.from(document.querySelectorAll('input'));
        const scheduleInput = inputs.find(i => /^\\d{4}-\\d{2}-\\d{2}/.test(i.value || ''));
        return {
            videoReady: text.includes('删除') || text.includes('封面预览'),
            coverReady: text.includes('封面预览') || text.includes('编辑'),
            text,
            scheduleValue: scheduleInput ? scheduleInput.value : '',
            untimedChecked: radio('不定时'),
            timedChecked: radio('定时'),
        };
    }""")


def _preflight_failures(state: dict, title: str, tags: list, scheduled_at: str) -> list:
    failed = []
    text = state.get("text") or ""
    if not state.get("videoReady"):
        failed.append("视频已上传")
    if not state.get("coverReady"):
        failed.append("封面已设置")
    if not title or title.strip() not in text:
        failed.append("标题已写入描述")
    if any(str(t).lstrip('#') and str(t).lstrip('#') not in text for t in (tags or [])):
        failed.append("标签已写入描述")
    if scheduled_at:
        if state.get("timedChecked") is not True:
            failed.append("已选定时")
        elif (state.get("scheduleValue") or "")[:16] != scheduled_at[:16]:
            failed.append("定时时间正确")
    elif state.get("untimedChecked") is not True:
        failed.append("已选不定时")
    return failed


def preflight_check(
    page: Page,
    title: str,
    tags: list,
    scheduled_at: str = None,
    repairs: dict = None,
    max_rounds: int = 3,
) -> None:
    """发表前复核：先自动修正，再复核，修不好才判失败。"""
    print("🔎 发表前检查")
    repairs = repairs or {}
    failed = []
    for round_index in range(1, max_rounds + 1):
        state = _preflight_state(page)
        failed = _preflight_failures(state, title, tags or [], scheduled_at)

        if not failed:
            for name in ("视频已上传", "封面已设置", "标题已写入描述", "标签已写入描述",
                         "已选定时", "定时时间正确", "已选不定时"):
                print(f"   ✅ {name}")
            print("✅ 发表前检查全部通过")
            return

        print(f"   ❌ 第 {round_index} 轮未通过：{'、'.join(failed)}")
        if round_index == max_rounds:
            break

        attempted = False
        for name in list(failed):
            repair = repairs.get(name)
            if not repair:
                continue
            attempted = True
            print(f"   🔧 自动修正：{name}")
            try:
                repair()
                time.sleep(1.5)
            except Exception as e:
                print(f"      修正失败: {e}")

        if not attempted:
            raise RuntimeError("发表前检查未通过且无法自动修正：" + "、".join(failed))
        time.sleep(2)

    raise RuntimeError("发表前检查未通过：" + "、".join(failed))

def publish(page: Page):
    """点发表按钮，等跳回列表页。未确认成功必须抛错，绝不能静默算成功。"""
    print("🚀  点发表...")
    frame = _form_frame(page)

    # 内容区自带滚动容器，先滚到底
    _scroll_page_to_bottom(page)
    time.sleep(1)

    clicked = False
    # 优先真实鼠标点击（最接近人工操作）
    try:
        loc = frame.locator("button:has-text('发表')")
        for i in range(loc.count()):
            b = loc.nth(i)
            try:
                if not b.is_visible():
                    continue
                b.scroll_into_view_if_needed(timeout=5000)
                time.sleep(0.3)
                b.click(timeout=10000)
                clicked = True
                break
            except Exception:
                continue
    except Exception:
        clicked = False

    # 兜底：JS 直接触发点击
    if not clicked:
        clicked = bool(frame.evaluate("""() => {
            const btns = Array.from(document.querySelectorAll('button')).filter(b => {
                const t = (b.innerText || '').trim();
                if (t !== '发表' && t !== '发布') return false;
                const r = b.getBoundingClientRect();
                return b.offsetParent !== null && r.width > 0 && r.height > 0 && !b.disabled;
            });
            if (btns.length === 0) return false;
            const btn = btns[btns.length - 1];
            btn.scrollIntoView({block: 'center'});
            btn.click();
            return true;
        }"""))

    if not clicked:
        raise RuntimeError("视频号：未找到可点击的「发表」按钮")

    # 等跳回列表
    for i in range(30):
        time.sleep(2)
        try:
            if "/post/list" in page.url:
                print(f"✅ 已跳回列表页，发表成功 ({page.url})")
                return
            if page.locator("text=已发表").count() > 0:
                print("✅ 检测到'已发表'提示")
                return
        except Exception:
            pass
        print(f"   等待发表... ({i+1}/30)")

    try:
        current = page.url
    except Exception:
        current = ""
    raise RuntimeError(f"视频号：未确认发表成功（当前 {current}）")


def run(video_path: str, title: str = "", description: str = "", tags: list = None, scheduled_at: str = None, drill: bool = False, profile_dir: str = None, login_timeout: int = 300, on_qr_wait=None, on_login=None, should_abort=None):
    pw, context, page = launch_context(headless=False, profile_dir=profile_dir)
    try:
        ensure_login(page, login_timeout, on_qr_wait, should_abort)
        from agent.nickname import check_before_upload
        check_before_upload(page, read_identity, on_login, should_abort)
        upload_video(page, video_path)
        set_cover(page)
        fill_description(page, title, tags)
        set_scheduled(page, scheduled_at)
        # 发表前停留 5 秒复核：视频/封面/描述/定时都要正确
        print("⏸  停留 5 秒复核设置...")
        for remain in range(5, 0, -1):
            print(f"   倒计时 {remain}")
            time.sleep(1)
        preflight_check(
            page, title, tags or [], scheduled_at,
            repairs={
                "封面已设置": lambda: set_cover(page),
                "标题已写入描述": lambda: fill_description(page, title, tags),
                "标签已写入描述": lambda: fill_description(page, title, tags),
                "已选定时": lambda: set_scheduled(page, scheduled_at),
                "定时时间正确": lambda: set_scheduled(page, scheduled_at),
                "已选不定时": lambda: set_scheduled(page, None),
            },
        )
        if drill:
            print("\n🧪 演练模式：已完成上传与填写，跳过发表按钮")
            time.sleep(3)
            return
        publish(page)

        print("\n✅ 视频号流程完成，15秒后关闭...")
        time.sleep(15)
    finally:
        # 浏览器可能已被手动关闭，关闭失败不应判任务失败
        try:
            context.close()
        except Exception as e:
            print(f"   关闭浏览器时出错（可忽略）: {e}")
        try:
            pw.stop()
        except Exception:
            pass


if __name__ == "__main__":
    video = r"D:\工作\客户成功资料\良策内部项目\吕总IP\成品数字人\测试视频.mp4"
    run(
        video_path=video,
        description="自动化程序测试-请忽略 #AI出海",
        tags=["AI出海"],
    )
