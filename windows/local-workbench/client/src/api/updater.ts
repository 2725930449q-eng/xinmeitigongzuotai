import { axiosForBackend } from '@lark-apaas/client-toolkit/utils/getAxiosForBackend';

export interface UpdaterStatus {
  currentVersion: string;
  latestVersion: string;
  updateAvailable: boolean;
  enabled: boolean;
  upgrading: boolean;
  message: string;
  checkedAt: string | null;
  lastUpgradeAt: string | null;
  lastUpgradeResult: string;
}

export async function getUpdaterStatus(): Promise<UpdaterStatus> {
  const res = await axiosForBackend.get('/api/updater/status');
  return res.data;
}

export async function checkUpdate(): Promise<UpdaterStatus> {
  const res = await axiosForBackend.post('/api/updater/check');
  return res.data;
}

export async function startUpgrade(): Promise<UpdaterStatus> {
  const res = await axiosForBackend.post('/api/updater/upgrade');
  return res.data;
}
