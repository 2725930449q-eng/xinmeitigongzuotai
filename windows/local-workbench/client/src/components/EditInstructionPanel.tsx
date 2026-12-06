import { Copy, Clapperboard } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@client/src/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@client/src/components/ui/card';
import {
  EMPTY_EDIT_INSTRUCTION,
  hasStructuredInstruction,
  parseEditInstruction,
  type EditInstruction,
} from '@shared/edit-instruction';

const BLOCKS: { key: keyof EditInstruction; label: string }[] = [
  { key: 'material', label: '素材处理' },
  { key: 'subtitle', label: '字幕' },
  { key: 'emphasis', label: '重点强调' },
  { key: 'audio', label: '声音' },
  { key: 'rhythm', label: '节奏画幅' },
];

const EditInstructionPanel = ({
  content,
  instruction,
}: {
  content: string;
  instruction?: Partial<EditInstruction> | null;
}) => {
  const parsed: EditInstruction =
    instruction && hasStructuredInstruction({ ...EMPTY_EDIT_INSTRUCTION, ...instruction })
      ? { ...EMPTY_EDIT_INSTRUCTION, ...instruction }
      : parseEditInstruction(content);

  const copy = async (text: string, label: string) => {
    if (!text) {
      toast.error(`这条脚本没有「${label}」，重新生成一次即可带上`);
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${label}已复制`);
    } catch {
      toast.error('复制失败，请手动选中文本');
    }
  };

  const copyAll = async () => {
    const text = [
      parsed.material ? `素材处理：${parsed.material}` : '',
      parsed.subtitle ? `字幕：${parsed.subtitle}` : '',
      parsed.emphasis ? `重点强调：${parsed.emphasis}` : '',
      parsed.audio ? `声音：${parsed.audio}` : '',
      parsed.rhythm ? `节奏画幅：${parsed.rhythm}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    if (!text) {
      toast.error('这个脚本还没有剪映指令，重新生成一次即可带上');
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      toast.success('完整剪映指令已复制，可直接粘到剪映助手');
    } catch {
      toast.error('复制失败，请手动选中文本');
    }
  };

  const available = hasStructuredInstruction(parsed);

  return (
    <Card className="rounded-[18px]">
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
        <CardTitle className="flex items-center gap-2 text-[15px] text-[#17171c]">
          <Clapperboard className="h-4 w-4 text-[#5b3df5]" />
          剪映指令
        </CardTitle>
        <Button size="sm" variant="secondary" onClick={copyAll}>
          <Copy className="mr-1 h-3.5 w-3.5" />
          复制全部
        </Button>
      </CardHeader>
      <CardContent className="space-y-2">
        {!available ? (
          <div className="rounded-[12px] border border-[#f0f0f4] bg-[#fbfbfd] px-3 py-2.5 text-[12px] text-[#8b8b98]">
            这段脚本没有可拆分的剪映指令。旧脚本是自然语言一段话，重新生成一次就会变成
            素材 / 字幕 / 强调 / 声音 / 节奏 五段。
          </div>
        ) : (
          BLOCKS.map((block) => {
            const value = parsed[block.key] as string;
            return (
              <div
                key={block.key}
                className="group rounded-[12px] border border-[#f0f0f4] bg-[#fbfbfd] px-3 py-2.5"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11.5px] font-medium text-[#8b8b98]">{block.label}</span>
                  <button
                    type="button"
                    onClick={() => copy(value, block.label)}
                    className="text-[11px] text-[#9a9aa6] opacity-0 transition group-hover:opacity-100 hover:text-[#5b3df5]"
                  >
                    复制
                  </button>
                </div>
                <div className="mt-1 whitespace-pre-wrap text-[12.5px] leading-relaxed text-[#3f3f4a]">
                  {value || '（模型未给出这一段，可重新生成）'}
                </div>
              </div>
            );
          })
        )}
      </CardContent>
    </Card>
  );
};

export default EditInstructionPanel;
