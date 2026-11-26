import { logger } from '@lark-apaas/client-toolkit/logger';
import { axiosForBackend } from '@lark-apaas/client-toolkit/utils/getAxiosForBackend';
import { getDataloom } from '@lark-apaas/client-toolkit/dataloom';
import { getDefaultBucketId } from '@lark-apaas/client-toolkit/tools/storage';
import { isLocalMode, uploadLocalFile } from '@client/src/lib/local-http';
import type {
  Account,
  AccountListResponse,
  AccountCreateRequest,
  AccountUpdateRequest,
  AccountDocument,
  AccountDocumentListResponse,
  AccountDocumentCreateRequest,
  AccountKbSummary,
  AccountSyncFeishuResponse,
} from '@shared/api.interface';

export interface AccountListParams {
  page?: number;
  pageSize?: number;
  platform?: string;
  monetizationType?: string;
  clientId?: string;
  keyword?: string;
}

export async function getList(
  params?: AccountListParams,
): Promise<AccountListResponse> {
  try {
    const res = await axiosForBackend.get('/api/accounts', { params });
    return res.data;
  } catch (error) {
    logger.error('获取账号列表失败', error);
    throw error;
  }
}

export async function getById(id: string): Promise<Account> {
  try {
    const res = await axiosForBackend.get(`/api/accounts/${id}`);
    return res.data;
  } catch (error) {
    logger.error('获取账号详情失败', error);
    throw error;
  }
}

export async function create(data: AccountCreateRequest): Promise<Account> {
  try {
    const res = await axiosForBackend.post('/api/accounts', data);
    return res.data;
  } catch (error) {
    logger.error('创建账号失败', error);
    throw error;
  }
}

export async function update(
  id: string,
  data: AccountUpdateRequest,
): Promise<Account> {
  try {
    const res = await axiosForBackend.patch(`/api/accounts/${id}`, data);
    return res.data;
  } catch (error) {
    logger.error('更新账号失败', error);
    throw error;
  }
}

export async function remove(id: string): Promise<void> {
  try {
    await axiosForBackend.delete(`/api/accounts/${id}`);
  } catch (error) {
    logger.error('删除账号失败', error);
    throw error;
  }
}

export async function getDocuments(
  accountId: string,
): Promise<AccountDocumentListResponse> {
  try {
    const res = await axiosForBackend.get(
      `/api/accounts/${accountId}/documents`,
    );
    return res.data;
  } catch (error) {
    logger.error('获取账号文档列表失败', error);
    throw error;
  }
}

export async function uploadDocument(
  accountId: string,
  file: File,
): Promise<AccountDocument> {
  const bucketId = getDefaultBucketId();
  logger.info('开始上传账号文件', {
    fileName: file.name,
    fileSize: file.size,
    bucketId,
  });

  let uploadData: {
    download_url: string;
    file_path: string;
    bucket_id: string;
  };
  try {
    if (isLocalMode) {
      const { data } = await uploadLocalFile(file);
      uploadData = data;
      logger.info('本地文件上传成功', { filePath: data.file_path });
    } else {
      const dataloom = await getDataloom();
      const { data, error } = await dataloom
        .storage
        .from(bucketId)
        .uploadFile(file);
      if (error || !data) {
        const errObj = error as { message?: string; error_msg?: string } | null;
        const errMsg = errObj?.message || errObj?.error_msg || '文件上传失败';
        logger.error('云存储上传失败', errMsg);
        throw new Error(errMsg);
      }
      uploadData = data;
      logger.info('云存储上传成功', { filePath: data.file_path });
    }
  } catch (error) {
    logger.error('文件上传异常', error);
    throw error;
  }

  try {
    const ext = file.name.lastIndexOf('.') >= 0
      ? file.name.slice(file.name.lastIndexOf('.') + 1).toLowerCase()
      : '';
    const body: AccountDocumentCreateRequest = {
      fileName: file.name,
      fileType: ext,
      fileSize: file.size,
      fileUrl: uploadData.download_url,
      filePath: uploadData.file_path,
      bucketId: uploadData.bucket_id,
    };
    const res = await axiosForBackend.post(
      `/api/accounts/${accountId}/documents`,
      body,
    );
    logger.info('账号文档保存成功', { docId: res.data?.id });
    return res.data;
  } catch (error) {
    logger.error('保存账号文档信息失败', error);
    throw error;
  }
}

export async function deleteDocument(
  accountId: string,
  docId: string,
): Promise<void> {
  try {
    await axiosForBackend.delete(
      `/api/accounts/${accountId}/documents/${docId}`,
    );
  } catch (error) {
    logger.error('删除账号文档失败', error);
    throw error;
  }
}

export async function generateKbSummary(
  accountId: string,
): Promise<{ summary: AccountKbSummary; kbSynced: boolean }> {
  try {
    const res = await axiosForBackend.post(
      `/api/accounts/${accountId}/generate-kb`,
    );
    return res.data;
  } catch (error) {
    logger.error('生成账号知识库总结失败', error);
    throw error;
  }
}

export async function syncKbToFeishu(
  accountId: string,
): Promise<AccountSyncFeishuResponse> {
  try {
    const res = await axiosForBackend.post(
      `/api/accounts/${accountId}/sync-to-feishu`,
    );
    return res.data;
  } catch (error) {
    logger.error('同步账号知识库到飞书失败', error);
    throw error;
  }
}
