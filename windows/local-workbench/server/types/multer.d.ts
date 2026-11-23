declare module 'multer' {
  interface DiskStorageOptions {
    destination?:
      | string
      | ((req: unknown, file: unknown, cb: (error: Error | null, destination: string) => void) => void);
    filename?: (
      req: unknown,
      file: { originalname: string; mimetype: string },
      cb: (error: Error | null, filename: string) => void,
    ) => void;
  }

  interface StorageEngine {
    _handleFile?: unknown;
  }

  export function diskStorage(options: DiskStorageOptions): StorageEngine;
  export function memoryStorage(): StorageEngine;

  const multer: unknown;
  export default multer;
}
