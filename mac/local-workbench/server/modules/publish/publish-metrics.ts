import type { PublishData } from '@shared/api.interface';

/** Missing metrics are not zero metrics; only accept complete, finite numeric observations. */
export function isCompletePublishData(value: unknown): value is PublishData {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const data = value as Record<string, unknown>;
  const counts = ['views', 'likes', 'comments', 'shares', 'followersGained'];
  for (const key of counts) {
    if (typeof data[key] !== 'number' || !Number.isSafeInteger(data[key]) || (data[key] as number) < 0) return false;
  }
  return typeof data.completionRate === 'number' && Number.isFinite(data.completionRate)
    && data.completionRate >= 0 && data.completionRate <= 1;
}
