import './config/load-env.js';
import { createBackendApp } from './app.js';
import { initDatabase } from './config/db.js';
import { getCloudinaryConfigurationStatus } from './services/cloudinary.js';

async function startBackend() {
  const dbMode = await initDatabase();
  const app = createBackendApp();
  const PORT = Number(process.env.PORT) || 5000;
  const cloudinaryStatus = getCloudinaryConfigurationStatus();

  if (cloudinaryStatus.configured) {
    console.log('Cloudinary image uploads are configured.');
  } else {
    console.warn(
      `Cloudinary image uploads are disabled; missing ${cloudinaryStatus.missing.join(', ')}.`
    );
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Rawal Motor backend API running on http://localhost:${PORT} (storage: ${dbMode})`);
  });
}

console.log("Cloudinary Environment Check:", {
  cloudName: !!process.env.CLOUDINARY_CLOUD_NAME,
  apiKey: !!process.env.CLOUDINARY_API_KEY,
  apiSecret: !!process.env.CLOUDINARY_API_SECRET,
});

startBackend();
