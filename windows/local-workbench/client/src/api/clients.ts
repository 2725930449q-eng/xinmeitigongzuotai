import { logger } from '@lark-apaas/client-toolkit/logger';
import { axiosForBackend } from '@lark-apaas/client-toolkit/utils/getAxiosForBackend';
import { getDataloom } from '@lark-apaas/client-toolkit/dataloom';
import { getDefaultBucketId } from '@lark-apaas/client-toolkit/tools/storage';
import { isLocalMode, uploadLocalFile } from '@client/src/lib/local-http';
import type {
  Client,
  ClientKbSummary,
  ClientDocument,
  ClientListResponse,
  ClientCreateRequest,
  ClientUpdateRequest,
  ClientDocumentListResponse,
  ClientDocumentCreateRequest,
  ClientDocumentUploadResponse,
  ClientKbGenerateResponse,
  ClientKbSyncResponse,
} from '@shared/api.interface';

// Local extension keeps the frontend compatible while shared contracts roll out.
export type ClientKnowledgeSummary = ClientKbSummary & {
  categories?: { title: string; content: string }[];
  sources?: string[];
};

export async function organizeClient(clientId: string, notes?: string, signal?: AbortSignal): Promise<{ summary: ClientKnowledgeSummary }> {
  const res = await axiosForBackend.post(`/api/clients/${clientId}/organize`, { notes }, { signal, timeout: 150_000 });
  return res.data;
}

export async function saveClientKnowledge(clientId: string, summary: ClientKnowledgeSummary): Promise<Client> {
  const res = await axiosForBackend.patch(`/api/clients/${clientId}/knowledge`, { summary });
  return res.data;
}

export async function saveClientNotes(clientId: string, notes: string): Promise<ClientDocument> {
  const res = await axiosForBackend.post(`/api/clients/${clientId}/materials/notes`, { notes });
  return res.data;
}

export async function saveKnowledgeDocument(clientId: string, summary: ClientKnowledgeSummary): Promise<ClientDocument> {
  const res = await axiosForBackend.post(`/api/clients/${clientId}/knowledge/document`, { summary });
  return res.data;
}

export interface ClientListParams {
  page?: number;
  pageSize?: number;
  industry?: string;
  keyword?: string;
}

export async function getList(
  params?: ClientListParams,
): Promise<ClientListResponse> {
  try {
    const res = await axiosForBackend.get('/api/clients', { params });
    return res.data;
  } catch (error) {
    logger.error('获取客户列表失败', error);
    throw error;
  }
}

export async function getById(id: string): Promise<Client> {
  try {
    const res = await axiosForBackend.get(`/api/clients/${id}`);
    return res.data;
  } catch (error) {
    logger.error('获取客户详情失败', error);
    throw error;
  }
}

export async function create(data: ClientCreateRequest): Promise<Client> {
  try {
    const res = await axiosForBackend.post('/api/clients', data);
    return res.data;
  } catch (error) {
    logger.error('创建客户失败', error);
    throw error;
  }
}

export async function update(
  id: string,
  data: ClientUpdateRequest,
): Promise<Client> {
  try {
    const res = await axiosForBackend.patch(`/api/clients/${id}`, data);
    return res.data;
  } catch (error) {
    logger.error('更新客户失败', error);
    throw error;
  }
}

export async function remove(id: string): Promise<void> {
  try {
    await axiosForBackend.delete(`/api/clients/${id}`);
  } catch (error) {
    logger.error('删除客户失败', error);
    throw error;
  }
}

export async function getDocuments(
  clientId: string,
): Promise<ClientDocumentListResponse> {
  try {
    const res = await axiosForBackend.get(`/api/clients/${clientId}/documents`);
    return res.data;
  } catch (error) {
    logger.error('获取客户文档列表失败', error);
    throw error;
  }
}

export async function uploadDocument(
  clientId: string,
  file: File,
): Promise<ClientDocumentUploadResponse> {
  const bucketId = getDefaultBucketId();
  logger.info('开始上传文件', { fileName: file.name, fileSize: file.size, bucketId });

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
    const body: ClientDocumentCreateRequest = {
      fileName: file.name,
      fileSize: file.size,
      fileUrl: uploadData.download_url,
      filePath: uploadData.file_path,
      bucketId: uploadData.bucket_id,
    };
    const res = await axiosForBackend.post(
      `/api/clients/${clientId}/documents`,
      body,
    );
    logger.info('文档保存成功', { docId: res.data?.id });
    return res.data;
  } catch (error) {
    logger.error('保存文档信息失败', error);
    throw error;
  }
}

export async function deleteDocument(
  clientId: string,
  docId: string,
): Promise<void> {
  try {
    await axiosForBackend.delete(
      `/api/clients/${clientId}/documents/${docId}`,
    );
  } catch (error) {
    logger.error('删除客户文档失败', error);
    throw error;
  }
}

export async function generateKbSummary(
  clientId: string,
): Promise<ClientKbGenerateResponse> {
  try {
    const res = await axiosForBackend.post(
      `/api/clients/${clientId}/generate-kb`,
    );
    return res.data;
  } catch (error) {
    logger.error('生成客户知识库总结失败', error);
    throw error;
  }
}

export async function syncKbToFeishu(
  clientId: string,
): Promise<ClientKbSyncResponse> {
  try {
    const res = await axiosForBackend.post(
      `/api/clients/${clientId}/sync-to-feishu`,
    );
    return res.data;
  } catch (error) {
    logger.error('同步客户知识库到飞书失败', error);
    throw error;
  }
}
