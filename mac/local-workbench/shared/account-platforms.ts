import { PLATFORMS, PLATFORM_LABELS } from './api.interface';
import type { Platform } from './api.interface';

/** Existing single-platform rows remain valid. Multi-selection uses the existing varchar(50), no destructive migration. */
export function decodeAccountPlatforms(value: string | readonly Platform[] | null | undefined): Platform[] {
  const values = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : [];
  return PLATFORMS.filter(p => values.includes(p));
}

export function encodeAccountPlatforms(value: unknown, legacy?: unknown): string {
  const selected = value === undefined ? [legacy] : value;
  if (!Array.isArray(selected) || !selected.length || selected.length > PLATFORMS.length ||
      selected.some(p => !PLATFORMS.includes(p as Platform)) || new Set(selected).size !== selected.length) {
    throw new Error('请至少选择一个有效平台，且不能重复');
  }
  if (value !== undefined && legacy !== undefined && !selected.includes(legacy)) throw new Error('平台字段不一致，请重新选择');
  return decodeAccountPlatforms(selected as Platform[]).join(',');
}

export function accountPlatformLabels(value: string | readonly Platform[] | null | undefined): string {
  return decodeAccountPlatforms(value).map(p => PLATFORM_LABELS[p]).join('、');
}
