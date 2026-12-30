import AiSettingsPage from './ai';

/** 设置：AI 接口统一入口 */
export default function SettingsPage() {
  return (
    <div className="p-6 space-y-6 max-w-4xl">
      <div>
        <h1 className="text-[28px] font-bold text-foreground">设置</h1>
        <p className="text-muted-foreground mt-1 text-sm">AI 接口与服务配置</p>
      </div>

      <div className="mt-4">
        <AiSettingsPage />
      </div>
    </div>
  );
}
