import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const BACKEND_ROOT = path.resolve(__dirname, '..');
const PARENT_ROOT = path.resolve(BACKEND_ROOT, '..');
const hasParentApp = fs.existsSync(path.join(PARENT_ROOT, 'package.json'));

export const DATA_DIR = hasParentApp
  ? path.join(PARENT_ROOT, 'data')
  : path.join(BACKEND_ROOT, 'data');

export const STORE_PATH = path.join(DATA_DIR, 'store.json');

export const UPLOAD_DIR = path.join(BACKEND_ROOT, 'uploads');
