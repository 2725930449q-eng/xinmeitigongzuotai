import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import AiSettingsPage from './ai';
import FeishuSettingsPage from './feishu';

/** 设置：AI 接口 / 飞书连接，统一入口 */
export default function SettingsPage() {
  return (
    <div className="p-6 space-y-6 max-w-4xl">
      <div>
        <h1 className="text-[28px] font-bold text-foreground">设置</h1>
        <p className="text-muted-foreground mt-1 text-sm">AI 接口与飞书连接</p>
      </div>

      <Tabs defaultValue="ai" className="gap-5">
        <TabsList>
          <TabsTrigger value="ai">AI 接口</TabsTrigger>
          <TabsTrigger value="feishu">飞书连接</TabsTrigger>
        </TabsList>

        <TabsContent value="ai" className="mt-4">
          <AiSettingsPage />
        </TabsContent>
        <TabsContent value="feishu" className="mt-4">
          <FeishuSettingsPage />
        </TabsContent>
      </Tabs>
    </div>
  );
}
