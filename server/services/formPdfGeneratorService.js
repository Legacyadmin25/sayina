/**
 * Form Builder Schema, Conditional Logic & Auto-Generated Branded PDF Service (Phase 2)
 *
 * Converts custom web-form submissions (no pre-uploaded PDF needed) into clean,
 * executive A4 PDFs with pixel-aligned Signature & Date fields matching Sayina's
 * top-left PDF coordinate convention used by pdfSigningService.js.
 */

const crypto = require('crypto');
const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');

const ALLOWED_BUILDER_FIELD_TYPES = [
  'section',
  'text',
  'textarea',
  'email',
  'phone',
  'number',
  'date',
  'dropdown',
  'radio',
  'checkbox',
  'file',
];

const ALLOWED_OPERATORS = ['equals', 'not_equals', 'contains'];

/**
 * Strip non-WinAnsi characters so pdf-lib StandardFonts never throw.
 */
function safePdfText(value, maxLen = 2000) {
  if (value === null || value === undefined) return '';
  const cleaned = String(value)
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen - 3)}...` : cleaned;
}

/**
 * Wrap text into multiple lines fitting roughly within maxChars per line.
 * Preserves explicit paragraph breaks.
 */
function wrapParagraphs(rawText, maxChars = 84) {
  if (rawText === null || rawText === undefined) return [''];
  const paragraphs = String(rawText).replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const out = [];

  for (const para of paragraphs) {
    const clean = safePdfText(para, 4000);
    if (!clean) {
      out.push('');
      continue;
    }
    const words = clean.split(' ');
    let current = '';
    for (const word of words) {
      if (!current) {
        current = word;
      } else if (current.length + 1 + word.length <= maxChars) {
        current += ' ' + word;
      } else {
        out.push(current);
        current = word;
      }
    }
    if (current) out.push(current);
  }

  return out.length > 0 ? out : [''];
}

/**
 * Format a timestamp nicely as SAST & UTC.
 */
function formatPdfTimestamp(dateInput) {
  const d = dateInput ? new Date(dateInput) : new Date();
  if (Number.isNaN(d.getTime())) return new Date().toISOString().slice(0, 19).replace('T', ' ') + ' UTC';
  const sast = new Date(d.getTime() + 2 * 60 * 60 * 1000).toISOString().replace('T', ' ').slice(0, 19) + ' SAST';
  const utc = d.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
  return `${sast} (${utc})`;
}

/**
 * Validate and normalize a builder form schema array (max 60 fields).
 */
function sanitizeFormSchema(rawSchema) {
  if (!Array.isArray(rawSchema)) return [];

  const result = [];
  const usedIds = new Set();

  for (let i = 0; i < Math.min(rawSchema.length, 60); i++) {
    const item = rawSchema[i];
    if (!item || typeof item !== 'object') continue;

    const rawType = String(item.type || 'text').toLowerCase().trim();
    const type = ALLOWED_BUILDER_FIELD_TYPES.includes(rawType) ? rawType : 'text';

    let id = String(item.id || `fld_${i + 1}`)
      .trim()
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 48);
    if (!id || usedIds.has(id)) {
      id = `fld_${i + 1}`;
      let suffix = 1;
      while (usedIds.has(id)) {
        id = `fld_${i + 1}_${suffix++}`;
      }
    }
    usedIds.add(id);

    const label = String(item.label || (type === 'section' ? 'Section' : `Field ${i + 1}`))
      .trim()
      .slice(0, 140);
    const placeholder = String(item.placeholder || '').trim().slice(0, 140);
    const required = type === 'section' ? false : Boolean(item.required);

    let options = [];
    if (type === 'dropdown' || type === 'radio') {
      const rawOpts = Array.isArray(item.options) ? item.options : [];
      options = rawOpts
        .map((o) => String(o || '').trim().slice(0, 100))
        .filter(Boolean)
        .slice(0, 30);
    }

    let condition = null;
    if (item.condition && typeof item.condition === 'object') {
      const refId = String(item.condition.field_id || '').trim();
      const rawOp = String(item.condition.operator || 'equals').trim().toLowerCase();
      const operator = ALLOWED_OPERATORS.includes(rawOp) ? rawOp : 'equals';
      const value = String(item.condition.value ?? '').trim().slice(0, 140);
      if (refId && refId !== id) {
        condition = { field_id: refId, operator, value };
      }
    }

    result.push({
      id,
      type,
      label,
      placeholder,
      required,
      options,
      condition,
    });
  }

  return result;
}

/**
 * Evaluate whether a builder field should be displayed given current answers.
 */
function evaluateFieldCondition(field, answersMap = {}) {
  const cond = field?.condition;
  if (!cond || !cond.field_id) return true;

  const actual = String(answersMap?.[cond.field_id] ?? '').trim().toLowerCase();
  const expected = String(cond.value ?? '').trim().toLowerCase();
  const op = cond.operator || 'equals';

  if (op === 'equals') return actual === expected;
  if (op === 'not_equals') return actual !== expected;
  if (op === 'contains') return expected !== '' && actual.includes(expected);
  return true;
}

/**
 * Generate a branded A4 PDF from a submitted builder form with reserved,
 * pixel-aligned Signature and Date boxes on the final page.
 */
async function generateFormSubmissionPdf({
  formTitle,
  orgName,
  intro,
  termsText,
  respondent = {},
  answers = [],
  submittedAt = new Date(),
}) {
  const pdfDoc = await PDFDocument.create();
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const pageWidth = 595.28; // A4 width (pt)
  const pageHeight = 841.89; // A4 height (pt)
  const marginX = 44;
  const contentWidth = pageWidth - marginX * 2;
  const bottomLimit = 62;

  const colorCharcoal = rgb(0.078, 0.078, 0.078); // #141414
  const colorGold = rgb(0.831, 0.659, 0.196); // #D4A832
  const colorDarkText = rgb(0.12, 0.12, 0.12);
  const colorMuted = rgb(0.42, 0.42, 0.42);
  const colorBorder = rgb(0.86, 0.85, 0.82);
  const colorSurface = rgb(0.975, 0.97, 0.955);

  const pages = [];
  let page = null;
  let cursorY = pageHeight;

  const addPage = (isFirst = false) => {
    const p = pdfDoc.addPage([pageWidth, pageHeight]);
    pages.push(p);
    page = p;

    if (isFirst) {
      // Executive Charcoal Header Banner
      p.drawRectangle({ x: 0, y: pageHeight - 92, width: pageWidth, height: 92, color: colorCharcoal });
      p.drawRectangle({ x: 0, y: pageHeight - 96, width: pageWidth, height: 4, color: colorGold });

      p.drawText(safePdfText(orgName || 'Sayina Signable Form', 70).toUpperCase(), {
        x: marginX,
        y: pageHeight - 30,
        size: 9,
        font: fontBold,
        color: colorGold,
      });

      p.drawText(safePdfText(formTitle || 'Electronic Form Submission', 62), {
        x: marginX,
        y: pageHeight - 56,
        size: 18,
        font: fontBold,
        color: rgb(1, 1, 1),
      });

      p.drawText(`Submitted: ${formatPdfTimestamp(submittedAt)}`, {
        x: marginX,
        y: pageHeight - 76,
        size: 8.5,
        font: fontRegular,
        color: rgb(0.78, 0.78, 0.78),
      });

      cursorY = pageHeight - 118;
    } else {
      // Subtle continuation header bar
      p.drawRectangle({ x: 0, y: pageHeight - 32, width: pageWidth, height: 32, color: colorCharcoal });
      p.drawRectangle({ x: 0, y: pageHeight - 34, width: pageWidth, height: 2, color: colorGold });
      p.drawText(safePdfText(formTitle || 'Electronic Form Submission', 75), {
        x: marginX,
        y: pageHeight - 21,
        size: 9,
        font: fontBold,
        color: rgb(1, 1, 1),
      });
      cursorY = pageHeight - 58;
    }
  };

  const ensureSpace = (neededHeight) => {
    if (!page || cursorY - neededHeight < bottomLimit) {
      addPage(false);
    }
  };

  addPage(true);

  // Optional short intro
  if (intro && safePdfText(intro, 600)) {
    const introLines = wrapParagraphs(intro, 92).slice(0, 6);
    ensureSpace(introLines.length * 13 + 12);
    for (const line of introLines) {
      page.drawText(line, { x: marginX, y: cursorY, size: 9.5, font: fontRegular, color: colorMuted });
      cursorY -= 13;
    }
    cursorY -= 8;
  }

  // Respondent summary box
  const respBoxH = 58;
  ensureSpace(respBoxH + 16);
  page.drawRectangle({
    x: marginX,
    y: cursorY - respBoxH,
    width: contentWidth,
    height: respBoxH,
    color: colorSurface,
    borderColor: colorBorder,
    borderWidth: 1,
  });
  page.drawText('SIGNER DETAILS', {
    x: marginX + 12,
    y: cursorY - 16,
    size: 8,
    font: fontBold,
    color: colorGold,
  });

  const col1X = marginX + 12;
  const col2X = marginX + contentWidth / 2;

  page.drawText('Full Name:', { x: col1X, y: cursorY - 32, size: 8, font: fontBold, color: colorMuted });
  page.drawText(safePdfText(respondent.name || '-', 45), { x: col1X + 54, y: cursorY - 32, size: 9, font: fontRegular, color: colorDarkText });

  page.drawText('Email:', { x: col2X, y: cursorY - 32, size: 8, font: fontBold, color: colorMuted });
  page.drawText(safePdfText(respondent.email || '-', 45), { x: col2X + 36, y: cursorY - 32, size: 9, font: fontRegular, color: colorDarkText });

  page.drawText('Mobile:', { x: col1X, y: cursorY - 47, size: 8, font: fontBold, color: colorMuted });
  page.drawText(safePdfText(respondent.phone || 'Not provided', 35), { x: col1X + 54, y: cursorY - 47, size: 9, font: fontRegular, color: colorDarkText });

  cursorY -= respBoxH + 20;

  // Render submitted answers
  for (const ans of answers || []) {
    if (!ans) continue;
    const type = String(ans.type || 'text').toLowerCase();

    if (type === 'section') {
      ensureSpace(34);
      cursorY -= 6;
      page.drawText(safePdfText(ans.label, 80).toUpperCase(), {
        x: marginX,
        y: cursorY,
        size: 10,
        font: fontBold,
        color: colorCharcoal,
      });
      cursorY -= 5;
      page.drawLine({
        start: { x: marginX, y: cursorY },
        end: { x: marginX + contentWidth, y: cursorY },
        thickness: 1,
        color: colorGold,
      });
      cursorY -= 14;
      continue;
    }

    let displayValue = '';
    if (type === 'file') {
      displayValue = ans.file_name ? `Attached file: ${ans.file_name}` : 'No file attached';
    } else if (type === 'checkbox') {
      const v = String(ans.value || '').toLowerCase();
      displayValue = v === 'true' || v === 'yes' || v === '1' ? 'Yes' : 'No';
    } else {
      displayValue = ans.value !== undefined && ans.value !== null && String(ans.value).trim() !== ''
        ? String(ans.value)
        : '-';
    }

    const valueLines = wrapParagraphs(displayValue, 86);
    const blockHeight = 14 + valueLines.length * 13 + 10;
    ensureSpace(blockHeight);

    page.drawText(safePdfText(ans.label || 'Field', 90), {
      x: marginX,
      y: cursorY,
      size: 8.5,
      font: fontBold,
      color: colorMuted,
    });
    cursorY -= 13;

    for (const line of valueLines) {
      page.drawText(line, {
        x: marginX,
        y: cursorY,
        size: 10,
        font: fontRegular,
        color: colorDarkText,
      });
      cursorY -= 13;
    }

    cursorY -= 2;
    page.drawLine({
      start: { x: marginX, y: cursorY },
      end: { x: marginX + contentWidth, y: cursorY },
      thickness: 0.4,
      color: colorBorder,
    });
    cursorY -= 12;
  }

  // Optional agreement / indemnity / POPIA clause
  if (termsText && safePdfText(termsText, 4000)) {
    const termsLines = wrapParagraphs(termsText, 88);
    const lineH = 12;
    const chunkSize = 24;
    for (let i = 0; i < termsLines.length; i += chunkSize) {
      const chunk = termsLines.slice(i, i + chunkSize);
      const boxH = 22 + chunk.length * lineH + 10;
      ensureSpace(boxH + 10);

      page.drawRectangle({
        x: marginX,
        y: cursorY - boxH,
        width: contentWidth,
        height: boxH,
        color: colorSurface,
        borderColor: colorBorder,
        borderWidth: 1,
      });

      if (i === 0) {
        page.drawText('TERMS, DECLARATION & CONSENT', {
          x: marginX + 12,
          y: cursorY - 15,
          size: 8,
          font: fontBold,
          color: colorCharcoal,
        });
      }

      let ty = cursorY - 29;
      for (const line of chunk) {
        page.drawText(line, {
          x: marginX + 12,
          y: ty,
          size: 8.5,
          font: fontRegular,
          color: colorDarkText,
        });
        ty -= lineH;
      }

      cursorY -= boxH + 14;
    }
  }

  // Electronic Signature Block (always reserved cleanly together)
  const sigBlockHeight = 128;
  ensureSpace(sigBlockHeight + 10);

  page.drawRectangle({
    x: marginX,
    y: cursorY - sigBlockHeight,
    width: contentWidth,
    height: sigBlockHeight,
    color: rgb(1, 1, 1),
    borderColor: colorGold,
    borderWidth: 1.5,
  });

  page.drawText('ELECTRONIC SIGNATURE & EXECUTION', {
    x: marginX + 14,
    y: cursorY - 20,
    size: 9,
    font: fontBold,
    color: colorCharcoal,
  });

  page.drawText('Signed electronically in accordance with South Africa\'s ECT Act 25 of 2002.', {
    x: marginX + 14,
    y: cursorY - 33,
    size: 8,
    font: fontRegular,
    color: colorMuted,
  });

  // Signature box (bottom-left coordinates in pdf-lib)
  const sigX = marginX + 14;
  const sigW = 260;
  const sigH = 56;
  const sigPdfY = cursorY - 106;

  page.drawText('SIGNATURE', {
    x: sigX,
    y: sigPdfY + sigH + 4,
    size: 7.5,
    font: fontBold,
    color: colorMuted,
  });
  page.drawRectangle({
    x: sigX,
    y: sigPdfY,
    width: sigW,
    height: sigH,
    color: colorSurface,
    borderColor: colorBorder,
    borderWidth: 1,
  });

  // Date box
  const dateX = sigX + sigW + 24;
  const dateW = contentWidth - 28 - sigW - 24;
  const dateH = 34;
  const datePdfY = sigPdfY + (sigH - dateH) / 2;

  page.drawText('DATE SIGNED', {
    x: dateX,
    y: datePdfY + dateH + 4,
    size: 7.5,
    font: fontBold,
    color: colorMuted,
  });
  page.drawRectangle({
    x: dateX,
    y: datePdfY,
    width: dateW,
    height: dateH,
    color: colorSurface,
    borderColor: colorBorder,
    borderWidth: 1,
  });

  page.drawText(`Signer: ${safePdfText(respondent.name || respondent.email || '', 55)}`, {
    x: sigX,
    y: cursorY - sigBlockHeight + 8,
    size: 7.5,
    font: fontRegular,
    color: colorMuted,
  });

  // Subtle footer on every page
  const totalPages = pages.length;
  for (let i = 0; i < totalPages; i++) {
    const p = pages[i];
    p.drawLine({
      start: { x: marginX, y: 40 },
      end: { x: pageWidth - marginX, y: 40 },
      thickness: 0.5,
      color: colorBorder,
    });
    p.drawText('Generated by Sayina (sayina.co.za) - ECT Act 25 of 2002 & POPIA Compliant', {
      x: marginX,
      y: 26,
      size: 7.5,
      font: fontRegular,
      color: colorMuted,
    });
    const pageLabel = `Page ${i + 1} of ${totalPages}`;
    p.drawText(pageLabel, {
      x: pageWidth - marginX - fontRegular.widthOfTextAtSize(pageLabel, 7.5),
      y: 26,
      size: 7.5,
      font: fontRegular,
      color: colorMuted,
    });
  }

  const pdfBytes = await pdfDoc.save();
  const pdfBuffer = Buffer.from(pdfBytes);
  const sha256Hash = crypto.createHash('sha256').update(pdfBuffer).digest('hex');

  // Convert bottom-left pdf-lib coords to Sayina's top-left signing coords
  return {
    pdfBuffer,
    sha256Hash,
    pageCount: totalPages,
    signatureField: {
      page: totalPages,
      x: Math.round(sigX),
      y: Math.round(pageHeight - sigPdfY - sigH),
      width: Math.round(sigW),
      height: Math.round(sigH),
    },
    dateField: {
      page: totalPages,
      x: Math.round(dateX),
      y: Math.round(pageHeight - datePdfY - dateH),
      width: Math.round(dateW),
      height: Math.round(dateH),
    },
  };
}

module.exports = {
  ALLOWED_BUILDER_FIELD_TYPES,
  sanitizeFormSchema,
  evaluateFieldCondition,
  generateFormSubmissionPdf,
};
