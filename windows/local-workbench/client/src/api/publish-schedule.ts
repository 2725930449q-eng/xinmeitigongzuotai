import { axiosForBackend } from '@lark-apaas/client-toolkit/utils/getAxiosForBackend';
import type { AccountPublishRule, Platform } from '@shared/api.interface';

export interface ScheduleSlot {
  accountId: string;
  clientId?: string;
  clientName?: string;
  accountName?: string;
  date: string;
  slotIndex: number;
  time?: string;
  platforms: Platform[];
  skipped: boolean;
  effectiveDate?: string;
  derivedStatus: 'needs_schedule' | 'scheduled' | 'in_progress' | 'published' | 'partial' | 'failed' | 'skipped';
  platformStatus: Record<string, string>;
  workGroupId?: string;
  taskId?: string;
  title?: string;
}

export interface ScheduleSlotsResponse {
  slots: ScheduleSlot[];
  accounts: Array<{ id: string; accountName: string; clientName?: string; rule: AccountPublishRule; platforms: Platform[] }>;
}

export async function getSlots(params: { from: string; to: string; accountId?: string; clientId?: string }): Promise<ScheduleSlotsResponse> {
  const res = await axiosForBackend.get('/api/publish-schedule/slots', { params });
  return res.data;
}

export async function skipSlot(params: { accountId: string; date: string; slotIndex?: number }): Promise<{ ok: true }> {
  const res = await axiosForBackend.post('/api/publish-schedule/skip', params);
  return res.data;
}

export async function unskipSlot(params: { accountId: string; date: string; slotIndex?: number }): Promise<{ ok: true }> {
  const res = await axiosForBackend.post('/api/publish-schedule/unskip', params);
  return res.data;
}
