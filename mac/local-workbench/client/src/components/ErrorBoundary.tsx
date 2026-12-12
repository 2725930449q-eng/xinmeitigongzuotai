import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

/**
 * 路由级错误边界（审计 B-9）：某个页面渲染崩溃时，不把整站白屏，
 * 给出错误说明与「重新加载」入口。
 */
export default class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  State
> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || '页面渲染出错' };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    // 只打印概要，避免把用户数据写进控制台
    console.error('[页面错误]', error.name, error.message, info.componentStack?.slice(0, 300));
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3 p-6 text-center">
        <div className="text-4xl">😵</div>
        <h2 className="text-lg font-semibold text-foreground">这个页面出错了</h2>
        <p className="max-w-[460px] text-sm text-muted-foreground">
          {this.state.message}。可以先点下面按钮重新加载；如果反复出现，请把操作步骤告诉维护人员。
        </p>
        <button
          type="button"
          className="rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground"
          onClick={() => window.location.reload()}
        >
          重新加载
        </button>
      </div>
    );
  }
}
