import { useState, useRef, useEffect, useCallback } from 'react';
import { Pencil } from 'lucide-react';
import { toast } from 'sonner';
import { extractErrorMessage } from '@client/src/utils/error-message';

import { Input } from '@client/src/components/ui/input';
import { Button } from '@client/src/components/ui/button';

interface EditableTitleProps {
  value: string;
  onSave: (newValue: string) => void | Promise<void>;
  maxLength?: number;
  className?: string;
  iconSize?: number;
  /** 是否阻止点击事件冒泡（用于卡片内的标题，避免触发卡片跳转） */
  stopPropagation?: boolean;
}

export const EditableTitle: React.FC<EditableTitleProps> = ({
  value,
  onSave,
  maxLength = 30,
  className = '',
  iconSize = 16,
  stopPropagation = false,
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const [isSaving, setIsSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // 外部 value 变化时同步 draft（非编辑态）
  useEffect(() => {
    if (!isEditing) {
      setDraft(value);
    }
  }, [value, isEditing]);

  // 进入编辑态时自动 focus + 全选
  useEffect(() => {
    if (isEditing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [isEditing]);

  const handleStartEdit = useCallback(
    (e: React.MouseEvent) => {
      if (stopPropagation) e.stopPropagation();
      setDraft(value);
      setIsEditing(true);
    },
    [stopPropagation, value],
  );

  const handleCancel = useCallback(() => {
    setDraft(value);
    setIsEditing(false);
  }, [value]);

  const handleSave = useCallback(async () => {
    const trimmed = draft.trim();
    if (!trimmed) {
      toast.error('标题不能为空');
      return;
    }
    if (trimmed === value) {
      setIsEditing(false);
      return;
    }
    if (trimmed.length > maxLength) {
      toast.error(`标题不能超过 ${maxLength} 字`);
      return;
    }

    setIsSaving(true);
    try {
      await onSave(trimmed);
      setIsEditing(false);
    } catch (error: unknown) {
      toast.error(extractErrorMessage(error, '保存失败'));
      // 失败保留编辑态
    } finally {
      setIsSaving(false);
    }
  }, [draft, value, maxLength, onSave]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        void handleSave();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        handleCancel();
      }
    },
    [handleSave, handleCancel],
  );

  const handleBlur = useCallback(() => {
    // 失焦时保存
    void handleSave();
  }, [handleSave]);

  // 阻止 input 内点击冒泡到父卡片
  const handleInputClick = useCallback(
    (e: React.MouseEvent) => {
      if (stopPropagation) e.stopPropagation();
    },
    [stopPropagation],
  );

  if (isEditing) {
    return (
      <Input
        ref={inputRef}
        value={draft}
        onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
          setDraft(e.target.value)
        }
        onKeyDown={handleKeyDown}
        onBlur={handleBlur}
        onClick={handleInputClick}
        disabled={isSaving}
        maxLength={maxLength}
        className={`h-auto min-h-[1.5em] py-0.5 ${className}`}
        aria-label="编辑标题"
      />
    );
  }

  return (
    <span
      className={`group inline-flex items-center gap-1.5 cursor-text ${className}`}
      onClick={handleStartEdit}
      title={value}
    >
      <span className="truncate">{value}</span>
      <Button
        variant="ghost"
        size="icon"
        className="opacity-0 group-hover:opacity-100 transition-opacity h-6 w-6 text-muted-foreground hover:text-foreground hover:bg-transparent flex-shrink-0"
        onClick={handleStartEdit}
        aria-label="编辑标题"
        tabIndex={-1}
      >
        <Pencil size={iconSize} />
      </Button>
    </span>
  );
};

export default EditableTitle;
