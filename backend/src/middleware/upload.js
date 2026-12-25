import multer from 'multer';
import path from 'path';

export const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) =>
    /jpeg|jpg|png|webp|pdf|txt|md|csv/.test(path.extname(file.originalname).toLowerCase().replace('.', ''))
      ? cb(null, true)
      : cb(new Error('Unsupported file type. Allowed: pdf, txt, md, csv, jpg, png, webp')),
});
