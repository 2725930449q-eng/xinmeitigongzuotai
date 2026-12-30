"""
抖音自动发布模块
基于《良策AI工作台自动化发布流程规格（分平台·抖音篇）》走查结果
"""
from playwright.sync_api import sync_playwright, BrowserContext, Page
from pathlib import Path
import time
import sys

# 持久化登录态目录（cookie 存这，下次免扫码）
BROWSER_DATA_DIR = Path(__file__).parent.parent / "browser_data"
UPLOAD_URL = "https://creator.douyin.com/creator-micro/content/upload"
MANAGE_URL = "https://creator.douyin.com/creator-micro/content/manage"
HOME_URL = "https://creator.douyin.com/creator-micro/home"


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


def launch_context(headless: bool = False, profile_dir: str = None, *, existing_only=False) -> tuple:
    from agent.browser_profile import launch
    return launch(sync_playwright, _launch_once, profile_dir or BROWSER_DATA_DIR, headless, existing_only)


def check_login(page: Page) -> bool:
    """抖音登录检测：必须看到创作者中心后台特征才算登录成功。

    只看 URL 可能误判（中间页、错误页都不带 login），所以按页面内容判定，
    并且默认不通过——宁可让用户重扫，也不能误报已登录。
    """
    page.goto(MANAGE_URL, wait_until="domcontentloaded")
    time.sleep(3)
    url = page.url
    if "login" in url or "passport" in url:
        return False

    try:
        if page.locator("input[name='web-login-area-code-input']").count() > 0:
            return False
        text = page.content()
    except Exception:
        return False

    if "扫码登录" in text or "验证码登录" in text:
        return False
    if "登录已过期" in text or "二维码已失效" in text or "请重新登录" in text:
        return False
    if "请先登录" in text or "登录后查看" in text:
        return False

    for marker in ("内容管理", "作品发布", "数据中心", "创作服务"):
        if marker in text:
            return True
    return False


def _logged_in_now(page: Page) -> bool:
    """不跳转页面，判断当前上下文里是否已有登录后的创作者中心页面。

    扫码后可能在新标签页打开后台，因此遍历所有页面。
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
        if (
            "creator.douyin.com" in url
            and "login" not in url
            and "passport" not in url
        ):
            return True
    return False



def read_identity(page: Page) -> dict:
    """读取当前登录的抖音账号身份（昵称）。"""
    names = set()
    source = '未收到用户信息响应'
    media_path = '/web/api/media/user/info'
    from urllib.parse import urlsplit

    def accept(value):
        if not isinstance(value, str):
            return
        value = value.strip()
        if value and value not in {'申请认证', '账号设置', '扫码登录', '退出登录', '个人中心', '切换账号'} and not any(c in value for c in ('\n', '\r', '…', '...')):
            names.add(value)

    def on_response(response):
        nonlocal source
        try:
            url = urlsplit(response.url)
            path = url.path.rstrip('/')
            if url.scheme != 'https' or url.hostname != 'creator.douyin.com' or path not in (media_path, '/creator/pc/user/info'):
                return
            source = '用户信息响应无法解析'
            payload = response.json()
        except Exception:
            return
        if not response.ok or not isinstance(payload, dict) or payload.get('status_code', 0) not in (0, '0'):
            source = '用户信息响应异常'
            return
        source = '响应中未识别到昵称'
        if path == media_path:
            user = payload.get('user')
            if isinstance(user, dict):
                accept(user.get('nickname'))
            return
        for node in (payload, payload.get('data')):
            if not isinstance(node, dict):
                continue
            accept(node.get('nickname'))
            for key in ('user_info', 'user', 'userInfo'):
                user = node.get(key)
                if isinstance(user, dict):
                    accept(user.get('nickname') or user.get('nickName') or user.get('name'))

    page.on("response", on_response)
    try:
        selector = (':is(header,[role=banner],[class^="header-" i],[class*=" header-" i],[class*="creator-header" i]) '
                    ':is([class*="user-info" i],[class*="userInfo" i],[class*="account-info" i],[class*="account-trigger" i]) '
                    ':is([class*="nickname" i],[class*="user-name" i],[class*="userName" i],[class^="name-" i],.name):visible')
        allowed = '''el => {
          if (el.closest('[role=menu],[role=listbox],[role=dialog],[role=menuitem],li,article,[class*=comment i]')) return false;
          const button = el.closest('button,[role=button]');
          return !button || button.matches('[class*="account-trigger" i]');
        }'''
        for _attempt in range(2):
            try:
                page.goto(HOME_URL, wait_until='domcontentloaded', timeout=15000)
            except Exception:
                source = '创作者首页加载异常'
                if _attempt == 0:
                    # 前一轮已出现的身份仍参与冲突检测，不能因重试丢弃。
                    continue
                return {'nickname': '', 'reason': source}
            for _ in range(6):
                page.wait_for_timeout(700)
                if urlsplit(page.url).hostname != 'creator.douyin.com' or '/login' in urlsplit(page.url).path:
                    return {'nickname': '', 'reason': '未进入创作者中心'}
                try:
                    for node in page.locator(selector).all():
                        if node.evaluate(allowed):
                            accept(node.inner_text(timeout=500))
                except Exception:
                    # 页面切换时节点可能失效；后续轮次继续核对。
                    continue
                if len(names) > 1:
                    break
            if names:
                break
    finally:
        page.remove_listener('response', on_response)

    if len(names) == 1:
        return {'nickname': next(iter(names))}
    if names:
        return {'nickname': '', 'reason': '检测到多个昵称，结果冲突'}
    return {'nickname': '', 'reason': source + '，页面也未识别到昵称'}


def ensure_login(page: Page, timeout_seconds: int = 300, on_wait=None, should_abort=None):
    """确保登录，没登录就停在该页等用户扫码（不再反复跳转刷新）。

    timeout_seconds: 等待上限，临时发布用 600 秒（10 分钟）
    on_wait: 开始等待时回调（用于把任务状态上报为「待扫码」）
    """
    if check_login(page):
        print("✅ 已登录")
        return
    print("⏳ 未登录，请在浏览器里扫码登录抖音...")
    if on_wait:
        try:
            on_wait()
        except Exception:
            pass
    # 这里只打开一次登录页，之后纯轮询当前页面状态，避免每 5 秒刷新一次。
    page.goto(MANAGE_URL, wait_until="domcontentloaded")
    loops = max(1, int(timeout_seconds) // 5)
    for i in range(loops):
        if should_abort and should_abort():
            raise RuntimeError("用户已取消")
        time.sleep(5)
        if _logged_in_now(page):
            print("✅ 登录成功")
            return
        # 兜底：每 6 次（约 30 秒）跳转确认一次，避免只看 URL 漏检
        if i > 0 and i % 6 == 0:
            try:
                if check_login(page):
                    print("✅ 登录成功（跳转确认）")
                    return
            except Exception:
                # 页面自身跳转时再 goto 会互相打断，属正常竞态，继续等待
                pass
        print(f"   等待扫码中... ({i+1}/{loops})")
    raise TimeoutError("扫码登录超时")


def upload_video(page: Page, video_path: str):
    """上传视频文件"""
    print(f"📤 上传视频: {video_path}")
    page.goto(UPLOAD_URL, wait_until="domcontentloaded")
    time.sleep(2)

    # 找文件上传 input（抖音上传页一般有 input[type=file]）
    file_input = page.locator("input[type='file']").first
    file_input.set_input_files(video_path)
    print("   已选择文件，等待上传处理...")

    # 等视频处理完成（页面出现"发布"按钮或编辑表单）
    # 抖音上传后会自动跳转到编辑页 /content/post/video
    closed_hits = 0
    for i in range(120):
        time.sleep(2)
        # 浏览器关闭时立刻失败，避免空转到超时
        try:
            if page.is_closed():
                raise RuntimeError("抖音：浏览器已被关闭，上传中断")
            if "/content/post/video" in page.url:
                print("✅ 已进入编辑页")
                return
            body = page.content()
        except RuntimeError:
            raise
        except Exception:
            closed_hits += 1
            if closed_hits >= 3:
                raise RuntimeError("抖音：浏览器连接已断开，上传中断")
            continue
        if "上传成功" in body or "发布" in body:
            print("✅ 上传完成")
            return
        print(f"   等待上传处理... ({i+1}/120)")
    raise TimeoutError("视频上传超时")


def fill_title(page: Page, title: str, description: str = "", tags: list = None):
    """填标题、简介、话题标签

    抖音发布页分两块（与视频号不同）：
      - 上：作品描述（input，限 30 字）→ 标题
      - 下：添加作品简介（富文本）→ 描述 + #话题
    选择器沿用此前实测跑通的写法，仅补充 30 字上限保护。
    """
    # 抖音「作品描述」限 30 字，超出会被平台截断，这里显式截断并提示。
    safe_title = (title or "").strip()
    if len(safe_title) > 30:
        print(f"⚠️ 标题超过抖音 30 字上限，已截断（原 {len(safe_title)} 字）")
        safe_title = safe_title[:30]

    print(f"✏️ 填标题: {safe_title}")
    # 标题输入框
    title_input = page.locator("input[placeholder*='标题'], div[contenteditable='true']").first
    try:
        title_input.click()
        title_input.fill(safe_title)
    except Exception:
        # 兜底用键盘
        page.keyboard.press("Control+a")
        page.keyboard.type(safe_title)

    # 「添加作品简介」区域：这里只放话题，抖音的标题在上面的作品描述里。
    desc_box = page.locator(
        "div[contenteditable='true'], textarea[placeholder*='简介']"
    ).last
    try:
        desc_box.click()
    except Exception:
        pass

    if description:
        try:
            desc_box.fill(description)
        except Exception:
            page.keyboard.type(description)

    if tags:
        # 焦点必须留在简介框内，否则 # 会打到标题里，挂不上话题。
        try:
            desc_box.click()
        except Exception:
            pass
        for tag in tags:
            try:
                clean = str(tag).strip().lstrip('#')
                if not clean:
                    continue
                page.keyboard.type(f"#{clean} ")
                time.sleep(1)
            except Exception:
                pass


def _ensure_in_view(page: Page, locator, margin: int = 80) -> None:
    """只在元素确实不在视口内时才滚动。

    之前每次点击都无条件 scrollIntoView，页面在"顶部表单"和"底部发布设置"
    之间来回跳，肉眼就是上下弹跳。先量位置，需要才滚。
    """
    try:
        box = locator.bounding_box()
    except Exception:
        return
    if not box:
        return
    try:
        viewport = page.evaluate("() => window.innerHeight") or 800
    except Exception:
        viewport = 800
    top = box.get("y", 0)
    bottom = top + box.get("height", 0)
    if top >= margin and bottom <= viewport - margin:
        return
    try:
        locator.scroll_into_view_if_needed(timeout=5000)
        time.sleep(0.25)
    except Exception:
        pass


def _scroll_click(page: Page, locator, timeout: int = 8000) -> bool:
    """发布页内容很长，元素常在视口外；只在必要时滚动，然后点击。"""
    _ensure_in_view(page, locator)
    try:
        locator.click(timeout=timeout)
        return True
    except Exception as e:
        print(f"   点击失败: {e}")
        return False


def _preflight_state(page: Page) -> dict:
    return page.evaluate("""() => {
        const text = document.body.innerText || '';
        const pick = (names) => {
            const rows = Array.from(document.querySelectorAll('div, section, li'));
            for (const r of rows) {
                const t = r.innerText || '';
                if (names.some(n => t.includes(n)) && t.length < 220) return r;
            }
            return null;
        };
        const radioState = (row, label) => {
            if (!row) return null;
            const cands = Array.from(row.querySelectorAll('label, span, div, p'))
                .filter(el => (el.innerText || '').trim() === label);
            if (!cands.length) return null;
            const isCheckedNode = (node) => {
                if (!node) return false;
                if (node.getAttribute && node.getAttribute('aria-checked') === 'true') return true;
                if (node.getAttribute && node.getAttribute('data-state') === 'checked') return true;
                if (node.getAttribute && node.getAttribute('aria-selected') === 'true') return true;
                const cls = (node.className || '').toString();
                return /(^|[\\s_-])(checked|selected|active)([\\s_-]|$)/.test(cls)
                    || /checked|selected|active/.test(cls);
            };
            // 从文字节点往上找 6 层，覆盖 Semi/Ant 的包装结构
            let node = cands[0];
            for (let i = 0; i < 6 && node; i += 1, node = node.parentElement) {
                const input = node.querySelector && node.querySelector('input');
                if (input && input.checked) return true;
                if (isCheckedNode(node)) return true;
            }
            return false;
        };
        const saveRow = pick(['保存权限', '下载权限']);
        const timeRow = pick(['发布时间']);
        const titleInput = document.querySelector("input[placeholder*='标题']");
        const timeInput = document.querySelector("input[placeholder='日期和时间']");
        return {
            videoReady: text.includes('删除') || text.includes('重新上传'),
            coverReady: text.includes('封面'),
            titleValue: titleInput ? titleInput.value : '',
            hasScheduleTime: !!timeInput,
            scheduleTimeValue: timeInput ? timeInput.value : '',
            saveDenied: radioState(saveRow, '不允许'),
            immediateChecked: radioState(timeRow, '立即发布'),
            scheduledChecked: radioState(timeRow, '定时发布'),
            text,
        };
    }""")


def _preflight_failures(state: dict, title: str, tags: list, scheduled_at: str) -> list:
    """返回未通过项的名称列表，名称同时用作自动修正的键。"""
    failed = []
    if not state.get("videoReady"):
        failed.append("视频已上传")
    if not state.get("coverReady"):
        failed.append("封面已设置")
    if (state.get("titleValue") or "").strip() != title.strip()[:30]:
        failed.append("标题正确")
    text = state.get("text") or ""
    if any(str(t).lstrip('#') and str(t).lstrip('#') not in text for t in (tags or [])):
        failed.append("标签已写入")
    if state.get("saveDenied") is not True:
        failed.append("保存权限=不允许")
    if scheduled_at:
        # 以「日期和时间输入框」为准：出现且值正确，就说明是定时发布。
        # 单选框的 DOM 结构随版本变化，只作为辅助判断。
        if not state.get("hasScheduleTime"):
            failed.append("已选定时发布")
        elif (state.get("scheduleTimeValue") or "")[:16] != scheduled_at[:16]:
            failed.append("定时时间正确")
        elif state.get("immediateChecked") is True:
            failed.append("已选定时发布")
    else:
        # 立即发布的判定放宽：
        # 只要没有出现「日期和时间」输入框，就说明当前不是定时态（默认立即发布）。
        immediate_ok = state.get("immediateChecked") is True or (
            state.get("hasScheduleTime") is not True
            and "立即发布" in (state.get("text") or "")
        )
        if not immediate_ok:
            failed.append("已选立即发布")
    return failed


def preflight_check(
    page: Page,
    title: str,
    tags: list,
    scheduled_at: str = None,
    repairs: dict = None,
    max_rounds: int = 3,
) -> None:
    """发布前复核：不通过时先尝试自动修正，再复核；修不好才判失败。

    修不好（比如视频没上传成功）的项没有对应修正函数，直接失败。
    """
    print("🔎 发布前检查")
    repairs = repairs or {}
    for round_index in range(1, max_rounds + 1):
        state = _preflight_state(page)
        failed = _preflight_failures(state, title, tags or [], scheduled_at)

        if not failed:
            for name in (
                "视频已上传", "封面已设置", "标题正确", "标签已写入",
                "保存权限=不允许", "已选定时发布", "定时时间正确", "已选立即发布",
            ):
                print(f"   ✅ {name}")
            print("✅ 发布前检查全部通过")
            return

        print(f"   ❌ 第 {round_index} 轮未通过：{'、'.join(failed)}")
        if round_index == max_rounds:
            break

        repair_attempted = False
        for name in list(failed):
            repair = repairs.get(name)
            if not repair:
                continue
            repair_attempted = True
            print(f"   🔧 自动修正：{name}")
            try:
                repair()
                time.sleep(1.5)
            except Exception as e:
                print(f"      修正失败: {e}")

        if not repair_attempted:
            raise RuntimeError(
                "发布前检查未通过且无法自动修正：" + "、".join(failed)
            )
        time.sleep(2)

    # 失败时把状态打出来，方便排查是哪个 DOM 判断失准
    try:
        print("   🧪 最终状态：", {k: v for k, v in state.items() if k != "text"})
        print("   🧪 页面片段：", (state.get("text") or "")[:400].replace("\n", " "))
    except Exception:
        pass
    raise RuntimeError("发布前检查未通过：" + "、".join(failed))


def set_cover_default(page: Page):
    """
    选封面：一般封面已提前做好，默认帧即可。
    流程：点"选择封面（竖屏3:4）"→ 弹设置封面层 → 直接点"完成"
    如果弹"设置横封面获更多流量"，点"暂不设置"
    """
    print("🖼️  设置封面（默认帧）")
    try:
        # 点"选择封面"
        cover_btn = page.locator("text=选择封面").first
        _scroll_click(page, cover_btn, timeout=10000)
        time.sleep(2)

        # 点"完成"
        done_btn = page.locator("text=完成").last
        _scroll_click(page, done_btn, timeout=10000)
        time.sleep(1)

        # 可能弹"设置横封面获更多流量"，点"暂不设置"
        try:
            skip_btn = page.locator("text=暂不设置").first
            _scroll_click(page, skip_btn, timeout=3000)
            print("   已跳过横封面设置")
        except Exception:
            pass
        print("✅ 封面设置完成")
    except Exception as e:
        print(f"   封面设置跳过（可能已默认）: {e}")


def set_download_disabled(page: Page):
    """保存权限设为「不允许」。

    注意：抖音已把「下载权限」改名为「保存权限」，两个名字都要认。
    必须点中该行的单选标签本身并回读选中状态，不能只点文字。
    """
    print("🔒  保存权限设为不允许")
    # 发布设置在页面底部，必须先滚动让它渲染出来
    _scroll_through_page(page)
    for attempt in range(3):
        state = page.evaluate("""() => {
            const names = ['保存权限', '下载权限'];
            const rows = Array.from(document.querySelectorAll('div, section, li'));
            let row = null;
            for (const r of rows) {
                const t = (r.innerText || '');
                if (names.some(n => t.includes(n)) && t.includes('不允许') && t.length < 200) {
                    row = r;
                    break;
                }
            }
            if (!row) return {foundRow: false};
            const labels = Array.from(row.querySelectorAll('label'));
            const target = labels.find(l => (l.innerText || '').trim() === '不允许')
                        || Array.from(row.querySelectorAll('label')).pop();
            if (!target) return {foundRow: true, foundLabel: false};
            const input = target.querySelector('input');
            const checked = input ? input.checked
                : /checked|active|selected/.test(target.className || '');
            if (!checked) {
                target.scrollIntoView({block: 'center'});
                target.click();
            }
            return {foundRow: true, foundLabel: true, wasChecked: checked};
        }""")

        if not state or not state.get("foundRow"):
            time.sleep(1)
            continue
        if state.get("wasChecked"):
            print("✅ 保存权限已是不允许")
            return
        time.sleep(1)
        # 回读确认
        confirmed = page.evaluate("""() => {
            const names = ['保存权限', '下载权限'];
            const rows = Array.from(document.querySelectorAll('div, section, li'));
            for (const r of rows) {
                const t = (r.innerText || '');
                if (!names.some(n => t.includes(n)) || !t.includes('不允许') || t.length >= 200) continue;
                const label = Array.from(r.querySelectorAll('label'))
                    .find(l => (l.innerText || '').trim() === '不允许');
                if (!label) continue;
                const input = label.querySelector('input');
                return input ? input.checked : /checked|active|selected/.test(label.className || '');
            }
            return false;
        }""")
        if confirmed:
            print("✅ 保存权限已设为不允许")
            return
        print(f"   保存权限未生效，重试 {attempt + 1}/3")
    raise RuntimeError("抖音：保存权限未能设置为「不允许」")


def set_private(page: Page):
    """权限设为'仅自己可见'（私密测试）。
    注意：span 文字会被 label 拦截，直接点 label.radio-d4zkru"""
    print("🔒  设为仅自己可见（私密）")
    try:
        # 直接点包含"仅自己可见"的 label
        private_label = page.locator("label.radio-d4zkru:has-text('仅自己可见')").first
        _scroll_click(page, private_label, timeout=8000)
        print("✅ 已设为私密")
    except Exception as e:
        print(f"   私密设置跳过: {e}")


def _scroll_through_page(page: Page, rounds: int = 10, step: int = 500) -> None:
    """逐步向下滚动，触发底部区块（发布设置）的懒渲染。

    抖音的「保存权限 / 发布时间」在页面底部，滚动到可见之前 DOM 里根本不渲染，
    所以直接查元素会一直找不到。这里用滚轮模拟人往下翻。
    """
    try:
        page.mouse.move(700, 500)
    except Exception:
        pass
    for _ in range(rounds):
        try:
            page.mouse.wheel(0, step)
        except Exception:
            break
        time.sleep(0.25)
    time.sleep(0.5)


def _set_input_value(page: Page, selector: str, value: str) -> bool:
    """给 Semi 的受控输入框写入值：走原生 setter + input/change 事件。"""
    return bool(page.evaluate("""([sel, val]) => {
        const el = document.querySelector(sel);
        if (!el) return false;
        const setter = Object.getOwnPropertyDescriptor(
            window.HTMLInputElement.prototype, 'value').set;
        setter.call(el, val);
        el.dispatchEvent(new Event('input', {bubbles: true}));
        el.dispatchEvent(new Event('change', {bubbles: true}));
        return true;
    }""", [selector, value]))


def set_scheduled_time(page: Page, scheduled_at: str = None):
    """定时发布。scheduled_at 格式 'YYYY-MM-DD HH:MM'，不传则立即发布。"""
    if not scheduled_at:
        print("📅  立即发布（不定时）")
        return

    target = scheduled_at[:16]
    print(f"📅  设为定时发布: {target}")

    # 1) 逐段下滚，让「发布时间」这块渲染出来
    _scroll_through_page(page)

    # 2) 点「定时发布」：用可见文本匹配，不依赖会变的 class
    clicked = bool(page.evaluate("""() => {
        const els = Array.from(document.querySelectorAll('label, span, div'))
            .filter(el => (el.innerText || '').trim() === '定时发布');
        for (const el of els) {
            const r = el.getBoundingClientRect();
            if (r.width > 0 && r.height > 0) {
                el.scrollIntoView({block: 'center'});
                el.click();
                return true;
            }
        }
        return false;
    }"""))
    if not clicked:
        raise RuntimeError("抖音：未找到「定时发布」选项")
    time.sleep(1.5)

    # 3) 等日期时间输入框出现（点完定时才会渲染），用 JS 轮询避免长超时
    found = False
    for _ in range(15):
        found = bool(page.evaluate(
            "() => !!document.querySelector(\"input[placeholder='日期和时间']\")"
        ))
        if found:
            break
        time.sleep(1)
    if not found:
        raise RuntimeError("抖音：点「定时发布」后没有出现日期时间输入框")

    # 4) 写入时间：直接操作 DOM（Semi 的受控输入框，键盘输入常被重置）
    def read_value() -> str:
        return (page.evaluate(
            "() => { const el = document.querySelector(\"input[placeholder='日期和时间']\");"
            " return el ? el.value : ''; }"
        ) or "").strip()

    _set_input_value(page, "input[placeholder='日期和时间']", target)
    time.sleep(1)
    actual = read_value()

    if not actual.startswith(target):
        # 兜底：聚焦后用键盘输入
        print(f"   直接赋值未生效（当前 {actual!r}），改用键盘输入")
        try:
            page.evaluate(
                "() => { const el = document.querySelector(\"input[placeholder='日期和时间']\");"
                " if (el) { el.focus(); el.select && el.select(); } }"
            )
            page.keyboard.type(target, delay=40)
            page.keyboard.press("Enter")
            time.sleep(1)
        except Exception as e:
            print(f"   键盘输入异常: {e}")
        actual = read_value()

    if not actual.startswith(target):
        raise RuntimeError(
            f"抖音定时设置失败，已中止发布以免发错时间：期望 {target}，实际 {actual!r}"
        )
    print(f"✅ 定时时间已设为 {actual}")


def publish_now(page: Page, expected_title: str = ""):
    """点立即发布，发布后去管理页查最新作品标题确认成功"""
    print("🚀  点发布...")
    publish_btn = page.locator("button:has-text('发布'), button:has-text('发布视频')").last
    # 只在按钮不在视口时才滚动，避免整页上下弹跳
    _ensure_in_view(page, publish_btn, margin=40)
    clicked = bool(page.evaluate("""() => {
        const btns = Array.from(document.querySelectorAll('button')).filter(b => {
            const t = (b.innerText || '').trim();
            if (t !== '发布' && t !== '发布视频') return false;
            const rect = b.getBoundingClientRect();
            return b.offsetParent !== null && rect.width > 0 && rect.height > 0 && !b.disabled;
        });
        if (btns.length === 0) return false;
        const btn = btns[btns.length - 1];
        const r = btn.getBoundingClientRect();
        if (r.top < 0 || r.bottom > window.innerHeight) {
            btn.scrollIntoView({block: 'center'});
        }
        btn.click();
        return true;
    }"""))
    if not clicked and not _scroll_click(page, publish_btn, timeout=15000):
        raise RuntimeError("抖音：未找到或无法点击「发布」按钮")

    # 等几秒让提交完成
    time.sleep(5)

    # 等 URL 跳转（可能跳也可能不跳，不强制）
    for i in range(15):
        if "/content/manage" in page.url:
            break
        time.sleep(2)

    # 主动去管理页查最新作品
    print("🔍  去管理页验证发布结果...")
    try:
        page.goto(MANAGE_URL, wait_until="domcontentloaded")
        time.sleep(3)
    except Exception as e:
        # 发布后页面会自动跳转到 manage?enter_from=publish，
        # 此时再 goto 会互相打断——这不是失败，继续用当前页校验即可。
        print(f"   管理页跳转被发布后自动跳转打断，继续校验: {e}")

    # 发布成功最直接的证据：URL 带 enter_from=publish 或已在管理页
    try:
        current_url = page.url or ""
    except Exception:
        current_url = ""
    if "enter_from=publish" in current_url:
        print(f"✅ 发布成功（跳转参数确认）: {current_url}")
        return True

    # 找最新作品标题：在整个页面文本里找，不依赖某个卡片类名
    if expected_title:
        try:
            body_text = page.inner_text("body")
            if expected_title[:10] in body_text:
                print(f"✅ 发布成功！管理页已出现该作品: {expected_title[:20]}")
                return True
            print(f"⚠️ 管理页未找到标题，页面片段: {body_text[:160]}")
        except Exception as e:
            print(f"⚠️ 查询管理页失败: {e}")

    # 审计 A-3：无法在作品列表里核对到标题，就不能上报成功。
    # 返回 None 表示「结果未确认」，由 run() 转成待人工核对，绝不自动重试（避免重复发布）。
    if "/content/manage" in current_url:
        print("⚠️ 已跳转管理页但未核对到新作品标题，结果未确认，需人工核对")
        return None

    print(f"⚠️ 发布结果无法确认，当前地址: {current_url}")
    return None


def run(video_path: str, title: str, description: str = "", tags: list = None, private: bool = True, scheduled_at: str = None, drill: bool = False, profile_dir: str = None, login_timeout: int = 300, on_qr_wait=None, on_login=None, should_abort=None):
    """完整发布流程
    scheduled_at: 'YYYY-MM-DD HH:MM'，不传则立即发布
    drill: 演练模式，走完上传与表单填写但不点发布
    profile_dir: 该账号该平台独立的浏览器数据目录
    """
    pw, context, page = launch_context(headless=False, profile_dir=profile_dir)
    try:
        ensure_login(page, login_timeout, on_qr_wait, should_abort)
        from agent.nickname import check_before_upload
        check_before_upload(page, read_identity, on_login, should_abort)
        upload_video(page, video_path)
        fill_title(page, title, description, tags)
        set_cover_default(page)
        set_download_disabled(page)
        if private:
            set_private(page)
        set_scheduled_time(page, scheduled_at)
        # 发布前停留 5 秒复核，确认视频/封面/标题/标签/保存权限/定时都没问题
        print("⏸  停留 5 秒复核设置...")
        for remain in range(5, 0, -1):
            print(f"   倒计时 {remain}")
            time.sleep(1)
        preflight_check(
            page, title, tags or [], scheduled_at,
            repairs={
                "封面已设置": lambda: set_cover_default(page),
                "标题正确": lambda: fill_title(page, title, description, tags),
                "标签已写入": lambda: fill_title(page, title, description, tags),
                "保存权限=不允许": lambda: set_download_disabled(page),
                "已选定时发布": lambda: set_scheduled_time(page, scheduled_at),
                "定时时间正确": lambda: set_scheduled_time(page, scheduled_at),
                "已选立即发布": lambda: set_scheduled_time(page, None),
            },
        )
        if drill:
            print("\n🧪 演练模式：已完成上传与填写，跳过发布按钮")
            time.sleep(3)
            return
        published = publish_now(page, expected_title=title)

        if published is not True:
            # 未确认时按失败上报（带明确原因），避免日历被标成已发布；不自动重试
            raise RuntimeError(
                "抖音发布结果未确认：管理页未核对到新作品标题，请人工核对，避免重复发布"
            )
        print("\n✅ 全流程完成")
        print("   15秒后自动关闭浏览器...")
        time.sleep(15)
    finally:
        # 浏览器可能已被用户关闭或页面崩溃；关闭动作本身失败不应算任务失败
        try:
            context.close()
        except Exception as e:
            print(f"   关闭浏览器时出错（可忽略）: {e}")
        try:
            pw.stop()
        except Exception:
            pass


if __name__ == "__main__":
    # 测试用：python -m publish.douyin
    # 实际调用：from publish.douyin import run
    video = r"D:\工作\客户成功资料\良策内部项目\吕总IP\成品数字人\测试视频.mp4"
    run(
        video_path=video,
        title="自动化程序测试-请忽略",
        description="这是本地自动发布程序的第一次测试",
        tags=["AI出海", "自动化测试"],
        private=True,
    )
