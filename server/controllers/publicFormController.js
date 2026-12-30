const crypto = require('crypto');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const { PDFDocument } = require('pdf-lib');
const { db } = require('../config/db');
const { ApiError } = require('../middleware/errorMiddleware');
const { buildKey, uploadBuffer, getFileBuffer } = require('../services/storageService');
const { formatPhoneNumber } = require('../services/otpService');
const {
  sanitizeFormSchema,
  evaluateFieldCondition,
  generateFormSubmissionPdf,
} = require('../services/formPdfGeneratorService');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ALLOWED_ATTACHMENT_MIMES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/jpg',
]);
const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_ATTACHMENTS_PER_SUBMISSION = 3;

/**
 * Safely parse a JSONB column that might be an array, object, or JSON string.
 */
function parseJsonArray(raw) {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }
  return [];
}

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
  if (type === 'file') {
    return field?.file_name || raw || '';
  }
  if (raw === null || raw === undefined) return '';
  return String(raw).trim();
}

/**
 * Helper to resolve a unique public slug on create/update.
 */
async function resolveUniqueSlug({ requestedSlug, fallbackName, excludeTemplateId = null }) {
  const hasExplicit = requestedSlug !== undefined && String(requestedSlug).trim() !== '';
  let candidate = slugifyPublicForm(hasExplicit ? requestedSlug : fallbackName);

  const query = db('templates').where({ public_slug: candidate });
  if (excludeTemplateId) query.whereNot({ id: excludeTemplateId });
  const conflict = await query.first();

  if (conflict) {
    if (hasExplicit) {
      throw new ApiError(409, 'That form link slug is already in use. Please choose another.');
    }
    candidate = `${candidate.slice(0, 72)}-${crypto.randomBytes(3).toString('hex')}`;
  }
  return candidate;
}

const TEMPLATE_RETURNING_COLS = [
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
  'form_mode',
  'form_schema',
  'include_terms_text',
  'created_at',
  'org_id',
];

/**
 * @desc    Create a Phase 2 no-PDF Builder Form from scratch
 * @route   POST /api/v1/forms/builder
 * @access  Private (verified email)
 */
const createBuilderForm = async (req, res, next) => {
  try {
    const orgId = req.user.org_id;
    const userId = req.user.id;
    const {
      name,
      description,
      slug,
      title,
      intro,
      include_terms_text,
      require_otp,
      enabled,
      fields,
    } = req.body || {};

    const formName = String(name || title || '').trim().slice(0, 200);
    if (formName.length < 2) {
      return next(new ApiError(400, 'Please enter a form title (at least 2 characters).'));
    }

    const sanitizedFields = sanitizeFormSchema(fields);
    const inputFieldCount = sanitizedFields.filter((f) => f.type !== 'section').length;
    if (inputFieldCount === 0) {
      return next(new ApiError(400, 'Please add at least one input question to your form.'));
    }

    const publicSlug = await resolveUniqueSlug({
      requestedSlug: slug,
      fallbackName: title || formName,
    });

    const templateId = uuidv4();
    const [created] = await db('templates')
      .insert({
        id: templateId,
        org_id: orgId,
        created_by: userId,
        name: formName,
        description: description ? String(description).trim() : null,
        category: 'form',
        file_path: 'builder://dynamic',
        file_name: `${publicSlug}.pdf`,
        file_size: 0,
        file_type: 'application/pdf',
        is_public: false,
        form_mode: 'builder',
        form_schema: JSON.stringify(sanitizedFields),
        include_terms_text: include_terms_text ? String(include_terms_text).trim() : null,
        public_form_enabled: enabled !== undefined ? Boolean(enabled) : true,
        public_slug: publicSlug,
        public_form_title: title ? String(title).trim().slice(0, 200) : formName,
        public_form_intro: intro ? String(intro).trim() : null,
        require_otp: Boolean(require_otp),
        submission_count: 0,
      })
      .returning(TEMPLATE_RETURNING_COLS);

    return res.status(201).json({
      success: true,
      message: created.public_form_enabled ? 'Form created and published live!' : 'Form saved as draft.',
      data: {
        ...created,
        form_schema: parseJsonArray(created.form_schema),
        field_count: inputFieldCount,
        is_owner: true,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Fetch a single Builder Form for editing
 * @route   GET /api/v1/forms/builder/:templateId
 * @access  Private (owner org)
 */
const getBuilderFormById = async (req, res, next) => {
  try {
    const { templateId } = req.params;
    const template = await db('templates')
      .where({ id: templateId })
      .select(TEMPLATE_RETURNING_COLS)
      .first();

    if (!template) {
      return next(new ApiError(404, 'Form not found'));
    }
    if (template.org_id !== req.user.org_id) {
      return next(new ApiError(403, 'You do not have permission to view this form'));
    }

    return res.status(200).json({
      success: true,
      data: {
        ...template,
        form_schema: parseJsonArray(template.form_schema),
        is_owner: true,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Update an existing Phase 2 Builder Form
 * @route   PUT /api/v1/forms/builder/:templateId
 * @access  Private (owner org, verified email)
 */
const updateBuilderForm = async (req, res, next) => {
  try {
    const { templateId } = req.params;
    const orgId = req.user.org_id;

    const template = await db('templates').where({ id: templateId }).first();
    if (!template) {
      return next(new ApiError(404, 'Form not found'));
    }
    if (template.org_id !== orgId) {
      return next(new ApiError(403, 'You do not have permission to edit this form'));
    }
    if (template.form_mode !== 'builder') {
      return next(new ApiError(400, 'Only Form Builder forms can be edited here.'));
    }

    const {
      name,
      description,
      slug,
      title,
      intro,
      include_terms_text,
      require_otp,
      enabled,
      fields,
    } = req.body || {};

    const nextName = name !== undefined ? String(name).trim().slice(0, 200) : template.name;
    if (nextName.length < 2) {
      return next(new ApiError(400, 'Form title must be at least 2 characters.'));
    }

    let nextSchema = parseJsonArray(template.form_schema);
    if (fields !== undefined) {
      const sanitizedFields = sanitizeFormSchema(fields);
      const inputFieldCount = sanitizedFields.filter((f) => f.type !== 'section').length;
      if (inputFieldCount === 0) {
        return next(new ApiError(400, 'Please keep at least one input question on your form.'));
      }
      nextSchema = sanitizedFields;
    }

    let nextSlug = template.public_slug;
    if (slug !== undefined && String(slug).trim() !== '' && slugifyPublicForm(slug) !== template.public_slug) {
      nextSlug = await resolveUniqueSlug({
        requestedSlug: slug,
        fallbackName: title || nextName,
        excludeTemplateId: templateId,
      });
    } else if (!nextSlug) {
      nextSlug = await resolveUniqueSlug({
        fallbackName: title || nextName,
        excludeTemplateId: templateId,
      });
    }

    const nextTitle =
      title !== undefined ? (String(title).trim().slice(0, 200) || nextName) : template.public_form_title;
    const nextIntro = intro !== undefined ? (String(intro).trim() || null) : template.public_form_intro;
    const nextTerms =
      include_terms_text !== undefined
        ? (String(include_terms_text).trim() || null)
        : template.include_terms_text;
    const nextEnabled = enabled !== undefined ? Boolean(enabled) : Boolean(template.public_form_enabled);
    const nextRequireOtp = require_otp !== undefined ? Boolean(require_otp) : Boolean(template.require_otp);

    const [updated] = await db('templates')
      .where({ id: templateId })
      .update({
        name: nextName,
        description: description !== undefined ? (String(description).trim() || null) : template.description,
        form_schema: JSON.stringify(nextSchema),
        include_terms_text: nextTerms,
        public_form_enabled: nextEnabled,
        public_slug: nextSlug,
        public_form_title: nextTitle,
        public_form_intro: nextIntro,
        require_otp: nextRequireOtp,
        file_name: `${nextSlug}.pdf`,
        updated_at: db.fn.now(),
      })
      .returning(TEMPLATE_RETURNING_COLS);

    return res.status(200).json({
      success: true,
      message: 'Form updated successfully',
      data: {
        ...updated,
        form_schema: parseJsonArray(updated.form_schema),
        field_count: nextSchema.filter((f) => f.type !== 'section').length,
        is_owner: true,
      },
    });
  } catch (error) {
    next(error);
  }
};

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
      nextSlug = await resolveUniqueSlug({
        requestedSlug: slug,
        fallbackName: nextTitle || template.name,
        excludeTemplateId: templateId,
      });
    } else if (nextEnabled && !nextSlug) {
      nextSlug = await resolveUniqueSlug({
        fallbackName: nextTitle || template.name,
        excludeTemplateId: templateId,
      });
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
      .returning(TEMPLATE_RETURNING_COLS);

    return res.status(200).json({
      success: true,
      message: nextEnabled ? 'Public signable form updated' : 'Public signable form disabled',
      data: {
        ...updated,
        form_schema: parseJsonArray(updated.form_schema),
        is_owner: true,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Fetch public metadata (and schema for builder forms) for a published signable form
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

    const formMode = template.form_mode === 'builder' ? 'builder' : 'pdf';
    const formSchema = formMode === 'builder' ? parseJsonArray(template.form_schema) : [];

    let fieldCount = formSchema.filter((f) => f.type !== 'section').length;
    if (formMode !== 'builder') {
      const fieldCountRow = await db('template_fields')
        .where({ template_id: template.id })
        .count('id as count')
        .first()
        .catch(() => ({ count: 0 }));
      fieldCount = parseInt(fieldCountRow?.count, 10) || 0;
    }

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
        field_count: fieldCount,
        file_name: template.file_name,
        form_mode: formMode,
        form_schema: formSchema,
        include_terms_text: template.include_terms_text || null,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Start a self-service signing session from a published PDF or Builder public form
 * @route   POST /api/v1/forms/public/:slug/start
 * @access  Public
 */
const startPublicFormSubmission = async (req, res, next) => {
  try {
    const slug = String(req.params.slug || '').trim().toLowerCase();
    const { name, email, phone, answers: rawAnswers, attachments: rawAttachments } = req.body || {};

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
      const nowQuota = new Date();
      const firstDayOfMonth = new Date(nowQuota.getFullYear(), nowQuota.getMonth(), 1);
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

    const parts = fullName.split(/\s+/);
    const firstName = parts[0].slice(0, 100);
    const lastName = parts.slice(1).join(' ').slice(0, 100) || '';

    const envelopeId = uuidv4();
    const documentId = uuidv4();
    const signerId = uuidv4();
    const signingToken = crypto.randomBytes(32).toString('hex');
    const now = new Date();
    const isBuilderMode = template.form_mode === 'builder';

    let documentFilePath = template.file_path;
    let documentFileSize = Number(template.file_size) || 0;
    let documentFileName = template.file_name || `${template.name}.pdf`;
    let sha256Hash = '';
    let pageCount = 1;
    let fieldsToInsert = [];
    let storedFormAnswers = null;

    if (isBuilderMode) {
      const schema = parseJsonArray(template.form_schema);
      const answersObj = rawAnswers && typeof rawAnswers === 'object' ? rawAnswers : {};
      const attachmentsObj = rawAttachments && typeof rawAttachments === 'object' ? rawAttachments : {};

      const answersForEval = { ...answersObj };
      let attachmentCount = 0;
      const preparedAnswers = [];

      for (const field of schema) {
        if (!evaluateFieldCondition(field, answersForEval)) {
          continue;
        }

        if (field.type === 'section') {
          preparedAnswers.push({ id: field.id, label: field.label, type: 'section', value: '' });
          continue;
        }

        if (field.type === 'file') {
          const att = attachmentsObj[field.id];
          const hasFile = att && typeof att === 'object' && att.data_base64;

          if (field.required && !hasFile) {
            return next(new ApiError(400, `Please upload a file for: ${field.label}`));
          }

          if (hasFile) {
            attachmentCount += 1;
            if (attachmentCount > MAX_ATTACHMENTS_PER_SUBMISSION) {
              return next(new ApiError(400, `You can upload at most ${MAX_ATTACHMENTS_PER_SUBMISSION} files per submission.`));
            }

            const mimeType = String(att.mime_type || '').toLowerCase().trim();
            if (!ALLOWED_ATTACHMENT_MIMES.has(mimeType)) {
              return next(new ApiError(400, `Unsupported file type for "${field.label}". Allowed: PDF, PNG, JPG.`));
            }

            const cleanBase64 = String(att.data_base64).replace(/^data:[^;]+;base64,/i, '');
            const buffer = Buffer.from(cleanBase64, 'base64');
            if (!buffer.length || buffer.length > MAX_ATTACHMENT_BYTES) {
              return next(new ApiError(400, `File for "${field.label}" must be under 5 MB.`));
            }

            const origName = path.basename(String(att.filename || `${field.id}.pdf`)).slice(0, 120);
            const storageKey = buildKey(`form-attachments/${envelopeId}`, `${field.id}-${origName}`);
            const uploaded = await uploadBuffer(storageKey, buffer, mimeType, {
              org_id: String(template.org_id),
              envelope_id: String(envelopeId),
            });

            preparedAnswers.push({
              id: field.id,
              label: field.label,
              type: 'file',
              value: origName,
              file_key: uploaded.uri || uploaded.key,
              file_name: origName,
              mime_type: mimeType,
            });
          } else {
            preparedAnswers.push({
              id: field.id,
              label: field.label,
              type: 'file',
              value: '',
            });
          }
          continue;
        }

        const rawVal = answersObj[field.id];
        const val =
          field.type === 'checkbox'
            ? (rawVal === true || String(rawVal || '').toLowerCase() === 'true' || String(rawVal || '').toLowerCase() === 'yes'
                ? 'Yes'
                : '')
            : String(rawVal ?? '').trim().slice(0, 2000);

        if (field.required && !val) {
          return next(new ApiError(400, `Please complete required field: ${field.label}`));
        }

        answersForEval[field.id] = val;
        preparedAnswers.push({
          id: field.id,
          label: field.label,
          type: field.type,
          value: val,
        });
      }

      const org = await db('organizations')
        .where({ id: template.org_id })
        .select('name')
        .first();

      const generated = await generateFormSubmissionPdf({
        formTitle: template.public_form_title || template.name,
        orgName: org?.name || 'Sayina',
        intro: template.public_form_intro,
        termsText: template.include_terms_text,
        respondent: { name: fullName, email: normalizedEmail, phone: normalizedPhone },
        answers: preparedAnswers,
        submittedAt: now,
      });

      const pdfKey = buildKey('documents', `${slug}-${envelopeId.slice(0, 8)}.pdf`);
      const storedPdf = await uploadBuffer(pdfKey, generated.pdfBuffer, 'application/pdf', {
        org_id: String(template.org_id),
        template_id: String(template.id),
      });

      documentFilePath = storedPdf.uri || storedPdf.key;
      documentFileSize = generated.pdfBuffer.length;
      documentFileName = `${slug}-${envelopeId.slice(0, 8)}.pdf`;
      sha256Hash = generated.sha256Hash;
      pageCount = generated.pageCount;
      storedFormAnswers = JSON.stringify(preparedAnswers);

      fieldsToInsert = [
        {
          id: uuidv4(),
          document_id: documentId,
          signer_id: signerId,
          type: 'signature',
          page: generated.signatureField.page,
          x: generated.signatureField.x,
          y: generated.signatureField.y,
          width: generated.signatureField.width,
          height: generated.signatureField.height,
          required: true,
          label: 'Signature',
        },
        {
          id: uuidv4(),
          document_id: documentId,
          signer_id: signerId,
          type: 'date',
          page: generated.dateField.page,
          x: generated.dateField.x,
          y: generated.dateField.y,
          width: generated.dateField.width,
          height: generated.dateField.height,
          required: true,
          label: 'Date Signed',
        },
      ];
    } else {
      // Phase 1 PDF template mode (unchanged)
      const pdfBuffer = await getFileBuffer(template.file_path);
      sha256Hash = crypto.createHash('sha256').update(pdfBuffer).digest('hex');

      try {
        const pdfDoc = await PDFDocument.load(pdfBuffer, { ignoreEncryption: true });
        pageCount = Math.max(1, pdfDoc.getPageCount());
      } catch (_) {
        pageCount = 1;
      }
      documentFileSize = Number(template.file_size) || pdfBuffer.length;

      const templateFields = await db('template_fields')
        .where({ template_id: template.id })
        .orderBy('page', 'asc')
        .orderBy('y', 'asc');

      if (templateFields.length > 0) {
        fieldsToInsert = templateFields.map((f) => ({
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
          group_name: f.group_name ? String(f.group_name).trim().slice(0, 64) : null,
        }));
      } else {
        fieldsToInsert = [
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
        ];
      }
    }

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
        form_answers: storedFormAnswers,
      });

      await trx('documents').insert({
        id: documentId,
        envelope_id: envelopeId,
        name: documentFileName,
        file_path: documentFilePath,
        file_type: 'application/pdf',
        file_size: documentFileSize,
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

      await trx('fields').insert(fieldsToInsert);

      await trx('templates')
        .where({ id: template.id })
        .increment('submission_count', 1);

      await trx('events').insert({
        id: uuidv4(),
        envelope_id: envelopeId,
        action: isBuilderMode ? 'builder_form_started' : 'public_form_started',
        metadata: JSON.stringify({
          template_id: template.id,
          slug: template.public_slug,
          form_mode: isBuilderMode ? 'builder' : 'pdf',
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
    .select('id', 'status', 'created_at', 'completed_at', 'completed_sha256_hash', 'form_answers');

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

    const builderAnswers = parseJsonArray(env.form_answers).filter((a) => a && a.type !== 'section');
    const attachments = builderAnswers
      .filter((a) => a.type === 'file' && a.file_key && a.file_name)
      .map((a) => ({ id: a.id, label: a.label, file_name: a.file_name }));

    const mergedFields = [
      ...builderAnswers.map((a) => ({
        label: a.label || a.id,
        type: a.type || 'text',
        page: 1,
        value: normalizeFieldValueForExport(a),
      })),
      ...(fieldsByEnvelope.get(env.id) || []),
    ];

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
      fields: mergedFields,
      attachments,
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
        form_mode: template.form_mode || 'pdf',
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

/**
 * @desc    Download an uploaded attachment from a builder form submission
 * @route   GET /api/v1/forms/:templateId/submissions/:envelopeId/attachments/:fieldId
 * @access  Private (owner org)
 */
const downloadSubmissionAttachment = async (req, res, next) => {
  try {
    const { templateId, envelopeId, fieldId } = req.params;
    const orgId = req.user.org_id;

    const envelope = await db('envelopes')
      .where({ id: envelopeId, source_template_id: templateId, org_id: orgId })
      .select('id', 'form_answers')
      .first();

    if (!envelope) {
      return next(new ApiError(404, 'Submission not found'));
    }

    const answers = parseJsonArray(envelope.form_answers);
    const attachment = answers.find((a) => a && a.id === fieldId && a.type === 'file' && a.file_key);
    if (!attachment) {
      return next(new ApiError(404, 'Attachment not found'));
    }

    const buffer = await getFileBuffer(attachment.file_key);
    const safeFileName = path.basename(attachment.file_name || 'attachment').replace(/[^a-zA-Z0-9._-]/g, '_');

    res.setHeader('Content-Type', attachment.mime_type || 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFileName}"`);
    res.setHeader('Content-Length', buffer.length);
    return res.status(200).send(buffer);
  } catch (error) {
    next(error);
  }
};

module.exports = {
  slugifyPublicForm,
  escapeCsvCell,
  createBuilderForm,
  getBuilderFormById,
  updateBuilderForm,
  updatePublicFormSettings,
  getPublicFormBySlug,
  startPublicFormSubmission,
  getFormSubmissions,
  exportFormSubmissionsCsv,
  downloadSubmissionAttachment,
};
