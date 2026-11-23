'use client';
import { getDataloom } from '@lark-apaas/client-toolkit/dataloom';
import { getDefaultBucketId } from '@lark-apaas/client-toolkit/tools/storage';
import { isLocalMode, uploadLocalFile } from '@client/src/lib/local-http';

export interface UploadFileData {
  id: string;
  filePath: string;
  bucketId: string;
  url: string;
}

export async function uploadFile(file: File): Promise<UploadFileData> {
  if (isLocalMode) {
    const { data } = await uploadLocalFile(file);
    return {
      id: data.file_path,
      filePath: data.file_path,
      bucketId: data.bucket_id,
      url: data.download_url,
    };
  }

  const dataloom = await getDataloom();
  const bucket = dataloom.storage.from(getDefaultBucketId());
  const result = await bucket.uploadFile(file);

  if (result.error) {
    throw result.error;
  }

  return {
    id: result.data.id,
    filePath: result.data.file_path,
    bucketId: result.data.bucket_id,
    url: result.data.download_url,
  };
}
