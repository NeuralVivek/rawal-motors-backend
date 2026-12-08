import { Readable } from 'node:stream';
import { v2 as cloudinary } from 'cloudinary';

const CLEANUP_WARNING =
  'Image saved, but one or more previous Cloudinary images could not be removed.';
const NETWORK_ERROR_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ENOTFOUND',
  'EAI_AGAIN',
  'ETIMEDOUT',
]);

export class CloudinaryNotConfiguredError extends Error {
  constructor() {
    super('Cloudinary image storage is not configured.');
    this.name = 'CloudinaryNotConfiguredError';
    this.code = 'CLOUDINARY_NOT_CONFIGURED';
    this.statusCode = 503;
  }
}

export class CloudinaryUploadError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = 'CloudinaryUploadError';
    this.code = details.code || 'CLOUDINARY_UPLOAD_FAILED';
    this.statusCode = details.statusCode || 502;
    this.logDetails = details.logDetails || {};
  }
}

function cloudinaryCredentials() {
  return {
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME?.trim(),
    api_key: process.env.CLOUDINARY_API_KEY?.trim(),
    api_secret: process.env.CLOUDINARY_API_SECRET?.trim(),
  };
}

function missingCredentialNames(credentials) {
  return [
    ['CLOUDINARY_CLOUD_NAME', credentials.cloud_name],
    ['CLOUDINARY_API_KEY', credentials.api_key],
    ['CLOUDINARY_API_SECRET', credentials.api_secret],
  ]
    .filter(([, value]) => !value)
    .map(([name]) => name);
}

export function getCloudinaryConfigurationStatus() {
  const missing = missingCredentialNames(cloudinaryCredentials());
  return { configured: missing.length === 0, missing };
}

function configuredCloudinary() {
  const credentials = cloudinaryCredentials();
  if (missingCredentialNames(credentials).length > 0) {
    throw new CloudinaryNotConfiguredError();
  }
  cloudinary.config({ ...credentials, secure: true });
  return cloudinary;
}

function safeProviderMessage(error) {
  const message =
    [error?.message, error?.error?.message].filter((value) => typeof value === 'string').join(': ') ||
    'No provider message was returned.';
  const credentials = cloudinaryCredentials();
  let safeMessage = message;

  for (const secret of [credentials.api_secret, credentials.api_key]) {
    if (secret) safeMessage = safeMessage.split(secret).join('[REDACTED]');
  }

  return safeMessage
    .replace(
      /(api[_-]?(?:secret|key)|signature|authorization)\s*[:=]\s*[^,\s]+/gi,
      '$1=[REDACTED]'
    )
    .slice(0, 320);
}

function toCloudinaryUploadError(error) {
  if (error instanceof CloudinaryUploadError) return error;

  const providerStatus = Number(error?.http_code || error?.statusCode || error?.status) || undefined;
  const providerCode =
    typeof error?.code === 'string'
      ? error.code.slice(0, 80)
      : typeof error?.name === 'string'
        ? error.name.slice(0, 80)
        : 'UNKNOWN';
  const providerMessage = safeProviderMessage(error);
  const details = {
    providerCode,
    providerStatus,
    providerMessage,
  };
  const providerText = providerMessage.toLowerCase();

  if (
    providerStatus === 401 ||
    providerStatus === 403 ||
    /invalid (api key|signature)|unauthorized|authentication failed/.test(providerText)
  ) {
    return new CloudinaryUploadError(
      'Cloudinary rejected the configured credentials. Verify the cloud name, API key, and API secret.',
      {
        ...details,
        code: 'CLOUDINARY_AUTH_FAILED',
        statusCode: 502,
        logDetails: details,
      }
    );
  }

  if (NETWORK_ERROR_CODES.has(providerCode) || /timed out|network error|socket hang up/.test(providerText)) {
    return new CloudinaryUploadError(
      'Could not connect to Cloudinary. Check the backend network connection and try again.',
      {
        ...details,
        code: 'CLOUDINARY_NETWORK_ERROR',
        statusCode: 503,
        logDetails: details,
      }
    );
  }

  if (providerStatus === 429) {
    return new CloudinaryUploadError(
      'Cloudinary is temporarily rate-limiting uploads. Try again shortly.',
      {
        ...details,
        code: 'CLOUDINARY_RATE_LIMITED',
        statusCode: 503,
        logDetails: details,
      }
    );
  }

  if (providerStatus === 400) {
    return new CloudinaryUploadError(
      'Cloudinary rejected this image. Choose a supported PNG, JPG, or WebP image.',
      {
        ...details,
        code: 'CLOUDINARY_IMAGE_REJECTED',
        statusCode: 400,
        logDetails: details,
      }
    );
  }

  return new CloudinaryUploadError(
    'Cloudinary could not upload this image. Check backend logs for the provider error.',
    {
      ...details,
      code: 'CLOUDINARY_UPLOAD_FAILED',
      statusCode: providerStatus >= 500 ? 503 : 502,
      logDetails: details,
    }
  );
}

export function parseCloudinaryImageUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.hostname !== 'res.cloudinary.com') return null;

    const segments = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    if (segments.length < 5 || segments[1] !== 'image' || segments[2] !== 'upload') return null;

    const versionIndex = segments.findIndex(
      (segment, index) => index >= 3 && /^v\d+$/.test(segment)
    );
    if (versionIndex < 0 || versionIndex === segments.length - 1) return null;

    const publicIdParts = segments.slice(versionIndex + 1);
    publicIdParts[publicIdParts.length - 1] = publicIdParts[publicIdParts.length - 1].replace(
      /\.(?:png|jpe?g|webp)$/i,
      ''
    );
    const publicId = publicIdParts.join('/');
    return publicId ? { cloudName: segments[0], publicId } : null;
  } catch {
    return null;
  }
}

function assetKey(asset) {
  return `${asset.cloudName}/${asset.publicId}`;
}

export async function uploadCloudinaryImage(buffer, format) {
  const client = configuredCloudinary();

  return new Promise((resolve, reject) => {
    let settled = false;
    const fail = (error) => {
      if (settled) return;
      settled = true;
      reject(toCloudinaryUploadError(error));
    };

    try {
      const uploadStream = client.uploader.upload_stream(
        {
          resource_type: 'image',
          folder: process.env.CLOUDINARY_UPLOAD_FOLDER?.trim() || 'rawal-motor',
          format,
          allowed_formats: ['png', 'jpg', 'jpeg', 'webp'],
        },
        (error, result) => {
          if (error) {
            fail(error);
            return;
          }

          let secureUrl;
          try {
            secureUrl = new URL(result?.secure_url);
          } catch {
            fail(new Error('Cloudinary returned an invalid secure URL.'));
            return;
          }

          if (
            secureUrl.protocol !== 'https:' ||
            typeof result?.public_id !== 'string' ||
            result.public_id.length === 0
          ) {
            fail(new Error('Cloudinary returned incomplete image metadata.'));
            return;
          }

          settled = true;
          resolve({ secure_url: secureUrl.toString(), public_id: result.public_id });
        }
      );

      uploadStream.on('error', fail);
      Readable.from([buffer]).pipe(uploadStream);
    } catch (error) {
      fail(error);
    }
  });
}

export async function cleanupReplacedCloudinaryImages(previousUrls, nextUrls) {
  const nextAssets = nextUrls.map((url) => parseCloudinaryImageUrl(url)).filter(Boolean);
  const nextUrlSet = new Set(nextUrls);
  const nextAssetKeys = new Set(nextAssets.map(assetKey));
  const previousAssets = [
    ...new Map(
      previousUrls
        .filter((url) => {
          if (nextUrlSet.has(url)) return false;
          const asset = parseCloudinaryImageUrl(url);
          return !asset || !nextAssetKeys.has(assetKey(asset));
        })
        .map((url) => parseCloudinaryImageUrl(url))
        .filter(Boolean)
        .map((asset) => [assetKey(asset), asset])
    ).values(),
  ];

  if (previousAssets.length === 0) return null;

  const credentials = cloudinaryCredentials();
  if (missingCredentialNames(credentials).length > 0) return CLEANUP_WARNING;

  const client = configuredCloudinary();
  let failures = 0;
  await Promise.all(
    previousAssets.map(async ({ cloudName, publicId }) => {
      if (cloudName !== credentials.cloud_name) {
        failures += 1;
        return;
      }
      try {
        const result = await client.uploader.destroy(publicId, {
          resource_type: 'image',
          invalidate: true,
        });
        if (!['ok', 'not found'].includes(result?.result)) failures += 1;
      } catch {
        failures += 1;
      }
    })
  );

  if (failures > 0) {
    console.error(`Cloudinary cleanup failed for ${failures} replaced image asset(s).`);
    return CLEANUP_WARNING;
  }
  return null;
}
