import multer from 'multer';
import { env } from '../config/env.js';
import { AppError } from '../utils/timeout.js';

const storage = multer.memoryStorage();

export const uploadSingle = multer({
  storage,
  limits: {
    fileSize: env.maxFileSizeBytes,
    files: 1,
    fields: 30,
  },
}).single('file');

export const uploadBulk = multer({
  storage,
  limits: {
    fileSize: env.maxFileSizeBytes,
    files: env.maxBulkFiles,
    fields: 30,
  },
}).array('files', env.maxBulkFiles);

export function requireUploadedFile(file: Express.Multer.File | undefined): Express.Multer.File {
  if (!file) {
    throw new AppError('No image file uploaded. Provide multipart field "file".', 400, 'MISSING_FILE');
  }
  return file;
}
