import dotenv from 'dotenv';
// const result = dotenv.config({ path: envPath });
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const configDirectory = path.dirname(fileURLToPath(import.meta.url));
const envPath = path.resolve(configDirectory, '..', '.env');
// const result = dotenv.config({ path: envPath });
const result = dotenv.config({
  path: envPath,
  override: true,
});
if (result.error && result.error.code !== 'ENOENT') {
  throw result.error;
}
