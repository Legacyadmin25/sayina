const crypto = require('crypto');
const { v4: uuidv4 } = require('uuid');
const { PDFDocument } = require('pdf-lib');
const { db } = require('../config/db');
const { ApiError } = require('../middleware/errorMiddleware');
const { getFileBuffer } = require('../services/storageService');
const { formatPhoneNumber } = require('../services/otpService');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Turn an arbitrary string into a clean URL-safe slug for public forms.
 */
function slugifyPublicForm(input, fallbackPrefix = 'form') {
  const cleaned = String(input || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '');

  if (cleaned) return cleaned;
  return `${fallbackPrefix}-${crypto.randomBytes(3).toString('hex')}`;
}

/**
 * Escape a single CSV cell safely, neutralizing Excel formula injection
 * for values starting with =, +, -, @, or tab characters.
 */
function escapeCsvCell(value) {
  if (value === null || value === undefined) return '';
  let str = String(value).replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  if (str.length > 0 && /^[=+\-@\t]/.test(str)) {
    str = `'${str}`;
  }

  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Map template_fields.type onto the canonical fields.type Postgres enum:
 * ['signature', 'initial', 'date', 'text', 'checkbox']
 */
function normalizeFieldTypeForEnvelope(rawType) {
  const val = String(rawType || 'text').toLowerCase().trim();
  if (val === 'initials' || val === 'initial') return 'initial';
  if (['signature', 'initial', 'date', 'text', 'checkbox'].includes(val)) {
    return val;
  }
  return 'text';
}

/**
 * Format a field value cleanly for JSON/CSV submissions export so base64
 * signature/initials PNGs never bloat exports.
 */
function normalizeFieldValueForExport(field) {
  const raw = field?.value;
  const type = String(field?.type || '').toLowerCase();

  if (type === 'signature' || type === 'initial' || type === 'initials') {
    return raw ? 'Signed' : '';
  }
  if (type === 'checkbox') {
    if (raw === null || raw === undefined || raw === '') return '';
    const v = String(raw).toLowerCase().trim();
    return v === 'true' || v === '1' || v === 'yes' || v === 'checked' ? 'Yes' : 'No';
  }
  if (raw === null || raw === undefined) return '';
  return String(raw).trim();
}

/**
 * @desc    Enable/disable and configure Public Signable Form settings for a template
 * @route   PUT /api/v1/forms/:templateId/settings
 * @access  Private (owner org, verified email)
 */
const updatePublicFormSettings = async (req, res, next) => {
  try {
    const { templateId } = req.params;
    const orgId = req.user.org_id;
    const { enabled, slug, title, intro, require_otp } = req.body || {};

    const template = await db('templates').where({ id: templateId }).first();
    if (!template) {
      return next(new ApiError(404, 'Template not found'));
    }
    if (template.org_id !== orgId) {
      return next(new ApiError(403, 'You do not have permission to edit this template'));
    }

    const nextEnabled = enabled !== undefined ? Boolean(enabled) : Boolean(template.public_form_enabled);
    const nextTitle = title !== undefined ? (String(title).trim().slice(0, 200) || null) : template.public_form_title;
    const nextIntro = intro !== undefined ? (String(intro).trim() || null) : template.public_form_intro;
    const nextRequireOtp = require_otp !== undefined ? Boolean(require_otp) : Boolean(template.require_otp);

    let nextSlug = template.public_slug || null;
    const explicitSlugProvided = slug !== undefined && String(slug).trim() !== '';

    if (explicitSlugProvided) {
      const candidate = slugifyPublicForm(slug);
      const conflict = await db('templates')
        .where({ public_slug: candidate })
        .whereNot({ id: templateId })
        .first();
      if (conflict) {
        return next(new ApiError(409, 'That form link slug is already in use. Please choose another.'));
      }
      nextSlug = candidate;
    } else if (nextEnabled && !nextSlug) {
      let candidate = slugifyPublicForm(nextTitle || template.name);
      const conflict = await db('templates')
        .where({ public_slug: candidate })
        .whereNot({ id: templateId })
        .first();
      if (conflict) {
        candidate = `${candidate.slice(0, 72)}-${crypto.randomBytes(3).toString('hex')}`;
      }
      nextSlug = candidate;
    }

    const [updated] = await db('templates')
      .where({ id: templateId })
      .update({
        public_form_enabled: nextEnabled,
        public_slug: nextSlug,
        public_form_title: nextTitle,
        public_form_intro: nextIntro,
        require_otp: nextRequireOtp,
        updated_at: db.fn.now(),
      })
      .returning([
        'id',
        'name',
        'description',
        'category',
        'file_name',
        'file_size',
        'file_type',
        'is_public',
        'public_form_enabled',
        'public_slug',
        'public_form_title',
        'public_form_intro',
        'require_otp',
        'submission_count',
        'created_at',
        'org_id',
      ]);

    return res.status(200).json({
      success: true,
      message: nextEnabled ? 'Public signable form updated' : 'Public signable form disabled',
      data: {
        ...updated,
        is_owner: true,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Fetch public metadata for a published signable form
 * @route   GET /api/v1/forms/public/:slug
 * @access  Public
 */
const getPublicFormBySlug = async (req, res, next) => {
  try {
    const slug = String(req.params.slug || '').trim().toLowerCase();
    if (!slug) {
      return next(new ApiError(404, 'Form not found'));
    }

    const template = await db('templates')
      .where({ public_slug: slug, public_form_enabled: true })
      .first();

    if (!template) {
      return next(new ApiError(404, 'This form is not available or has been disabled.'));
    }

    const org = await db('organizations')
      .where({ id: template.org_id })
      .select('name')
      .first();

    const fieldCountRow = await db('template_fields')
      .where({ template_id: template.id })
      .count('id as count')
      .first()
      .catch(() => ({ count: 0 }));

    return res.status(200).json({
      success: true,
      data: {
        id: template.id,
        slug: template.public_slug,
        title: template.public_form_title || template.name,
        intro: template.public_form_intro || null,
        description: template.description || null,
        org_name: org?.name || 'Sayina User',
        require_otp: Boolean(template.require_otp),
        field_count: parseInt(fieldCountRow?.count, 10) || 0,
        file_name: template.file_name,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Start a self-service signing session from a published public form
 * @route   POST /api/v1/forms/public/:slug/start
 * @access  Public
 */
const startPublicFormSubmission = async (req, res, next) => {
  try {
    const slug = String(req.params.slug || '').trim().toLowerCase();
    const { name, email, phone } = req.body || {};

    const fullName = String(name || '').trim();
    const normalizedEmail = String(email || '').trim().toLowerCase();
    const rawPhone = String(phone || '').trim();

    if (fullName.length < 2) {
      return next(new ApiError(400, 'Please enter your full name (at least 2 characters).'));
    }
    if (!EMAIL_RE.test(normalizedEmail)) {
      return next(new ApiError(400, 'Please enter a valid email address.'));
    }

    const template = await db('templates')
      .where({ public_slug: slug, public_form_enabled: true })
      .first();

    if (!template) {
      return next(new ApiError(404, 'This form is not available or has been disabled.'));
    }

    if (template.require_otp && !rawPhone) {
      return next(new ApiError(400, 'A mobile number is required to verify your identity via OTP.'));
    }

    const normalizedPhone = rawPhone ? formatPhoneNumber(rawPhone) : null;

    // ── Check owner organization monthly envelope quota safely ───────────────
    const subscription = await db('subscriptions')
      .leftJoin('plans', 'subscriptions.plan_id', 'plans.id')
      .where('subscriptions.org_id', template.org_id)
      .where('subscriptions.status', 'active')
      .orderBy('subscriptions.created_at', 'desc')
      .select('plans.envelope_limit', 'plans.is_custom')
      .first();

    const isUnlimited =
      Boolean(subscription?.is_custom) ||
      Number(subscription?.envelope_limit) >= 999999;

    if (!isUnlimited) {
      const limit = Number(subscription?.envelope_limit) || 5;
      const now = new Date();
      const firstDayOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
      const countRow = await db('envelopes')
        .where({ org_id: template.org_id })
        .where('created_at', '>=', firstDayOfMonth)
        .count('id as count')
        .first();
      const used = parseInt(countRow?.count, 10) || 0;
      if (used >= limit) {
        return next(new ApiError(403, 'This form is currently unavailable. Please contact the sender.'));
      }
    }

    // ── Load template PDF bytes, hash, and page count ────────────────────────
    const pdfBuffer = await getFileBuffer(template.file_path);
    const sha256Hash = crypto.createHash('sha256').update(pdfBuffer).digest('hex');

    let pageCount = 1;
    try {
      const pdfDoc = await PDFDocument.load(pdfBuffer, { ignoreEncryption: true });
      pageCount = Math.max(1, pdfDoc.getPageCount());
    } catch (_) {
      pageCount = 1;
    }

    // Determine fallback created_by
    let createdBy = template.created_by;
    if (!createdBy) {
      const orgUser = await db('users')
        .where({ org_id: template.org_id })
        .select('id')
        .first();
      createdBy = orgUser?.id || null;
    }
    if (!createdBy) {
      return next(new ApiError(500, 'Form owner account could not be resolved.'));
    }

    // Split respondent name cleanly (signers.last_name is NOT NULL)
    const parts = fullName.split(/\s+/);
    const firstName = parts[0].slice(0, 100);
    const lastName = parts.slice(1).join(' ').slice(0, 100) || '';

    const envelopeId = uuidv4();
    const documentId = uuidv4();
    const signerId = uuidv4();
    const signingToken = crypto.randomBytes(32).toString('hex');
    const now = new Date();

    const templateFields = await db('template_fields')
      .where({ template_id: template.id })
      .orderBy('page', 'asc')
      .orderBy('y', 'asc');

    await db.transaction(async (trx) => {
      await trx('envelopes').insert({
        id: envelopeId,
        org_id: template.org_id,
        created_by: createdBy,
        name: `${template.public_form_title || template.name} - ${fullName}`.slice(0, 250),
        message: template.public_form_intro || null,
        expiry_days: 30,
        status: 'sent',
        sent_at: now,
        source_template_id: template.id,
      });

      await trx('documents').insert({
        id: documentId,
        envelope_id: envelopeId,
        name: template.file_name || `${template.name}.pdf`,
        file_path: template.file_path,
        file_type: template.file_type || 'application/pdf',
        file_size: Number(template.file_size) || pdfBuffer.length,
        sha256_hash: sha256Hash,
        page_count: pageCount,
      });

      await trx('signers').insert({
        id: signerId,
        envelope_id: envelopeId,
        email: normalizedEmail,
        first_name: firstName,
        last_name: lastName,
        phone: normalizedPhone,
        order: 1,
        status: 'current',
        signing_token: signingToken,
      });

      if (templateFields.length > 0) {
        const fieldRows = templateFields.map((f) => ({
          id: uuidv4(),
          document_id: documentId,
          signer_id: signerId,
          type: normalizeFieldTypeForEnvelope(f.type),
          page: Math.min(Math.max(1, parseInt(f.page, 10) || 1), pageCount),
          x: Number(f.x) || 0,
          y: Number(f.y) || 0,
          width: Math.max(16, Number(f.width) || 140),
          height: Math.max(16, Number(f.height) || 26),
          required: f.required !== false,
          label: f.label ? String(f.label).slice(0, 64) : null,
        }));
        await trx('fields').insert(fieldRows);
      } else {
        // Default signature + date fields on the last page when raw PDF template has no placed fields
        await trx('fields').insert([
          {
            id: uuidv4(),
            document_id: documentId,
            signer_id: signerId,
            type: 'signature',
            page: pageCount,
            x: 60,
            y: 680,
            width: 200,
            height: 55,
            required: true,
            label: 'Signature',
          },
          {
            id: uuidv4(),
            document_id: documentId,
            signer_id: signerId,
            type: 'date',
            page: pageCount,
            x: 300,
            y: 695,
            width: 130,
            height: 30,
            required: true,
            label: 'Date Signed',
          },
        ]);
      }

      await trx('templates')
        .where({ id: template.id })
        .increment('submission_count', 1);

      await trx('events').insert({
        id: uuidv4(),
        envelope_id: envelopeId,
        action: 'public_form_started',
        metadata: JSON.stringify({
          template_id: template.id,
          slug: template.public_slug,
          signer_email: normalizedEmail,
        }),
        ip_address: req.ip || null,
        user_agent: req.headers['user-agent'] || null,
      });
    });

    return res.status(201).json({
      success: true,
      data: {
        envelope_id: envelopeId,
        signing_token: signingToken,
        signing_url: `/sign/${signingToken}`,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Shared helper to fetch & format submissions for a template owned by orgId.
 */
async function loadSubmissionsForTemplate(templateId, orgId) {
  const template = await db('templates').where({ id: templateId }).first();
  if (!template) {
    throw new ApiError(404, 'Template not found');
  }
  if (template.org_id !== orgId) {
    throw new ApiError(403, 'You do not have access to this template');
  }

  const envelopes = await db('envelopes')
    .where({ source_template_id: templateId, org_id: orgId })
    .orderBy('created_at', 'desc')
    .select('id', 'status', 'created_at', 'completed_at', 'completed_sha256_hash');

  if (envelopes.length === 0) {
    return { template, submissions: [] };
  }

  const envelopeIds = envelopes.map((e) => e.id);

  const signers = await db('signers')
    .whereIn('envelope_id', envelopeIds)
    .orderBy('order', 'asc')
    .select('envelope_id', 'first_name', 'last_name', 'email', 'phone', 'status');

  const signerByEnvelope = new Map();
  for (const s of signers) {
    if (!signerByEnvelope.has(s.envelope_id)) {
      signerByEnvelope.set(s.envelope_id, s);
    }
  }

  const documents = await db('documents')
    .whereIn('envelope_id', envelopeIds)
    .select('id', 'envelope_id');

  const envelopeByDoc = new Map(documents.map((d) => [d.id, d.envelope_id]));
  const docIds = documents.map((d) => d.id);

  const fields = docIds.length > 0
    ? await db('fields')
        .whereIn('document_id', docIds)
        .orderBy('page', 'asc')
        .orderBy('y', 'asc')
        .orderBy('x', 'asc')
        .select('document_id', 'label', 'type', 'page', 'value')
    : [];

  const fieldsByEnvelope = new Map();
  for (const f of fields) {
    const envId = envelopeByDoc.get(f.document_id);
    if (!envId) continue;
    if (!fieldsByEnvelope.has(envId)) {
      fieldsByEnvelope.set(envId, []);
    }
    const colLabel = (f.label && String(f.label).trim()) || `${f.type} (p${f.page})`;
    fieldsByEnvelope.get(envId).push({
      label: colLabel,
      type: f.type,
      page: f.page,
      value: normalizeFieldValueForExport(f),
    });
  }

  const submissions = envelopes.map((env) => {
    const signer = signerByEnvelope.get(env.id);
    const signerName = signer
      ? `${signer.first_name || ''} ${signer.last_name || ''}`.trim() || signer.email
      : 'Unknown';

    return {
      envelope_id: env.id,
      status: env.status,
      created_at: env.created_at,
      completed_at: env.completed_at,
      completed_sha256_hash: env.completed_sha256_hash || null,
      signer_name: signerName,
      signer_email: signer?.email || '',
      signer_phone: signer?.phone || '',
      signer_status: signer?.status || '',
      fields: fieldsByEnvelope.get(env.id) || [],
    };
  });

  return { template, submissions };
}

/**
 * @desc    List submissions for a template's public form
 * @route   GET /api/v1/forms/:templateId/submissions
 * @access  Private (owner org)
 */
const getFormSubmissions = async (req, res, next) => {
  try {
    const { templateId } = req.params;
    const { template, submissions } = await loadSubmissionsForTemplate(templateId, req.user.org_id);

    return res.status(200).json({
      success: true,
      template: {
        id: template.id,
        name: template.name,
        public_slug: template.public_slug,
        submission_count: template.submission_count || submissions.length,
      },
      count: submissions.length,
      data: submissions,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Export all submissions for a template's public form as Excel-safe UTF-8 CSV
 * @route   GET /api/v1/forms/:templateId/submissions/export
 * @access  Private (owner org)
 */
const exportFormSubmissionsCsv = async (req, res, next) => {
  try {
    const { templateId } = req.params;
    const { template, submissions } = await loadSubmissionsForTemplate(templateId, req.user.org_id);

    // Collect ordered unique dynamic field labels across all submissions
    const fieldColumns = [];
    const seenCols = new Set();
    for (const sub of submissions) {
      for (const f of sub.fields) {
        if (!seenCols.has(f.label)) {
          seenCols.add(f.label);
          fieldColumns.push(f.label);
        }
      }
    }

    const headers = [
      'Submission ID',
      'Status',
      'Submitted At',
      'Completed At',
      'Signer Name',
      'Signer Email',
      'Signer Phone',
      'SHA-256 Hash',
      ...fieldColumns,
    ];

    const lines = [headers.map(escapeCsvCell).join(',')];

    for (const sub of submissions) {
      const valueMap = new Map();
      for (const f of sub.fields) {
        if (!valueMap.has(f.label)) {
          valueMap.set(f.label, f.value);
        } else if (f.value) {
          const prev = valueMap.get(f.label);
          valueMap.set(f.label, prev ? `${prev}; ${f.value}` : f.value);
        }
      }

      const row = [
        sub.envelope_id,
        sub.status,
        sub.created_at ? new Date(sub.created_at).toISOString() : '',
        sub.completed_at ? new Date(sub.completed_at).toISOString() : '',
        sub.signer_name,
        sub.signer_email,
        sub.signer_phone,
        sub.completed_sha256_hash || '',
        ...fieldColumns.map((col) => valueMap.get(col) || ''),
      ];
      lines.push(row.map(escapeCsvCell).join(','));
    }

    const csv = `\uFEFF${lines.join('\r\n')}\r\n`;
    const safeSlug = slugifyPublicForm(template.public_slug || template.name, 'form');

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeSlug}-submissions.csv"`);
    return res.status(200).send(csv);
  } catch (error) {
    next(error);
  }
};

module.exports = {
  slugifyPublicForm,
  escapeCsvCell,
  updatePublicFormSettings,
  getPublicFormBySlug,
  startPublicFormSubmission,
  getFormSubmissions,
  exportFormSubmissionsCsv,
};
