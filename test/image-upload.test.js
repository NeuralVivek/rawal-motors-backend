import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import test from 'node:test';
import { v2 as cloudinary } from 'cloudinary';
import { Category } from '../models/Category.js';
import { Product } from '../models/Product.js';
import { handleAdminImageUpload } from '../routes/admin.js';
import { ImagePayloadError, MAX_IMAGE_SIZE_BYTES, parseImageDataUrl } from '../utils/image-upload.js';
import {
  CloudinaryNotConfiguredError,
  CloudinaryUploadError,
  parseCloudinaryImageUrl,
  uploadCloudinaryImage,
} from '../services/cloudinary.js';

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

test('parses valid PNG, JPEG, and WebP data URLs', () => {
  const webp = Buffer.from('RIFFxxxxWEBP');
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0x00]);

  assert.equal(parseImageDataUrl(`data:image/png;base64,${png.toString('base64')}`).format, 'png');
  assert.equal(
    parseImageDataUrl(`data:image/jpeg;base64,${jpeg.toString('base64')}`).format,
    'jpg'
  );
  assert.equal(
    parseImageDataUrl(`data:image/webp;base64,${webp.toString('base64')}`).format,
    'webp'
  );
});

test('rejects MIME spoofing, malformed data, and payloads above 3 MB', () => {
  assert.throws(
    () => parseImageDataUrl(`data:image/jpeg;base64,${png.toString('base64')}`),
    ImagePayloadError
  );
  assert.throws(
    () => parseImageDataUrl('data:image/svg+xml;base64,PHN2Zz4='),
    (error) => error instanceof ImagePayloadError && error.statusCode === 415
  );
  assert.throws(
    () =>
      parseImageDataUrl(
        `data:image/png;base64,${Buffer.alloc(MAX_IMAGE_SIZE_BYTES + 1).toString('base64')}`
      ),
    (error) => error instanceof ImagePayloadError && error.code === 'IMAGE_TOO_LARGE'
  );
});

test('extracts Cloudinary public IDs and ignores legacy upload paths', () => {
  assert.deepEqual(
    parseCloudinaryImageUrl(
      'https://res.cloudinary.com/demo-cloud/image/upload/v123456/rawal-motor/part.webp'
    ),
    { cloudName: 'demo-cloud', publicId: 'rawal-motor/part' }
  );
  assert.equal(parseCloudinaryImageUrl('/uploads/legacy-part.jpg'), null);
});

test('category and product schemas can persist Cloudinary public IDs', () => {
  assert.ok(Category.schema.path('imagePublicId'));
  assert.ok(Product.schema.path('cloudinaryPublicIds'));
});

test('rejects uploads when Cloudinary credentials are not configured', async () => {
  const keys = ['CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET'];
  const originalValues = new Map(keys.map((key) => [key, process.env[key]]));
  keys.forEach((key) => {
    process.env[key] = '';
  });

  try {
    await assert.rejects(uploadCloudinaryImage(png, 'png'), CloudinaryNotConfiguredError);
  } finally {
    keys.forEach((key) => {
      if (originalValues.get(key) === undefined) delete process.env[key];
      else process.env[key] = originalValues.get(key);
    });
  }
});

test('uploads through the Cloudinary SDK and returns secure URL plus public ID', async () => {
  const keys = [
    'CLOUDINARY_CLOUD_NAME',
    'CLOUDINARY_API_KEY',
    'CLOUDINARY_API_SECRET',
    'CLOUDINARY_UPLOAD_FOLDER',
  ];
  const originalValues = new Map(keys.map((key) => [key, process.env[key]]));
  const originalUpload = cloudinary.uploader.upload_stream;
  const options = {};
  process.env.CLOUDINARY_CLOUD_NAME = 'unit-test-cloud';
  process.env.CLOUDINARY_API_KEY = 'unit-test-key';
  process.env.CLOUDINARY_API_SECRET = 'unit-test-secret';
  process.env.CLOUDINARY_UPLOAD_FOLDER = '';
  cloudinary.uploader.upload_stream = (uploadOptions, callback) => {
    Object.assign(options, uploadOptions);
    const stream = new Writable({
      write(_chunk, _encoding, done) {
        done();
      },
    });
    stream.on('finish', () => {
      callback(null, {
        secure_url: 'https://res.cloudinary.com/unit-test-cloud/image/upload/v1/rawal-motor/test.png',
        public_id: 'rawal-motor/test',
      });
    });
    return stream;
  };

  try {
    const uploaded = await uploadCloudinaryImage(png, 'png');
    assert.deepEqual(uploaded, {
      secure_url: 'https://res.cloudinary.com/unit-test-cloud/image/upload/v1/rawal-motor/test.png',
      public_id: 'rawal-motor/test',
    });
    assert.equal(options.folder, 'rawal-motor');
    assert.equal(options.resource_type, 'image');
  } finally {
    cloudinary.uploader.upload_stream = originalUpload;
    keys.forEach((key) => {
      if (originalValues.get(key) === undefined) delete process.env[key];
      else process.env[key] = originalValues.get(key);
    });
  }
});

test('classifies Cloudinary authentication errors without returning provider secrets', async () => {
  const keys = ['CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET'];
  const originalValues = new Map(keys.map((key) => [key, process.env[key]]));
  const originalUpload = cloudinary.uploader.upload_stream;
  process.env.CLOUDINARY_CLOUD_NAME = 'unit-test-cloud';
  process.env.CLOUDINARY_API_KEY = 'unit-test-key';
  process.env.CLOUDINARY_API_SECRET = 'unit-test-secret';
  cloudinary.uploader.upload_stream = (_options, callback) => {
    const stream = new Writable({
      write(_chunk, _encoding, done) {
        done();
      },
    });
    stream.on('finish', () => {
      callback(Object.assign(new Error('Invalid Signature'), { http_code: 401 }));
    });
    return stream;
  };

  try {
    await assert.rejects(uploadCloudinaryImage(png, 'png'), (error) => {
      assert.ok(error instanceof CloudinaryUploadError);
      assert.equal(error.code, 'CLOUDINARY_AUTH_FAILED');
      assert.match(error.message, /rejected the configured credentials/);
      assert.ok(!error.message.includes('unit-test-secret'));
      return true;
    });
  } finally {
    cloudinary.uploader.upload_stream = originalUpload;
    keys.forEach((key) => {
      if (originalValues.get(key) === undefined) delete process.env[key];
      else process.env[key] = originalValues.get(key);
    });
  }
});

test('admin upload handler returns a successful JSON response with Cloudinary metadata', async () => {
  const keys = ['CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET'];
  const originalValues = new Map(keys.map((key) => [key, process.env[key]]));
  const originalUpload = cloudinary.uploader.upload_stream;
  process.env.CLOUDINARY_CLOUD_NAME = 'unit-test-cloud';
  process.env.CLOUDINARY_API_KEY = 'unit-test-key';
  process.env.CLOUDINARY_API_SECRET = 'unit-test-secret';
  cloudinary.uploader.upload_stream = (_options, callback) => {
    const stream = new Writable({
      write(_chunk, _encoding, done) {
        done();
      },
    });
    stream.on('finish', () => {
      callback(null, {
        secure_url: 'https://res.cloudinary.com/unit-test-cloud/image/upload/v1/rawal-motor/test.png',
        public_id: 'rawal-motor/test',
      });
    });
    return stream;
  };

  const response = {
    statusCode: 200,
    body: undefined,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };

  try {
    await handleAdminImageUpload(
      { body: { dataUrl: `data:image/png;base64,${png.toString('base64')}` } },
      response
    );
    assert.equal(response.statusCode, 201);
    assert.deepEqual(response.body, {
      success: true,
      url: 'https://res.cloudinary.com/unit-test-cloud/image/upload/v1/rawal-motor/test.png',
      secure_url: 'https://res.cloudinary.com/unit-test-cloud/image/upload/v1/rawal-motor/test.png',
      public_id: 'rawal-motor/test',
    });
  } finally {
    cloudinary.uploader.upload_stream = originalUpload;
    keys.forEach((key) => {
      if (originalValues.get(key) === undefined) delete process.env[key];
      else process.env[key] = originalValues.get(key);
    });
  }
});
