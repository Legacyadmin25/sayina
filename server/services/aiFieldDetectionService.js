/**
 * AI Form Field Detection Service (Gemini Vision via @google/genai Interactions API)
 *
 * Scans rendered PDF page images and returns normalized top-left coordinates
 * matching Sayina's FieldPlacer coordinate system (scale = 1.0 viewport).
 *
 * POPIA Privacy: Calls Gemini with `store: false` so uploaded customer forms
 * are never retained on Google's servers after inference.
 */

const DEFAULT_MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
const FALLBACK_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.6-flash', 'gemini-3.8-flash', 'gemini-4-hydrogen'];
const MINIMAL_THINKING_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.6-flash',
  'gemini-3.1-flash-lite',
  'gemini-3-flash-preview',
  'gemini-robotics-er-2-preview',
];
const ALLOWED_TYPES = new Set(['text', 'signature', 'initials', 'date', 'checkbox']);
const MAX_FIELDS_PER_PAGE = 60;
const MODEL_TIMEOUT_MS = 18000;

const getThinkingLevelForModel = (model) => {
  const normalized = String(model || '').trim().toLowerCase();
  if (MINIMAL_THINKING_MODELS.some((m) => normalized === m || normalized.startsWith(`${m}-`))) {
    return 'minimal';
  }
  return 'low';
};

const withTimeout = (promise, ms, label) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      const err = new Error(`${label} timed out after ${Math.round(ms / 1000)}s`);
      err.isTimeout = true;
      reject(err);
    }, ms);
    Promise.resolve(promise).then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });

const isTransientGeminiError = (err) => {
  if (err?.isTimeout) return true;
  const status = Number(err?.status || err?.statusCode || err?.code || 0);
  if ([503, 429, 500, 504].includes(status)) return true;
  const msg = String(err?.message || err || '');
  return /503|429|504|UNAVAILABLE|high demand|overloaded|temporarily|rate limit|timed out/i.test(msg);
};

const shouldFallbackModel = (err) => {
  if (isTransientGeminiError(err)) return true;
  const status = Number(err?.status || err?.statusCode || err?.code || 0);
  if (status === 401 || status === 403) return false;
  const msg = String(err?.message || err || '');
  if (/api key|permission denied|unauthenticated/i.test(msg)) return false;
  if (status === 404 || /not found|does not exist/i.test(msg)) return true;
  if (status === 400 && /thinking.?level|not supported for this model|model.+not supported/i.test(msg)) {
    return true;
  }
  return false;
};

const FIELD_DETECTION_SCHEMA = {
  type: 'object',
  properties: {
    fields: {
      type: 'array',
      description: 'List of blank fillable form fields detected on this page',
      items: {
        type: 'object',
        properties: {
          type: {
            type: 'string',
            enum: ['text', 'signature', 'initials', 'date', 'checkbox'],
            description: 'Best matching e-signature field type',
          },
          label: {
            type: 'string',
            description: 'Concise 1 to 4 word label describing what belongs in this field',
          },
          box_2d: {
            type: 'array',
            description: 'Normalized bounding box [ymin, xmin, ymax, xmax] from 0 to 1000 covering ONLY the blank fillable space, NOT the printed label text',
            items: { type: 'number' },
            minItems: 4,
            maxItems: 4,
          },
          required: {
            type: 'boolean',
            description: 'Whether this field appears required to complete the form',
          },
          group_name: {
            type: 'string',
            description: 'Optional short choice group name (e.g. "Q1", "Q2") shared by mutually exclusive Yes/No or multiple-choice checkboxes belonging to the same question',
          },
        },
        required: ['type', 'label', 'box_2d', 'required'],
      },
    },
  },
  required: ['fields'],
};

const DETECTION_PROMPT = [
  'Analyze this document page carefully and locate every EMPTY fillable field that a signer or applicant needs to complete.',
  'Include:',
  '- Blank horizontal lines or empty input boxes for text (name, ID number, email, phone, address, company, bank details, reference numbers, etc.) -> type "text"',
  '- Empty signature lines or signature boxes -> type "signature"',
  '- Empty initial boxes or initials lines -> type "initials"',
  '- Empty date lines or date boxes (e.g. Date:, Signed on:, DD/MM/YYYY) -> type "date"',
  '- Empty square checkboxes (☐) -> type "checkbox"',
  '',
  'CRITICAL placement rules:',
  '1. Return `box_2d` as [ymin, xmin, ymax, xmax] normalized from 0 to 1000.',
  '2. Cover ONLY the blank fillable line/box where the user will type, check, or sign — DO NOT include the printed field label text (for example, for "Full Name: ________", box only the blank underline after the colon).',
  '3. For underlined blanks (e.g. "Name: ________" or "Signature: ________"), place ymax directly ON the horizontal underline and ymin directly ABOVE it covering the writing area — NEVER extend below the underline into the next row.',
  '4. Skip fields that already clearly contain handwritten or printed user answers — EXCEPT always include empty signature, initial, or signing-date spaces.',
  '5. Keep `label` concise (1–4 words, e.g. "Full Name", "ID Number", "Signature", "Date Signed", "Terms Checkbox").',
  '6. For mutually exclusive Yes/No or single-choice checkbox pairs belonging to the same question, assign BOTH checkboxes the exact same short `group_name` (e.g. "Q1", "Q2", "Q3") and set `required: true`. Leave standalone checkboxes (like "I agree") without `group_name`.',
  '7. If there are no empty fields on this page, return {"fields": []}.',
].join('\n');

const getApiKey = () => (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();

const isAiConfigured = () => {
  const key = getApiKey();
  return Boolean(key && !key.startsWith('your_') && key.length >= 16);
};

const clamp = (val, min, max) => Math.max(min, Math.min(max, val));

/**
 * Convert normalized [ymin, xmin, ymax, xmax] (0..1000) to top-left PDF viewport coordinates.
 */
function convertBoxToFieldCoords(box2d, pageWidth, pageHeight, type = 'text') {
  if (!Array.isArray(box2d) || box2d.length !== 4) return null;
  const pw = Number(pageWidth);
  const ph = Number(pageHeight);
  if (!Number.isFinite(pw) || !Number.isFinite(ph) || pw <= 0 || ph <= 0) return null;

  const ymin = clamp(Number(box2d[0]), 0, 1000);
  const xmin = clamp(Number(box2d[1]), 0, 1000);
  const ymax = clamp(Number(box2d[2]), 0, 1000);
  const xmax = clamp(Number(box2d[3]), 0, 1000);

  if ([ymin, xmin, ymax, xmax].some((n) => !Number.isFinite(n))) return null;

  const rawTop = Math.min(ymin, ymax);
  const rawBottom = Math.max(ymin, ymax);
  const rawLeft = Math.min(xmin, xmax);
  const rawRight = Math.max(xmin, xmax);

  const rawBottomPx = (rawBottom / 1000) * ph;
  let x = (rawLeft / 1000) * pw;
  let y = (rawTop / 1000) * ph;
  let width = ((rawRight - rawLeft) / 1000) * pw;
  const rawHeight = ((rawBottom - rawTop) / 1000) * ph;
  let height = rawHeight;

  const safeType = ALLOWED_TYPES.has(type) ? type : 'text';

  if (safeType === 'checkbox') {
    const size = clamp(Math.round(Math.max(width, height)), 18, 26);
    const cx = x + width / 2;
    const cy = y + height / 2;
    x = cx - size / 2;
    y = cy - size / 2;
    width = size;
    height = size;
  } else {
    let minH = 18;
    let maxH = 40;
    if (safeType === 'signature') {
      width = Math.max(110, width);
      minH = 30;
      maxH = 72;
    } else if (safeType === 'initials') {
      width = Math.max(48, Math.min(130, width));
      minH = 22;
      maxH = 56;
    } else {
      // text or date
      width = Math.max(50, width);
    }

    if (rawHeight < minH) {
      // Thin underline detection: anchor bottom edge ON the underline and grow upward
      height = minH;
      y = rawBottomPx - height;
    } else {
      height = Math.min(maxH, rawHeight);
    }
  }

  // Clamp inside page bounds
  width = Math.min(width, pw);
  height = Math.min(height, ph);
  x = clamp(x, 0, Math.max(0, pw - width));
  y = clamp(y, 0, Math.max(0, ph - height));

  return {
    x: Math.round(x * 10) / 10,
    y: Math.round(y * 10) / 10,
    width: Math.round(width * 10) / 10,
    height: Math.round(height * 10) / 10,
  };
}

function computeIoU(a, b) {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.width, b.x + b.width);
  const y2 = Math.min(a.y + a.height, b.y + b.height);
  const interW = Math.max(0, x2 - x1);
  const interH = Math.max(0, y2 - y1);
  const inter = interW * interH;
  if (inter <= 0) return 0;
  const union = a.width * a.height + b.width * b.height - inter;
  return union > 0 ? inter / union : 0;
}

/**
 * Remove near-duplicate overlapping boxes (IoU > 0.65) and cap to MAX_FIELDS_PER_PAGE.
 */
function deduplicateFields(fields = []) {
  const kept = [];
  for (const field of fields) {
    if (!field) continue;
    const overlaps = kept.some((existing) => computeIoU(existing, field) > 0.65);
    if (!overlaps) {
      kept.push(field);
    }
    if (kept.length >= MAX_FIELDS_PER_PAGE) break;
  }
  return kept;
}

/**
 * Trim slight vertical overlaps between stacked form rows while keeping each
 * lower field's bottom edge anchored on its underline.
 */
function resolveVerticalOverlaps(fields = []) {
  const sorted = fields
    .map((f) => ({ ...f }))
    .sort((a, b) => a.y - b.y || a.x - b.x);

  for (let i = 0; i < sorted.length; i += 1) {
    const lower = sorted[i];
    if (!lower || lower.type === 'checkbox') continue;

    for (let j = 0; j < i; j += 1) {
      const upper = sorted[j];
      if (!upper || upper.type === 'checkbox') continue;

      const horizOverlap =
        Math.min(upper.x + upper.width, lower.x + lower.width) - Math.max(upper.x, lower.x);
      if (horizOverlap <= 8) continue;

      const upperBottom = upper.y + upper.height + 2;
      if (lower.y < upperBottom) {
        const minH = lower.type === 'signature' ? 22 : lower.type === 'initials' ? 18 : 15;
        const lowerBottom = lower.y + lower.height;
        const nextY = Math.min(upperBottom, lowerBottom - minH);
        if (nextY > lower.y) {
          lower.y = Math.round(nextY * 10) / 10;
          lower.height = Math.round(Math.max(minH, lowerBottom - lower.y) * 10) / 10;
        }
      }
    }
  }

  return sorted;
}

function extractJsonText(rawText) {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('```')) {
    return trimmed
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '')
      .trim();
  }
  return trimmed;
}

/**
 * Detect blank fillable fields on a single rendered PDF page image using Gemini Vision.
 */
async function detectFormFieldsOnPage({
  imageBase64,
  mimeType = 'image/jpeg',
  pageWidth,
  pageHeight,
  pageNumber = 1,
}) {
  if (!isAiConfigured()) {
    const err = new Error('AI Auto-Detect is not configured yet. Add GEMINI_API_KEY to your server .env file.');
    err.statusCode = 503;
    throw err;
  }

  const cleanBase64 = String(imageBase64 || '').replace(/^data:image\/[a-z+]+;base64,/i, '').trim();
  if (!cleanBase64) {
    const err = new Error('Page image data is required.');
    err.statusCode = 400;
    throw err;
  }

  const { GoogleGenAI } = await import('@google/genai');
  const ai = new GoogleGenAI({ apiKey: getApiKey() });
  const preferredModel = (process.env.GEMINI_MODEL || DEFAULT_MODEL).trim() || DEFAULT_MODEL;
  const candidateModels = [preferredModel, ...FALLBACK_MODELS].filter(
    (m, idx, arr) => m && arr.indexOf(m) === idx
  );

  const startedAt = Date.now();
  let interaction = null;
  let lastError = null;
  let usedModel = preferredModel;

  for (const model of candidateModels) {
    try {
      interaction = await withTimeout(
        ai.interactions.create({
          model,
          store: false,
          generation_config: {
            thinking_level: getThinkingLevelForModel(model),
            max_output_tokens: 4096,
          },
          input: [
            {
              type: 'image',
              data: cleanBase64,
              mime_type: mimeType,
              resolution: 'medium',
            },
            {
              type: 'text',
              text: DETECTION_PROMPT,
            },
          ],
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: FIELD_DETECTION_SCHEMA,
          },
        }),
        MODEL_TIMEOUT_MS,
        `Model ${model}`
      );
      usedModel = model;
      break;
    } catch (err) {
      lastError = err;
      if (!shouldFallbackModel(err)) {
        throw err;
      }
      console.warn(`[aiFieldDetection] Model ${model} failed/timed out (${err.message}); switching to fallback...`);
    }
  }

  if (!interaction) {
    throw lastError || new Error('AI field detection is temporarily unavailable.');
  }
  console.log(`[aiFieldDetection] Page ${pageNumber} scanned with ${usedModel} in ${Date.now() - startedAt}ms`);

  const rawText = extractJsonText(interaction?.output_text);
  if (!rawText) {
    return [];
  }

  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch (parseErr) {
    console.error('[aiFieldDetection] Failed to parse Gemini JSON output:', rawText.slice(0, 300));
    throw new Error('AI returned an unexpected response format. Please retry.');
  }

  const rawFields = Array.isArray(parsed?.fields) ? parsed.fields : [];
  const normalized = [];

  for (const item of rawFields) {
    const type = ALLOWED_TYPES.has(item?.type) ? item.type : 'text';
    const coords = convertBoxToFieldCoords(item?.box_2d, pageWidth, pageHeight, type);
    if (!coords) continue;

    const label = String(item?.label || type)
      .trim()
      .slice(0, 48) || type;

    const groupName =
      type === 'checkbox' && typeof item?.group_name === 'string' && item.group_name.trim()
        ? item.group_name.trim().slice(0, 64)
        : undefined;

    normalized.push({
      type,
      label,
      page: Number(pageNumber) || 1,
      required: item?.required !== false,
      ...(groupName ? { group_name: groupName } : {}),
      ...coords,
    });
  }

  return resolveVerticalOverlaps(deduplicateFields(normalized));
}

module.exports = {
  isAiConfigured,
  isTransientGeminiError,
  shouldFallbackModel,
  getThinkingLevelForModel,
  convertBoxToFieldCoords,
  deduplicateFields,
  resolveVerticalOverlaps,
  detectFormFieldsOnPage,
};
