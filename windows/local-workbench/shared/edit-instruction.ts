/**
 * 剪映指令的解析与类型（前后端共用）。
 *
 * 期望格式：
 * 【剪映指令】
 * 素材处理：...
 * 字幕：...
 * 重点强调：...
 * 声音：...
 * 节奏画幅：...
 */

export interface EditInstruction {
  material: string;
  subtitle: string;
  emphasis: string;
  audio: string;
  rhythm: string;
  raw: string;
}

export const EMPTY_EDIT_INSTRUCTION: EditInstruction = {
  material: '',
  subtitle: '',
  emphasis: '',
  audio: '',
  rhythm: '',
  raw: '',
};

const SECTION_KEYS: { key: keyof EditInstruction; labels: string[] }[] = [
  { key: 'material', labels: ['素材处理', '素材'] },
  { key: 'subtitle', labels: ['字幕'] },
  { key: 'emphasis', labels: ['重点强调', '强调'] },
  { key: 'audio', labels: ['声音', '音乐'] },
  { key: 'rhythm', labels: ['节奏画幅', '节奏与画幅', '节奏'] },
];

export function parseEditInstruction(content: string): EditInstruction {
  const start = content.indexOf('【剪映指令】');
  if (start < 0) return { ...EMPTY_EDIT_INSTRUCTION };

  const after = content.slice(start + '【剪映指令】'.length);
  const nextSection = after.indexOf('【');
  const block = (nextSection >= 0 ? after.slice(0, nextSection) : after).trim();
  if (!block) return { ...EMPTY_EDIT_INSTRUCTION };

  const result: EditInstruction = { ...EMPTY_EDIT_INSTRUCTION, raw: block };
  let currentKey: keyof EditInstruction | null = null;

  for (const rawLine of block.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;

    const matched = SECTION_KEYS.find((item) =>
      item.labels.some((label) => line.startsWith(`${label}：`) || line.startsWith(`${label}:`)),
    );

    if (matched) {
      currentKey = matched.key;
      const label = matched.labels.find(
        (item) => line.startsWith(`${item}：`) || line.startsWith(`${item}:`),
      )!;
      result[matched.key] = line.slice(label.length + 1).trim();
      continue;
    }

    if (currentKey) {
      const existing = result[currentKey] as string;
      result[currentKey] = existing ? `${existing}\n${line}` : line;
    }
  }

  return result;
}

export function hasStructuredInstruction(instruction: EditInstruction): boolean {
  return Boolean(
    instruction.material ||
      instruction.subtitle ||
      instruction.emphasis ||
      instruction.audio ||
      instruction.rhythm,
  );
}

/** 把结构化指令还原成可粘贴文本 */
export function formatEditInstruction(instruction: EditInstruction): string {
  if (hasStructuredInstruction(instruction)) {
    return [
      instruction.material ? `素材处理：${instruction.material}` : '',
      instruction.subtitle ? `字幕：${instruction.subtitle}` : '',
      instruction.emphasis ? `重点强调：${instruction.emphasis}` : '',
      instruction.audio ? `声音：${instruction.audio}` : '',
      instruction.rhythm ? `节奏画幅：${instruction.rhythm}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  }
  return instruction.raw;
}
