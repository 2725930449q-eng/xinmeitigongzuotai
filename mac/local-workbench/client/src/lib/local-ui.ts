/**
 * 本应用自带的确认弹窗（审计 A-9：不再使用 window.confirm）。
 * 纯 DOM 实现，不依赖 React 上下文，任何异步函数里都能 await。
 */

function ensureStyle() {
  if (document.getElementById('local-confirm-style')) return;
  const style = document.createElement('style');
  style.id = 'local-confirm-style';
  style.textContent = `
    .lc-confirm-mask { position: fixed; inset: 0; z-index: 9999; display: flex; align-items: center;
      justify-content: center; background: rgba(15,15,20,.45); }
    .lc-confirm-card { width: min(420px, calc(100vw - 48px)); background: #fff; border: 1px solid #e6e6ec;
      border-radius: 12px; box-shadow: 0 20px 48px -20px rgba(16,24,40,.32); padding: 20px; }
    .lc-confirm-title { font-size: 15px; font-weight: 600; color: #17171c; margin-bottom: 8px; }
    .lc-confirm-message { font-size: 13px; line-height: 22px; color: #5f5f6d; white-space: pre-wrap; word-break: break-word; }
    .lc-confirm-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 20px; }
    .lc-confirm-actions button { height: 32px; padding: 0 14px; border-radius: 8px; font-size: 13px;
      cursor: pointer; border: 1px solid #e6e6ec; background: #fff; color: #17171c; }
    .lc-confirm-actions button:hover { background: #f7f7fa; }
    .lc-confirm-actions button.primary { background: #7c5cfc; border-color: #7c5cfc; color: #fff; }
    .lc-confirm-actions button.primary:hover { background: #6b4bf0; }
  `;
  document.head.appendChild(style);
}

export function showConfirm(
  message: string,
  options?: { title?: string; confirmText?: string; cancelText?: string },
): Promise<boolean> {
  ensureStyle();
  return new Promise<boolean>((resolve) => {
    const mask = document.createElement('div');
    mask.className = 'lc-confirm-mask';
    mask.setAttribute('role', 'alertdialog');
    mask.setAttribute('aria-modal', 'true');

    const card = document.createElement('div');
    card.className = 'lc-confirm-card';

    const title = document.createElement('div');
    title.className = 'lc-confirm-title';
    title.textContent = options?.title ?? '请确认';

    const text = document.createElement('div');
    text.className = 'lc-confirm-message';
    text.textContent = message;

    const actions = document.createElement('div');
    actions.className = 'lc-confirm-actions';

    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.textContent = options?.cancelText ?? '取消';

    const confirm = document.createElement('button');
    confirm.type = 'button';
    confirm.className = 'primary';
    confirm.textContent = options?.confirmText ?? '确定';

    const close = (value: boolean) => {
      window.removeEventListener('keydown', onKey);
      mask.remove();
      resolve(value);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close(false);
      if (event.key === 'Enter') close(true);
    };

    cancel.addEventListener('click', () => close(false));
    confirm.addEventListener('click', () => close(true));
    mask.addEventListener('click', (event) => {
      if (event.target === mask) close(false);
    });
    window.addEventListener('keydown', onKey);

    actions.append(cancel, confirm);
    card.append(title, text, actions);
    mask.append(card);
    document.body.appendChild(mask);
    confirm.focus();
  });
}
