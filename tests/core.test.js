/**
 * Sayina Core v1 Launch Test Suite
 *
 * Verifies PDF signing & Certificate of Completion, PayFast signatures & amounts,
 * S3/local storage service security, CSPRNG OTP generation, and Express API
 * security posture (no public /uploads, active request validation, trust proxy).
 */

const crypto = require('crypto');
const request = require('supertest');
const { PDFDocument } = require('pdf-lib');

const app = require('../server/index');
const { redisClient } = require('../server/config/redis');
const { db } = require('../server/config/db');
const {
  stampSignedDocument,
  generateCertificateOfCompletion,
} = require('../server/services/pdfSigningService');
const {
  buildItnParamString,
  generateSignature,
  validateSignature,
  generateOneTimePaymentUrl,
  generateSubscriptionUrl,
} = require('../server/services/paymentService');
const { isValidPayfastIp } = require('../server/controllers/webhookController');
const { validateRequiredSignerFields } = require('../server/controllers/envelopeController');
const {
  buildKey,
  uploadBuffer,
  getFileBuffer,
  deleteFile,
} = require('../server/services/storageService');
const { generateOTP, formatPhoneNumber, sendSMSOTP } = require('../server/services/otpService');
const { renderBrandedEmail } = require('../server/services/emailService');
const {
  convertBoxToFieldCoords,
  deduplicateFields,
  resolveVerticalOverlaps,
  isTransientGeminiError,
  getThinkingLevelForModel,
  shouldFallbackModel,
} = require('../server/services/aiFieldDetectionService');
const {
  slugifyPublicForm,
  escapeCsvCell,
} = require('../server/controllers/publicFormController');
const {
  sanitizeFormSchema,
  evaluateFieldCondition,
  generateFormSubmissionPdf,
} = require('../server/services/formPdfGeneratorService');

afterAll(async () => {
  try {
    redisClient.disconnect();
  } catch (_) {}
  try {
    await db.destroy();
  } catch (_) {}
});

describe('PDF Signing & Certificate of Completion', () => {
  test('stamps signature, text, date, checkbox, and watermark into valid PDF', async () => {
    const src = await PDFDocument.create();
    src.addPage([595, 842]);
    src.addPage([595, 842]);
    const originalPdfBuffer = Buffer.from(await src.save());

    const pngDataUrl =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

    const envelope = {
      id: 'env-jest-001',
      name: 'Service Agreement — Cape Town',
      status: 'completed',
      created_at: new Date().toISOString(),
      sent_at: new Date().toISOString(),
      completed_at: new Date().toISOString(),
    };
    const organization = { name: 'LegacyBit Technologies' };
    const signers = [
      {
        id: 'signer-1',
        first_name: 'Naledi',
        last_name: 'Khumalo',
        email: 'naledi@example.co.za',
        role: 'signer',
        status: 'completed',
        signed_at: new Date().toISOString(),
        compliance_given: true,
        compliance_timestamp: new Date().toISOString(),
        compliance_ip: '197.85.10.2',
        user_agent: 'JestTestAgent/1.0',
      },
    ];
    const fields = [
      { id: 'f1', signer_id: 'signer-1', type: 'signature', page: 1, x: 72, y: 620, width: 180, height: 50, value: pngDataUrl },
      { id: 'f2', signer_id: 'signer-1', type: 'text', page: 1, x: 72, y: 540, width: 200, height: 24, value: 'Sandton' },
      { id: 'f3', signer_id: 'signer-1', type: 'date', page: 2, x: 72, y: 700, width: 120, height: 24, value: '2026-12-21' },
      { id: 'f4', signer_id: 'signer-1', type: 'checkbox', page: 2, x: 72, y: 650, width: 20, height: 20, value: 'true' },
    ];

    const { signedPdfBuffer, sha256Hash } = await stampSignedDocument({
      originalPdfBuffer,
      fields,
      signers,
      envelope,
      organization,
      includeWatermark: true,
    });

    expect(Buffer.isBuffer(signedPdfBuffer)).toBe(true);
    expect(sha256Hash).toMatch(/^[a-f0-9]{64}$/);

    const reloaded = await PDFDocument.load(signedPdfBuffer);
    expect(reloaded.getPageCount()).toBe(2);
    expect(reloaded.getKeywords()).toContain('ECT-Act-25-2002');
    expect(reloaded.getKeywords()).toContain('Sayina');

    const { certificatePdfBuffer, certificateSha256Hash } = await generateCertificateOfCompletion({
      envelope,
      organization,
      documents: [{ id: 'doc-1', name: 'Service_Agreement.pdf', page_count: 2, file_size: originalPdfBuffer.length, sha256_hash: 'a'.repeat(64) }],
      signers,
      events: [
        { action: 'envelope_created', created_at: new Date().toISOString(), ip_address: '10.0.0.1' },
        { action: 'signer_signed', created_at: new Date().toISOString(), ip_address: '197.85.10.2' },
        { action: 'envelope_completed', created_at: new Date().toISOString(), ip_address: '197.85.10.2' },
      ],
      originalHash: 'a'.repeat(64),
      signedHash: sha256Hash,
    });

    expect(certificateSha256Hash).toMatch(/^[a-f0-9]{64}$/);
    const certDoc = await PDFDocument.load(certificatePdfBuffer);
    expect(certDoc.getPageCount()).toBeGreaterThanOrEqual(1);
    expect(certDoc.getTitle()).toContain('Certificate of Completion');
  });
});

describe('PayFast Signature & Checkout Security', () => {
  test('preserves exact parameter insertion order and rejects tampered amounts', () => {
    const ordered = {
      merchant_id: '10000100',
      merchant_key: '46f0cd694581a',
      amount: '150.00',
      item_name: 'Starter Plan - Test Org',
      custom_str1: 'org-uuid',
      custom_str2: 'subscription',
      custom_str3: 'plan-uuid',
    };
    const sorted = {
      amount: '150.00',
      custom_str1: 'org-uuid',
      custom_str2: 'subscription',
      custom_str3: 'plan-uuid',
      item_name: 'Starter Plan - Test Org',
      merchant_id: '10000100',
      merchant_key: '46f0cd694581a',
    };

    const sig = generateSignature(ordered);
    const sigSorted = generateSignature(sorted);

    expect(sig).not.toBe(sigSorted);
    expect(validateSignature({ ...ordered, signature: sig })).toBe(true);
    expect(validateSignature({ ...ordered, amount: '1.00', signature: sig })).toBe(false);
  });

  test('formats ZAR Rands to 2 decimals and rejects non-positive amounts', async () => {
    const sub = await generateSubscriptionUrl({
      amount: 150,
      itemName: 'Starter Plan',
      email: 'test@sayina.co.za',
      firstName: 'Jay',
      lastName: 'Test',
      mPaymentId: 'tx-1',
      customStr1: 'org-1',
      customStr2: 'subscription',
      customStr3: 'plan-1',
    });
    expect(sub.success).toBe(true);
    expect(sub.paymentData.amount).toBe('150.00');
    expect(sub.paymentData.recurring_amount).toBe('150.00');
    expect(sub.paymentData.signature).toMatch(/^[a-f0-9]{32}$/);

    const bad = await generateOneTimePaymentUrl({ amount: 0, itemName: 'Bad', email: 'test@sayina.co.za' });
    expect(bad.success).toBe(false);
  });

  test('PayFast ITN IP validation allows legacy & AS328501 ranges and rejects untrusted IPs', async () => {
    const allowed = [
      '197.97.145.148',
      '41.74.179.200',
      '102.216.36.12',
      '102.216.37.45',
      '102.64.112.99',
      '144.126.193.139',
      '::ffff:102.216.36.12',
    ];
    for (const ip of allowed) {
      expect(await isValidPayfastIp(ip, { skipDns: true })).toBe(true);
    }

    const rejected = ['8.8.8.8', '197.64.244.17', ''];
    for (const ip of rejected) {
      expect(await isValidPayfastIp(ip, { skipDns: true })).toBe(false);
    }
  });

  test('validateSignature accepts official PayFast ITN payload with blank fields and rejects tampered amounts', () => {
    const passphrase = 'test-passphrase-secret';
    const itn = {
      m_payment_id: 'tx-itn-1',
      pf_payment_id: '123456',
      payment_status: 'COMPLETE',
      item_name: 'Starter Plan - Test Org',
      item_description: '',
      amount_gross: '150.00',
      amount_fee: '-5.75',
      amount_net: '144.25',
      custom_str1: 'org-uuid',
      custom_str2: 'subscription',
      custom_str3: 'plan-uuid',
      custom_str4: '',
      merchant_id: '10000100',
    };
    const paramStr = `${buildItnParamString(itn)}&passphrase=${encodeURIComponent(passphrase).replace(/%20/g, '+')}`;
    const signature = crypto.createHash('md5').update(paramStr).digest('hex');

    expect(validateSignature({ ...itn, signature }, passphrase)).toBe(true);
    expect(validateSignature({ ...itn, amount_gross: '1.00', signature }, passphrase)).toBe(false);
  });

  test('sanitizes non-ASCII characters (like Starter plan em-dash) and omits empty keys before signing', async () => {
    const res = await generateSubscriptionUrl({
      amount: 150,
      itemName: 'Starter Plan - Test Org',
      itemDescription: 'Perfect for individuals and small businesses — no Sayina watermark',
      email: 'test@sayina.co.za',
      firstName: '  Jacques  ',
      lastName: '',
      mPaymentId: 'tx-san-1',
      customStr1: 'org-1',
      customStr2: 'subscription',
      customStr3: 'plan-1',
    });

    expect(res.success).toBe(true);
    expect(res.paymentData.item_description).toBe('Perfect for individuals and small businesses - no Sayina watermark');
    expect(res.paymentData.name_first).toBe('Jacques');
    expect('name_last' in res.paymentData).toBe(false);
    expect(validateSignature(res.paymentData)).toBe(true);
  });
});

describe('Storage Service', () => {
  test('sanitizes path traversal attempts in buildKey', () => {
    const key = buildKey('documents', '../../etc/passwd');
    expect(key).toBe('documents/passwd');
    expect(key).not.toContain('..');
  });

  test('round-trips upload, read, and delete in test mode', async () => {
    const key = buildKey('temp', `jest-storage-${Date.now()}.txt`);
    const payload = Buffer.from('sayina-storage-test', 'utf8');
    await uploadBuffer(key, payload, 'text/plain');
    const fetched = await getFileBuffer(key);
    expect(fetched.toString('utf8')).toBe('sayina-storage-test');
    const removed = await deleteFile(key);
    expect(removed).toBe(true);
  });

  test('refuses local disk storage in production without S3', async () => {
    const prevEnv = process.env.NODE_ENV;
    const prevAllow = process.env.ALLOW_LOCAL_STORAGE;
    const prevBucket = process.env.S3_BUCKET;
    try {
      process.env.NODE_ENV = 'production';
      process.env.ALLOW_LOCAL_STORAGE = 'false';
      delete process.env.S3_BUCKET;
      await expect(
        uploadBuffer('documents/prod-check.pdf', Buffer.from('pdf'), 'application/pdf')
      ).rejects.toThrow(/S3_BUCKET/);
    } finally {
      process.env.NODE_ENV = prevEnv;
      process.env.ALLOW_LOCAL_STORAGE = prevAllow;
      if (prevBucket !== undefined) process.env.S3_BUCKET = prevBucket;
    }
  });
});

describe('OTP Generation & Phone Normalization', () => {
  test('generates 6-digit numeric strings using crypto.randomInt', () => {
    for (let i = 0; i < 50; i++) {
      const otp = generateOTP(6);
      expect(otp).toMatch(/^\d{6}$/);
    }
  });

  test('normalizes South African 9-digit, 10-digit, and E.164 phone numbers', () => {
    expect(formatPhoneNumber('789809050')).toBe('+27789809050');
    expect(formatPhoneNumber('078 980 9050')).toBe('+27789809050');
    expect(formatPhoneNumber('+27789809050')).toBe('+27789809050');
    expect(formatPhoneNumber('27789809050')).toBe('+27789809050');
  });

  test('sendSMSOTP fails cleanly when BulkSMS credentials are placeholders', async () => {
    const prevUser = process.env.BULKSMS_USERNAME;
    const prevKey = process.env.BULKSMS_API_KEY;
    try {
      process.env.BULKSMS_USERNAME = 'your_bulksms_username';
      process.env.BULKSMS_API_KEY = 'your_bulksms_api_key';
      const result = await sendSMSOTP('0789809050', '123456');
      expect(result.success).toBe(false);
      expect(result.message).toMatch(/Email/i);
    } finally {
      if (prevUser !== undefined) process.env.BULKSMS_USERNAME = prevUser;
      else delete process.env.BULKSMS_USERNAME;
      if (prevKey !== undefined) process.env.BULKSMS_API_KEY = prevKey;
      else delete process.env.BULKSMS_API_KEY;
    }
  });
});

describe('Branded Email Renderer', () => {
  test('renders Outlook-safe table CTA, Sayina logo, and escapes HTML', () => {
    const html = renderBrandedEmail({
      eyebrow: 'SIGNATURE REQUEST',
      title: 'Please review <script>alert(1)</script>',
      recipientName: 'Jacques',
      details: [{ label: 'Document', value: 'Joining Form.pdf' }],
      ctaLabel: 'Review & Sign Document',
      ctaUrl: 'https://sayina.co.za/sign/abc-123',
      fallbackUrl: 'https://sayina.co.za/sign/abc-123',
    });
    expect(html).toContain('bgcolor="#D4A832"');
    expect(html).toContain('/sayina-logo.png');
    expect(html).toContain('Joining Form.pdf');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });
});

describe('Express API Security Posture', () => {
  test('GET /health returns 200 healthy', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('healthy');
  });

  test('trust proxy is enabled for Railway IP accuracy', () => {
    expect(app.get('trust proxy')).toBe(1);
  });

  test('public /uploads static exposure is disabled (404)', async () => {
    const res = await request(app).get('/uploads/secret-contract.pdf');
    expect(res.status).toBe(404);
  });

  test('validationErrorHandler rejects empty POST /api/v1/auth/verify-otp with 400', async () => {
    const res = await request(app).post('/api/v1/auth/verify-otp').send({});
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  test('POST /api/v1/otp/signing/send does not require destination in body', async () => {
    const res = await request(app)
      .post('/api/v1/otp/signing/send')
      .send({ method: 'sms', signer_id: 'not-a-uuid', envelope_id: 'not-a-uuid' });
    expect(res.status).toBe(400);
    const messages = (res.body.errors || []).map((e) => e.msg);
    expect(messages).not.toContain('Destination is required');
    expect(messages).toContain('Invalid signer ID format');
  });

  test('POST /api/v1/ai/detect-fields requires authentication (401)', async () => {
    const res = await request(app).post('/api/v1/ai/detect-fields').send({});
    expect(res.status).toBe(401);
  });

  test('POST /api/v1/templates/from-envelope requires authentication (401)', async () => {
    const res = await request(app)
      .post('/api/v1/templates/from-envelope/00000000-0000-0000-0000-000000000000')
      .send({ name: 'Test' });
    expect(res.status).toBe(401);
  });

  test('PUT /api/v1/templates/:id/fields requires authentication (401)', async () => {
    const res = await request(app)
      .put('/api/v1/templates/00000000-0000-0000-0000-000000000000/fields')
      .send({ fields: [] });
    expect(res.status).toBe(401);
  });
});

describe('AI Field Detection Coordinate Mapping', () => {
  test('converts normalized box_2d [ymin, xmin, ymax, xmax] to top-left PDF coordinates', () => {
    const textCoords = convertBoxToFieldCoords([200, 100, 230, 500], 600, 800, 'text');
    expect(textCoords).toEqual({ x: 60, y: 160, width: 240, height: 24 });

    const cbCoords = convertBoxToFieldCoords([500, 500, 510, 510], 600, 800, 'checkbox');
    expect(cbCoords.width).toBeGreaterThanOrEqual(18);
    expect(cbCoords.width).toBeLessThanOrEqual(26);
    expect(cbCoords.width).toBe(cbCoords.height);

    const sigCoords = convertBoxToFieldCoords([900, 900, 990, 990], 600, 800, 'signature');
    expect(sigCoords.x + sigCoords.width).toBeLessThanOrEqual(600);
    expect(sigCoords.y + sigCoords.height).toBeLessThanOrEqual(800);
    expect(sigCoords.width).toBeGreaterThanOrEqual(110);
  });

  test('deduplicates overlapping boxes while preserving distinct rows', () => {
    const deduped = deduplicateFields([
      { x: 50, y: 100, width: 200, height: 24, label: 'Full Name' },
      { x: 54, y: 101, width: 196, height: 24, label: 'Full Name dup' },
      { x: 50, y: 140, width: 200, height: 24, label: 'ID Number' },
    ]);
    expect(deduped).toHaveLength(2);
    expect(deduped[0].label).toBe('Full Name');
    expect(deduped[1].label).toBe('ID Number');
  });

  test('classifies transient Gemini 503/429 errors for retry & model fallback', () => {
    expect(isTransientGeminiError({ status: 503, message: 'high demand' })).toBe(true);
    expect(isTransientGeminiError({ message: '429 rate limit exceeded' })).toBe(true);
    expect(isTransientGeminiError({ isTimeout: true, message: 'timed out' })).toBe(true);
    expect(isTransientGeminiError({ status: 401, message: 'API key not valid' })).toBe(false);
  });

  test('selects supported thinking_level per Gemini model', () => {
    expect(getThinkingLevelForModel('gemini-3.5-flash-lite')).toBe('minimal');
    expect(getThinkingLevelForModel('gemini-3.6-flash')).toBe('minimal');
    expect(getThinkingLevelForModel('gemini-4-hydrogen')).toBe('low');
    expect(getThinkingLevelForModel('gemini-3.8-flash')).toBe('low');
    expect(getThinkingLevelForModel('unknown-model')).toBe('low');
  });

  test('falls back on model-specific 400 thinking-level errors but not auth errors', () => {
    expect(
      shouldFallbackModel({
        status: 400,
        message: 'Thinking level THINKING_LEVEL_MINIMAL is not supported for this model',
      })
    ).toBe(true);
    expect(shouldFallbackModel({ status: 404, message: 'Model not found' })).toBe(true);
    expect(shouldFallbackModel({ status: 401, message: 'API key not valid' })).toBe(false);
    expect(shouldFallbackModel({ status: 403, message: 'Permission denied' })).toBe(false);
  });

  test('anchors thin underline detections bottom-up so boxes sit ON the line', () => {
    // 600x800 page: ymin=250 (y=200), ymax=260 (y=208) -> rawHeight = 8pt on underline at y=208
    const textCoords = convertBoxToFieldCoords([250, 100, 260, 500], 600, 800, 'text');
    expect(textCoords.height).toBe(18);
    expect(textCoords.y + textCoords.height).toBeCloseTo(208, 1);

    const sigCoords = convertBoxToFieldCoords([400, 100, 410, 400], 600, 800, 'signature');
    expect(sigCoords.height).toBe(30);
    expect(sigCoords.y + sigCoords.height).toBeCloseTo(328, 1);
  });

  test('resolveVerticalOverlaps trims stacked rows while preserving lower bottom edge', () => {
    const resolved = resolveVerticalOverlaps([
      { type: 'text', x: 60, y: 100, width: 200, height: 18 },
      { type: 'text', x: 60, y: 114, width: 200, height: 22 }, // bottom = 136
    ]);
    expect(resolved[0].y + resolved[0].height).toBe(118);
    expect(resolved[1].y).toBe(120);
    expect(resolved[1].y + resolved[1].height).toBe(136);
  });
});

describe('Public Signable Forms (Phase 1)', () => {
  test('slugifyPublicForm generates clean URL slugs and handles empty/special input', () => {
    expect(slugifyPublicForm('New Client Joining Form (2026)!')).toBe('new-client-joining-form-2026');
    expect(slugifyPublicForm('  ---Hello___World---  ')).toBe('hello-world');
    expect(slugifyPublicForm('!!!', 'nda')).toMatch(/^nda-[a-f0-9]{6}$/);
  });

  test('escapeCsvCell quotes commas/quotes and neutralizes Excel formula injection', () => {
    expect(escapeCsvCell('Hello, "World"')).toBe('"Hello, ""World"""');
    expect(escapeCsvCell('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(escapeCsvCell('+cmd|calc')).toBe("'+cmd|calc");
    expect(escapeCsvCell('-1+1')).toBe("'-1+1");
    expect(escapeCsvCell('@SUM(1)')).toBe("'@SUM(1)");
    expect(escapeCsvCell(null)).toBe('');
  });

  test('protected public form owner routes require authentication (401)', async () => {
    const settingsRes = await request(app)
      .put('/api/v1/forms/00000000-0000-0000-0000-000000000000/settings')
      .send({ enabled: true });
    expect(settingsRes.status).toBe(401);

    const subsRes = await request(app)
      .get('/api/v1/forms/00000000-0000-0000-0000-000000000000/submissions');
    expect(subsRes.status).toBe(401);
  });

  test('POST /api/v1/forms/public/:slug/start rejects missing name/email with 400', async () => {
    const res = await request(app)
      .post('/api/v1/forms/public/test-slug/start')
      .send({ name: 'A', email: 'not-an-email' });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });
});

describe('Form Builder & Auto-PDF Generator (Phase 2)', () => {
  test('sanitizeFormSchema normalizes types, strips empty options, and keeps conditional logic', () => {
    const clean = sanitizeFormSchema([
      { id: 'type_q', type: 'radio', label: 'Applicant Type', required: true, options: ['Individual', '', 'Company'] },
      { id: 'reg_q', type: 'unknown_type', label: 'CIPC Reg', required: true, condition: { field_id: 'type_q', operator: 'equals', value: 'Company' } },
      { id: 'sec_1', type: 'section', label: 'Docs', required: true },
    ]);
    expect(clean).toHaveLength(3);
    expect(clean[0].options).toEqual(['Individual', 'Company']);
    expect(clean[1].type).toBe('text');
    expect(clean[1].condition).toEqual({ field_id: 'type_q', operator: 'equals', value: 'Company' });
    expect(clean[2].required).toBe(false);
  });

  test('evaluateFieldCondition evaluates equals, not_equals, and contains case-insensitively', () => {
    expect(evaluateFieldCondition({ condition: { field_id: 'a', operator: 'equals', value: 'Yes' } }, { a: 'yes' })).toBe(true);
    expect(evaluateFieldCondition({ condition: { field_id: 'a', operator: 'not_equals', value: 'No' } }, { a: 'Yes' })).toBe(true);
    expect(evaluateFieldCondition({ condition: { field_id: 'a', operator: 'contains', value: 'pty' } }, { a: 'Acme (Pty) Ltd' })).toBe(true);
    expect(evaluateFieldCondition({ condition: { field_id: 'a', operator: 'equals', value: 'Yes' } }, { a: 'No' })).toBe(false);
  });

  test('generateFormSubmissionPdf produces valid A4 PDF with in-bounds signature and date coords', async () => {
    const out = await generateFormSubmissionPdf({
      formTitle: 'Client Onboarding Form',
      orgName: 'LegacyBit Technologies',
      intro: 'Please review and sign electronically.',
      termsText: 'I consent to processing under POPIA Act 4 of 2013.',
      respondent: { name: 'Thabo Mokoena', email: 'thabo@company.co.za', phone: '+27821234567' },
      answers: [
        { type: 'section', label: 'Business Info' },
        { type: 'text', label: 'Company Name', value: 'Mokoena Logistics (Pty) Ltd' },
        { type: 'checkbox', label: 'POPIA Consent', value: 'Yes' },
        { type: 'file', label: 'ID Copy', file_name: 'thabo-id.pdf' },
      ],
    });

    expect(Buffer.isBuffer(out.pdfBuffer)).toBe(true);
    expect(out.pdfBuffer.length).toBeGreaterThan(1000);
    expect(out.sha256Hash).toMatch(/^[a-f0-9]{64}$/);
    expect(out.pageCount).toBeGreaterThanOrEqual(1);

    const parsed = await PDFDocument.load(out.pdfBuffer);
    expect(parsed.getPageCount()).toBe(out.pageCount);
    const lastSize = parsed.getPages()[parsed.getPageCount() - 1].getSize();
    expect(out.signatureField.x).toBeGreaterThan(0);
    expect(out.signatureField.y).toBeGreaterThan(0);
    expect(out.signatureField.x + out.signatureField.width).toBeLessThanOrEqual(lastSize.width);
    expect(out.signatureField.y + out.signatureField.height).toBeLessThanOrEqual(lastSize.height);
    expect(out.dateField.x + out.dateField.width).toBeLessThanOrEqual(lastSize.width);
  });

  test('POST /api/v1/forms/builder requires authentication (401)', async () => {
    const res = await request(app)
      .post('/api/v1/forms/builder')
      .send({ name: 'Test Form', fields: [] });
    expect(res.status).toBe(401);
  });
});

describe('Checkbox Choice Groups (Yes / No Validation)', () => {
  const sampleFields = [
    { id: 'q1-no', type: 'checkbox', label: 'No', required: true, group_name: 'Q1' },
    { id: 'q1-yes', type: 'checkbox', label: 'Yes', required: true, group_name: 'Q1' },
    { id: 'q2-opt-a', type: 'checkbox', label: 'Opt A', required: false, group_name: 'Q2' },
    { id: 'q2-opt-b', type: 'checkbox', label: 'Opt B', required: false, group_name: 'Q2' },
    { id: 'full-name', type: 'text', label: 'Full Name', required: true, group_name: null },
  ];

  test('fails when a required Yes/No choice group has neither box selected', () => {
    const res = validateRequiredSignerFields(
      sampleFields,
      new Map([['full-name', 'Thabo Mokoena']])
    );
    expect(res.valid).toBe(false);
    expect(res.message).toMatch(/Q1/);
  });

  test('passes when only No or only Yes is selected in a required group', () => {
    const onlyNo = validateRequiredSignerFields(
      sampleFields,
      new Map([
        ['q1-no', true],
        ['full-name', 'Thabo Mokoena'],
      ])
    );
    expect(onlyNo.valid).toBe(true);

    const onlyYes = validateRequiredSignerFields(
      sampleFields,
      new Map([
        ['q1-no', false],
        ['q1-yes', true],
        ['full-name', 'Thabo Mokoena'],
      ])
    );
    expect(onlyYes.valid).toBe(true);
  });

  test('allows optional choice groups to remain unselected while still enforcing required text fields', () => {
    const missingName = validateRequiredSignerFields(
      sampleFields,
      new Map([['q1-no', true]])
    );
    expect(missingName.valid).toBe(false);
    expect(missingName.message).toMatch(/Full Name/);
  });
});
