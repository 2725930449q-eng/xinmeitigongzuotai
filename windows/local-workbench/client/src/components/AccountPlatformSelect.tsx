import { PLATFORMS, PLATFORM_LABELS } from '@shared/api.interface';
import type { Platform } from '@shared/api.interface';

/** No implicit selection: the form must explicitly provide its selected platforms. */
export function AccountPlatformSelect({ value = [], onChange }: { value?: Platform[]; onChange: (value: Platform[]) => void }) {
  return <fieldset className="space-y-2">
    <legend className="text-sm font-medium">平台（可多选） <span className="text-destructive">*</span></legend>
    <div className="flex flex-wrap gap-2">
      {PLATFORMS.map(platform => <label key={platform} className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm transition-colors ${value.includes(platform) ? 'border-primary bg-primary/10 text-primary' : 'border-border bg-background hover:border-primary/50'}`}>
        <input type="checkbox" name="account-platforms" value={platform} checked={value.includes(platform)}
          className="h-4 w-4 accent-blue-500"
          onChange={event => onChange(PLATFORMS.filter(item => item === platform ? event.target.checked : value.includes(item)))} />
        {PLATFORM_LABELS[platform]}
      </label>)}
    </div>
    <p className="text-xs text-muted-foreground">至少选择一个，按实际运营平台勾选；不会默认全选。</p>
  </fieldset>;
}
