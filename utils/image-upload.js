export const MAX_IMAGE_SIZE_BYTES = 3 * 1024 * 1024;

const DATA_URL_PATTERN = /^data:(image\/(?:png|jpe?g|webp));base64,([A-Za-z0-9+/]+={0,2})$/i;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export class ImagePayloadError extends Error {
  constructor(message, code = 'INVALID_IMAGE', statusCode = 400) {
    super(message);
    this.name = 'ImagePayloadError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

function imageFormat(buffer) {
  if (buffer.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) return 'png';
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpg';
  if (
    buffer.length >= 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

export function parseImageDataUrl(dataUrl) {
  if (typeof dataUrl !== 'string') {
    throw new ImagePayloadError('Invalid image payload. Supports PNG, JPG, or WebP.');
  }

  const match = DATA_URL_PATTERN.exec(dataUrl);
  if (!match) {
    const unsupportedImageType = /^data:image\//i.test(dataUrl);
    throw new ImagePayloadError(
      unsupportedImageType
        ? 'Unsupported image type. Choose PNG, JPG, JPEG, or WebP.'
        : 'Invalid base64 image payload.',
      unsupportedImageType ? 'UNSUPPORTED_IMAGE_TYPE' : 'INVALID_IMAGE_PAYLOAD',
      unsupportedImageType ? 415 : 400
    );
  }

  const encoded = match[2];
  if (encoded.length % 4 !== 0) {
    throw new ImagePayloadError('Invalid base64 image payload.', 'INVALID_IMAGE_PAYLOAD');
  }
  if (encoded.length > Math.ceil(MAX_IMAGE_SIZE_BYTES / 3) * 4) {
    throw new ImagePayloadError('Image must be 3 MB or smaller.', 'IMAGE_TOO_LARGE', 413);
  }

  const buffer = Buffer.from(encoded, 'base64');
  if (
    buffer.length === 0 ||
    buffer.length > MAX_IMAGE_SIZE_BYTES ||
    buffer.toString('base64') !== encoded
  ) {
    throw new ImagePayloadError(
      buffer.length > MAX_IMAGE_SIZE_BYTES
        ? 'Image must be 3 MB or smaller.'
        : 'Invalid base64 image payload.',
      buffer.length > MAX_IMAGE_SIZE_BYTES ? 'IMAGE_TOO_LARGE' : 'INVALID_IMAGE_PAYLOAD',
      buffer.length > MAX_IMAGE_SIZE_BYTES ? 413 : 400
    );
  }

  const declaredFormat = match[1].slice('image/'.length).toLowerCase().replace('jpeg', 'jpg');
  if (imageFormat(buffer) !== declaredFormat) {
    throw new ImagePayloadError(
      'Image content does not match the declared file type.',
      'INVALID_IMAGE_SIGNATURE'
    );
  }

  return { buffer, format: declaredFormat };
}
