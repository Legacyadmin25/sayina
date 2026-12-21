/**
 * Persistent Object Storage Service (AWS S3 — af-south-1 Cape Town)
 *
 * Supports AWS S3 (default af-south-1 for SA/POPIA data residency) and any
 * S3-compatible endpoint (via S3_ENDPOINT). Falls back to local disk storage
 * in development/test (or when ALLOW_LOCAL_STORAGE=true).
 */

const fs = require('fs');
const path = require('path');
const {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  HeadObjectCommand
} = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');

const UPLOADS_ROOT = path.resolve(__dirname, '../../uploads');

let cachedClient = null;
let cachedConfigKey = null;

/**
 * Returns true when S3 credentials and bucket are configured.
 */
const isS3Configured = () => Boolean(
  process.env.S3_BUCKET &&
  process.env.AWS_ACCESS_KEY_ID &&
  process.env.AWS_SECRET_ACCESS_KEY
);

/**
 * Lazily instantiate S3Client so env vars loaded after import are respected.
 */
const getS3Client = () => {
  const region = process.env.AWS_REGION || 'af-south-1';
  const endpoint = process.env.S3_ENDPOINT || '';
  const configKey = `${region}|${endpoint}|${process.env.AWS_ACCESS_KEY_ID || ''}`;

  if (cachedClient && cachedConfigKey === configKey) {
    return cachedClient;
  }

  const clientConfig = {
    region,
    credentials: {
      accessKeyId: process.env.AWS_ACCESS_KEY_ID,
      secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY
    }
  };

  if (endpoint) {
    clientConfig.endpoint = endpoint;
    clientConfig.forcePathStyle = true;
  }

  cachedClient = new S3Client(clientConfig);
  cachedConfigKey = configKey;
  return cachedClient;
};

/**
 * Sanitize folder/filename segments and build a safe storage key.
 */
const buildKey = (folder, filename) => {
  const cleanFolder = String(folder || 'misc')
    .replace(/\\/g, '/')
    .replace(/\.\./g, '')
    .replace(/^\/+|\/+$/g, '')
    .replace(/[^a-zA-Z0-9/_-]/g, '_');

  const cleanFilename = path.basename(String(filename || 'file'))
    .replace(/\.\./g, '')
    .replace(/[^a-zA-Z0-9._-]/g, '_');

  return `${cleanFolder}/${cleanFilename}`;
};

/**
 * Parse an s3://bucket/key URI or return the default bucket + cleaned key.
 */
const parseS3Uri = (keyOrUri) => {
  const raw = String(keyOrUri || '');
  if (raw.startsWith('s3://')) {
    const withoutScheme = raw.slice('s3://'.length);
    const slashIdx = withoutScheme.indexOf('/');
    if (slashIdx === -1) {
      throw new Error(`Invalid S3 URI: ${raw}`);
    }
    return {
      bucket: withoutScheme.slice(0, slashIdx),
      key: withoutScheme.slice(slashIdx + 1)
    };
  }
  return {
    bucket: process.env.S3_BUCKET,
    key: raw.replace(/^\/+/, '')
  };
};

/**
 * Convert an S3 GetObject Body stream to a Buffer.
 */
const streamToBuffer = async (body) => {
  if (!body) return Buffer.alloc(0);
  if (Buffer.isBuffer(body)) return body;
  if (typeof body.transformToByteArray === 'function') {
    return Buffer.from(await body.transformToByteArray());
  }
  const chunks = [];
  for await (const chunk of body) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
};

/**
 * Resolve a local path safely under uploads/ (or allow existing local path in dev/test).
 */
const resolveLocalPath = (keyOrPath) => {
  const raw = String(keyOrPath || '');
  if (path.isAbsolute(raw)) {
    const normalized = path.resolve(raw);
    if (normalized.startsWith(UPLOADS_ROOT + path.sep) || normalized === UPLOADS_ROOT) {
      return normalized;
    }
    if (process.env.NODE_ENV !== 'production' && fs.existsSync(normalized)) {
      return normalized;
    }
    throw new Error('Invalid local storage path');
  }
  const resolved = path.resolve(UPLOADS_ROOT, raw);
  if (!resolved.startsWith(UPLOADS_ROOT + path.sep) && resolved !== UPLOADS_ROOT) {
    throw new Error('Path traversal attempt blocked');
  }
  return resolved;
};

/**
 * Upload a Buffer to S3 (with AES-256 SSE) or local disk in dev/test.
 */
const uploadBuffer = async (key, buffer, contentType = 'application/pdf', metadata = {}) => {
  const safeKey = String(key || '').replace(/\\/g, '/').replace(/^\/+/, '');
  if (!safeKey || safeKey.includes('..')) {
    throw new Error(`Invalid storage key: ${key}`);
  }

  if (isS3Configured()) {
    const s3 = getS3Client();
    const bucket = process.env.S3_BUCKET;

    const stringMetadata = {};
    for (const [k, v] of Object.entries(metadata || {})) {
      if (v !== undefined && v !== null) {
        stringMetadata[k] = String(v);
      }
    }

    await s3.send(new PutObjectCommand({
      Bucket: bucket,
      Key: safeKey,
      Body: buffer,
      ContentType: contentType,
      ServerSideEncryption: 'AES256',
      Metadata: stringMetadata
    }));

    return {
      storage: 's3',
      key: safeKey,
      uri: `s3://${bucket}/${safeKey}`
    };
  }

  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_LOCAL_STORAGE !== 'true') {
    throw new Error('Persistent storage (S3_BUCKET / AWS credentials) is required in production');
  }

  const localPath = resolveLocalPath(safeKey);
  fs.mkdirSync(path.dirname(localPath), { recursive: true });
  fs.writeFileSync(localPath, buffer);

  return {
    storage: 'local',
    key: safeKey,
    path: localPath
  };
};

/**
 * Upload a local file (e.g., multer temp upload) to storage and optionally unlink local copy.
 */
const uploadLocalFile = async (key, localPath, contentType = 'application/pdf', removeLocal = true) => {
  const buffer = fs.readFileSync(localPath);
  const result = await uploadBuffer(key, buffer, contentType);
  if (result.storage === 's3' && removeLocal) {
    try {
      fs.unlinkSync(localPath);
    } catch (_) {
      // Ignore cleanup failures on temp files
    }
  }
  return result;
};

/**
 * Retrieve file contents as a Buffer from S3 or local disk.
 */
const getFileBuffer = async (keyOrPath) => {
  const raw = String(keyOrPath || '');
  if (!raw) {
    throw new Error('Storage key or path is required');
  }

  if (raw.startsWith('s3://')) {
    if (!isS3Configured()) {
      throw new Error('S3 credentials are required to read s3:// objects');
    }
    const { bucket, key } = parseS3Uri(raw);
    const s3 = getS3Client();
    const response = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    return streamToBuffer(response.Body);
  }

  if (isS3Configured() && !fs.existsSync(raw)) {
    const { bucket, key } = parseS3Uri(raw);
    const s3 = getS3Client();
    const response = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    return streamToBuffer(response.Body);
  }

  const localPath = resolveLocalPath(raw);
  return fs.readFileSync(localPath);
};

/**
 * Check whether an object exists in storage.
 */
const fileExists = async (keyOrPath) => {
  const raw = String(keyOrPath || '');
  if (!raw) return false;

  if (raw.startsWith('s3://') || (isS3Configured() && !fs.existsSync(raw))) {
    if (!isS3Configured()) return false;
    try {
      const { bucket, key } = parseS3Uri(raw);
      const s3 = getS3Client();
      await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
      return true;
    } catch (_) {
      return false;
    }
  }

  try {
    const localPath = resolveLocalPath(raw);
    return fs.existsSync(localPath);
  } catch (_) {
    return false;
  }
};

/**
 * Generate a short-lived presigned download URL for an S3 object.
 * Returns null if S3 is not configured.
 */
const getSignedDownloadUrl = async (keyOrPath, expiresInSeconds = 300, downloadFilename = null) => {
  if (!isS3Configured()) {
    return null;
  }

  const { bucket, key } = parseS3Uri(keyOrPath);
  const commandInput = {
    Bucket: bucket,
    Key: key
  };

  if (downloadFilename) {
    const safeFilename = path.basename(String(downloadFilename)).replace(/["\r\n]/g, '_');
    commandInput.ResponseContentDisposition = `attachment; filename="${safeFilename}"`;
  }

  const s3 = getS3Client();
  return getSignedUrl(s3, new GetObjectCommand(commandInput), {
    expiresIn: expiresInSeconds
  });
};

/**
 * Delete a file from S3 or local disk.
 */
const deleteFile = async (keyOrPath) => {
  const raw = String(keyOrPath || '');
  if (!raw) return false;

  if (raw.startsWith('s3://')) {
    if (!isS3Configured()) return false;
    const { bucket, key } = parseS3Uri(raw);
    const s3 = getS3Client();
    await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    return true;
  }

  if (isS3Configured() && !fs.existsSync(raw)) {
    const { bucket, key } = parseS3Uri(raw);
    const s3 = getS3Client();
    await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    return true;
  }

  try {
    const localPath = resolveLocalPath(raw);
    if (fs.existsSync(localPath)) {
      fs.unlinkSync(localPath);
      return true;
    }
    return false;
  } catch (_) {
    return false;
  }
};

module.exports = {
  isS3Configured,
  buildKey,
  uploadBuffer,
  uploadLocalFile,
  getFileBuffer,
  fileExists,
  getSignedDownloadUrl,
  deleteFile
};
