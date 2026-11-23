export const ORGANIZE_WAIT_LIMIT_MS = 150_000;

export class OrganizeWaitTimeout extends Error {
  constructor() {
    super('等待整理结果已超时；本次已停止等待，但不能据此判断服务器是否已完成。请先重新读取已保存结果，不要连续重复提交。');
    this.name = 'OrganizeWaitTimeout';
  }
}

/** A local waiting deadline, not a claim about model progress or server cancellation. */
export async function boundedOrganizeRequest<T>(
  request: (signal: AbortSignal) => Promise<T>,
  controller: AbortController,
  limitMs = ORGANIZE_WAIT_LIMIT_MS,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: () => void = () => undefined;
  const deadline = new Promise<never>((_, reject) => {
    onAbort = () => reject(new Error('页面已离开，已停止等待整理结果。'));
    controller.signal.addEventListener('abort', onAbort, { once: true });
    timer = setTimeout(() => {
      // Reject timeout first so the transport's abort does not mask the useful timeout message.
      reject(new OrganizeWaitTimeout());
      controller.abort();
    }, limitMs);
  });
  try {
    if (controller.signal.aborted) throw new Error('已停止等待整理结果。');
    return await Promise.race([request(controller.signal), deadline]);
  } finally {
    clearTimeout(timer);
    controller.signal.removeEventListener('abort', onAbort);
  }
}

export function organizeWaitMessage(elapsedSeconds: number): string {
  if (elapsedSeconds >= 90) return '等待时间较长，即将达到本次等待上限。请勿重复点击或刷新提交。';
  if (elapsedSeconds >= 30) return '请求仍未返回；资料较多或 AI 服务较慢可能需要更久，目前无法确认服务器实时进度。';
  return '请求已发出，正在等待服务器整理并返回结果；尚未收到完成确认。';
}
