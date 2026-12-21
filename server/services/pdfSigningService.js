/**
 * PDF Signing & Certificate of Completion Service
 *
 * Uses pdf-lib (valid API only — never calls non-existent setCustomMetadata)
 * to burn completed signature images, initials, text, dates, and checkboxes
 * into PDFs and to generate a tamper-evident ECT Act / POPIA Certificate of
 * Completion with pre- and post-signing SHA-256 fingerprints.
 */

const crypto = require('crypto');
const { PDFDocument, StandardFonts, rgb, degrees } = require('pdf-lib');

/**
 * Strip non-WinAnsi characters so pdf-lib StandardFonts never throw.
 */
const safeText = (value, maxLen = 500) => {
  if (value === null || value === undefined) return '';
  const cleaned = String(value)
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[^\x20-\x7E]/g, ' ')
    .trim();
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen - 3)}...` : cleaned;
};

/**
 * Format a timestamp as readable UTC + SAST string.
 */
const formatTimestamp = (dateInput) => {
  if (!dateInput) return 'N/A';
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return 'N/A';
  const utc = d.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
  const sastDate = new Date(d.getTime() + 2 * 60 * 60 * 1000);
  const sast = sastDate.toISOString().replace('T', ' ').slice(0, 19) + ' SAST';
  return `${sast} (${utc})`;
};

/**
 * Short UTC timestamp for compact captions under signatures.
 */
const formatShortUtc = (dateInput) => {
  const d = dateInput ? new Date(dateInput) : new Date();
  if (Number.isNaN(d.getTime())) return new Date().toISOString().slice(0, 16) + 'Z';
  return d.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
};

/**
 * Parse a data URL image (PNG or JPEG) into { mime, buffer }.
 */
const parseImageDataUrl = (value) => {
  const str = String(value || '');
  const pngMatch = str.match(/^data:image\/png;base64,(.+)$/i);
  if (pngMatch) {
    return { mime: 'png', buffer: Buffer.from(pngMatch[1], 'base64') };
  }
  const jpgMatch = str.match(/^data:image\/jpe?g;base64,(.+)$/i);
  if (jpgMatch) {
    return { mime: 'jpg', buffer: Buffer.from(jpgMatch[1], 'base64') };
  }
  return null;
};

/**
 * Wrap long text into lines roughly fitting maxChars per line.
 */
const wrapText = (text, maxChars = 90) => {
  const str = safeText(text, 2000);
  if (!str) return [''];
  const words = str.split(' ');
  const lines = [];
  let current = '';
  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxChars) {
      current += ' ' + word;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
};

/**
 * Stamp completed field values (signatures, initials, dates, text, checkboxes)
 * onto the original PDF and return { signedPdfBuffer, sha256Hash }.
 */
const stampSignedDocument = async ({
  originalPdfBuffer,
  fields = [],
  signers = [],
  envelope = {},
  organization = {},
  includeWatermark = false
}) => {
  const pdfDoc = await PDFDocument.load(originalPdfBuffer, { ignoreEncryption: true });
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const pages = pdfDoc.getPages();

  if (pages.length === 0) {
    throw new Error('Cannot stamp PDF with zero pages');
  }

  const signerMap = new Map();
  for (const s of signers) {
    signerMap.set(s.id, s);
  }

  // Stamp each completed field onto its target page
  for (const field of fields) {
    const rawValue = field?.value;
    if (rawValue === null || rawValue === undefined || String(rawValue).trim() === '') {
      continue;
    }

    const pageIndex = Math.min(
      Math.max((parseInt(field.page, 10) || 1) - 1, 0),
      pages.length - 1
    );
    const page = pages[pageIndex];
    const { width: pageWidth, height: pageHeight } = page.getSize();

    const boxW = Math.max(20, Math.min(Number(field.width) || 150, pageWidth - 10));
    const boxH = Math.max(14, Math.min(Number(field.height) || 40, pageHeight - 10));
    const pdfX = Math.max(5, Math.min(Number(field.x) || 20, pageWidth - boxW - 5));
    const pdfY = Math.max(5, Math.min(pageHeight - (Number(field.y) || 20) - boxH, pageHeight - boxH - 5));

    const fieldType = String(field.type || 'text').toLowerCase();
    const signer = signerMap.get(field.signer_id);
    const signerName = safeText(
      signer
        ? (`${signer.first_name || ''} ${signer.last_name || ''}`.trim() || signer.email)
        : 'Authorized Signer',
      60
    );

    if (fieldType === 'signature' || fieldType === 'initial' || fieldType === 'initials') {
      const parsedImage = parseImageDataUrl(rawValue);
      const captionReserve = 8;
      const drawAreaH = Math.max(10, boxH - captionReserve);

      if (parsedImage && parsedImage.buffer.length > 0) {
        try {
          const embeddedImg = parsedImage.mime === 'png'
            ? await pdfDoc.embedPng(parsedImage.buffer)
            : await pdfDoc.embedJpg(parsedImage.buffer);

          const imgRatio = embeddedImg.width / Math.max(embeddedImg.height, 1);
          const boxRatio = boxW / Math.max(drawAreaH, 1);

          let drawW = boxW;
          let drawH = drawAreaH;
          if (imgRatio > boxRatio) {
            drawH = drawW / imgRatio;
          } else {
            drawW = drawH * imgRatio;
          }

          const offsetX = pdfX + (boxW - drawW) / 2;
          const offsetY = pdfY + captionReserve + (drawAreaH - drawH) / 2;

          page.drawImage(embeddedImg, {
            x: offsetX,
            y: offsetY,
            width: drawW,
            height: drawH
          });
        } catch (imgErr) {
          // Fallback to typed name if image decoding fails
          page.drawText(signerName, {
            x: pdfX + 2,
            y: pdfY + captionReserve + 4,
            size: Math.min(14, drawAreaH * 0.6),
            font: boldFont,
            color: rgb(0.11, 0.22, 0.37)
          });
        }
      } else {
        // Typed signature fallback
        page.drawText(safeText(rawValue, 60), {
          x: pdfX + 2,
          y: pdfY + captionReserve + Math.max(2, (drawAreaH - 12) / 2),
          size: Math.min(14, Math.max(8, drawAreaH * 0.55)),
          font: boldFont,
          color: rgb(0.11, 0.22, 0.37)
        });
      }

      // Verification caption beneath signature
      const caption = safeText(
        `Signed by ${signerName} | ${formatShortUtc(field.signed_at || signer?.signed_at)}`,
        90
      );
      page.drawText(caption, {
        x: pdfX,
        y: Math.max(2, pdfY + 1),
        size: 5.5,
        font,
        color: rgb(0.42, 0.45, 0.5)
      });
    } else if (fieldType === 'checkbox') {
      const normalized = String(rawValue).toLowerCase();
      const checked = ['true', '1', 'yes', 'checked', 'on'].includes(normalized) || rawValue === true;
      const boxSize = Math.min(14, boxW, boxH);
      const cbY = pdfY + (boxH - boxSize) / 2;

      page.drawRectangle({
        x: pdfX,
        y: cbY,
        width: boxSize,
        height: boxSize,
        borderColor: rgb(0.2, 0.2, 0.2),
        borderWidth: 1,
        color: rgb(1, 1, 1)
      });

      if (checked) {
        page.drawText('X', {
          x: pdfX + boxSize * 0.24,
          y: cbY + boxSize * 0.18,
          size: boxSize * 0.72,
          font: boldFont,
          color: rgb(0.11, 0.22, 0.37)
        });
      }
    } else {
      // text, date, dropdown, etc.
      const textValue = safeText(rawValue, 120);
      const fontSize = Math.min(10, Math.max(7, boxH * 0.55));
      page.drawText(textValue, {
        x: pdfX + 2,
        y: pdfY + Math.max(2, (boxH - fontSize) / 2),
        size: fontSize,
        font,
        color: rgb(0.1, 0.1, 0.1)
      });
    }
  }

  // Optional Free-tier watermark
  if (includeWatermark) {
    const watermarkText = 'Signed with Sayina Free';
    for (const page of pages) {
      const { width: pageWidth, height: pageHeight } = page.getSize();
      page.drawText(watermarkText, {
        x: Math.max(20, pageWidth * 0.18),
        y: Math.max(20, pageHeight * 0.35),
        size: 36,
        font: boldFont,
        color: rgb(0.55, 0.55, 0.55),
        opacity: 0.14,
        rotate: degrees(35)
      });
    }
  }

  // Valid pdf-lib metadata (setKeywords requires a string array!)
  pdfDoc.setTitle(safeText(envelope.name || 'Signed Document', 200));
  pdfDoc.setAuthor(safeText(organization?.name || 'Sayina', 120));
  pdfDoc.setSubject('Electronically Signed Document - ECT Act 25 of 2002');
  pdfDoc.setProducer('Sayina E-Signature Platform');
  pdfDoc.setCreator('Sayina (sayina.co.za)');
  pdfDoc.setKeywords([
    'Sayina',
    'ECT-Act-25-2002',
    'POPIA',
    safeText(envelope.id || 'unknown', 64)
  ]);
  pdfDoc.setModificationDate(new Date());

  const signedBytes = await pdfDoc.save();
  const signedPdfBuffer = Buffer.from(signedBytes);
  const sha256Hash = crypto.createHash('sha256').update(signedPdfBuffer).digest('hex');

  return { signedPdfBuffer, sha256Hash };
};

/**
 * Generate a branded, tamper-evident A4 Certificate of Completion PDF.
 * Returns { certificatePdfBuffer, certificateSha256Hash }.
 */
const generateCertificateOfCompletion = async ({
  envelope = {},
  organization = {},
  documents = [],
  signers = [],
  events = [],
  originalHash = '',
  signedHash = ''
}) => {
  const PAGE_W = 595.28;
  const PAGE_H = 841.89;
  const MARGIN_X = 44;
  const CONTENT_W = PAGE_W - MARGIN_X * 2;

  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const charcoal = rgb(0.10, 0.10, 0.10);
  const gold = rgb(0.83, 0.66, 0.20);
  const darkText = rgb(0.13, 0.13, 0.13);
  const mutedText = rgb(0.40, 0.42, 0.46);
  const borderGray = rgb(0.85, 0.87, 0.90);
  const lightBg = rgb(0.97, 0.97, 0.98);
  const greenText = rgb(0.08, 0.45, 0.20);

  let page = pdfDoc.addPage([PAGE_W, PAGE_H]);
  let y = PAGE_H - 44;

  const drawHeaderBanner = (targetPage) => {
    targetPage.drawRectangle({
      x: 0,
      y: PAGE_H - 84,
      width: PAGE_W,
      height: 84,
      color: charcoal
    });
    targetPage.drawRectangle({
      x: 0,
      y: PAGE_H - 88,
      width: PAGE_W,
      height: 4,
      color: gold
    });
    targetPage.drawText('SAYINA - CERTIFICATE OF COMPLETION', {
      x: MARGIN_X,
      y: PAGE_H - 42,
      size: 16,
      font: boldFont,
      color: gold
    });
    targetPage.drawText('Electronic Communications and Transactions Act 25 of 2002 (South Africa) & POPIA Audit Record', {
      x: MARGIN_X,
      y: PAGE_H - 64,
      size: 9,
      font,
      color: rgb(0.86, 0.86, 0.86)
    });
  };

  // Properly reassigns page when paginating
  const ensureSpace = (minHeight) => {
    if (y - minHeight < 64) {
      page = pdfDoc.addPage([PAGE_W, PAGE_H]);
      drawHeaderBanner(page);
      y = PAGE_H - 110;
    }
  };

  const drawSectionTitle = (title) => {
    ensureSpace(34);
    y -= 10;
    page.drawText(safeText(title, 80).toUpperCase(), {
      x: MARGIN_X,
      y,
      size: 9.5,
      font: boldFont,
      color: charcoal
    });
    y -= 5;
    page.drawLine({
      start: { x: MARGIN_X, y },
      end: { x: PAGE_W - MARGIN_X, y },
      thickness: 1,
      color: gold
    });
    y -= 14;
  };

  const drawKeyValue = (label, value, valueColor = darkText) => {
    ensureSpace(16);
    page.drawText(safeText(label, 36), {
      x: MARGIN_X,
      y,
      size: 8.5,
      font: boldFont,
      color: mutedText
    });
    const lines = wrapText(value, 74);
    lines.forEach((line, idx) => {
      if (idx > 0) ensureSpace(13);
      page.drawText(line, {
        x: MARGIN_X + 145,
        y,
        size: 8.5,
        font,
        color: valueColor
      });
      y -= 13;
    });
  };

  // Initial page header
  drawHeaderBanner(page);
  y = PAGE_H - 112;

  // 1. Envelope Summary
  drawSectionTitle('1. Envelope Summary');
  drawKeyValue('Envelope ID:', envelope.id || 'N/A');
  drawKeyValue('Document Title:', envelope.name || 'Untitled Envelope');
  drawKeyValue('Organization:', organization?.name || 'Sayina');
  drawKeyValue('Final Status:', String(envelope.status || 'completed').toUpperCase(), greenText);
  drawKeyValue('Created:', formatTimestamp(envelope.created_at));
  drawKeyValue('Sent:', formatTimestamp(envelope.sent_at));
  drawKeyValue('Completed:', formatTimestamp(envelope.completed_at || new Date()));

  // 2. Document Integrity (SHA-256 Fingerprints)
  drawSectionTitle('2. Document Integrity (SHA-256 Hashes)');
  const primaryDoc = documents[0] || {};
  drawKeyValue('Primary Document:', primaryDoc.name || envelope.name || 'document.pdf');
  drawKeyValue('Pages / Size:', `${primaryDoc.page_count || 1} page(s) | ${primaryDoc.file_size ? `${(primaryDoc.file_size / 1024).toFixed(1)} KB` : 'N/A'}`);
  drawKeyValue('Original Upload SHA-256:', originalHash || primaryDoc.sha256_hash || 'N/A');
  drawKeyValue('Signed PDF SHA-256:', signedHash || primaryDoc.signed_sha256_hash || envelope.completed_sha256_hash || 'N/A');

  // 3. Signers & Consent Verification
  drawSectionTitle(`3. Recipients & Consent Verification (${signers.length})`);
  for (const signer of signers) {
    ensureSpace(88);
    const boxTop = y + 4;
    const boxHeight = 76;
    page.drawRectangle({
      x: MARGIN_X,
      y: boxTop - boxHeight,
      width: CONTENT_W,
      height: boxHeight,
      color: lightBg,
      borderColor: borderGray,
      borderWidth: 0.75
    });

    const fullName = safeText(
      `${signer.first_name || ''} ${signer.last_name || ''}`.trim() || signer.email || 'Recipient',
      60
    );
    const roleLabel = safeText(String(signer.role || 'signer').toUpperCase(), 20);
    const statusLabel = safeText(String(signer.status || 'pending').toUpperCase(), 20);

    page.drawText(`${fullName}  [${roleLabel}]`, {
      x: MARGIN_X + 10,
      y: boxTop - 16,
      size: 9.5,
      font: boldFont,
      color: darkText
    });
    page.drawText(`Status: ${statusLabel}`, {
      x: PAGE_W - MARGIN_X - 110,
      y: boxTop - 16,
      size: 8.5,
      font: boldFont,
      color: statusLabel === 'COMPLETED' || statusLabel === 'SIGNED' ? greenText : mutedText
    });
    page.drawText(`Email: ${safeText(signer.email, 70)}`, {
      x: MARGIN_X + 10,
      y: boxTop - 31,
      size: 8,
      font,
      color: mutedText
    });
    page.drawText(`Signed At: ${safeText(formatTimestamp(signer.signed_at || signer.completed_at), 65)}`, {
      x: MARGIN_X + 10,
      y: boxTop - 44,
      size: 8,
      font,
      color: darkText
    });
    page.drawText(`IP Address: ${safeText(signer.compliance_ip || signer.ip_address || 'N/A', 45)}`, {
      x: MARGIN_X + 10,
      y: boxTop - 57,
      size: 8,
      font,
      color: mutedText
    });
    const consentText = signer.compliance_given
      ? `ECT Act / POPIA Consent: GIVEN (${formatShortUtc(signer.compliance_given_at || signer.compliance_timestamp || signer.signed_at || signer.completed_at)})`
      : 'ECT Act / POPIA Consent: Not recorded';
    page.drawText(safeText(consentText, 85), {
      x: MARGIN_X + 210,
      y: boxTop - 57,
      size: 7.5,
      font,
      color: signer.compliance_given ? greenText : mutedText
    });
    if (signer.user_agent) {
      page.drawText(`Device / UA: ${safeText(signer.user_agent, 95)}`, {
        x: MARGIN_X + 10,
        y: boxTop - 69,
        size: 7,
        font,
        color: mutedText
      });
    }

    y -= boxHeight + 10;
  }

  // 4. Chronological Audit Trail
  const sortedEvents = [...events].sort(
    (a, b) => new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime()
  );
  drawSectionTitle(`4. Chronological Audit Trail (${sortedEvents.length} events)`);
  if (sortedEvents.length === 0) {
    ensureSpace(18);
    page.drawText('No audit events recorded.', {
      x: MARGIN_X,
      y,
      size: 8.5,
      font,
      color: mutedText
    });
    y -= 16;
  } else {
    for (const ev of sortedEvents) {
      ensureSpace(16);
      const ts = safeText(formatShortUtc(ev.created_at), 26);
      const action = safeText(String(ev.action || 'event').replace(/_/g, ' ').toUpperCase(), 32);
      const ip = safeText(ev.ip_address || '-', 24);
      page.drawText(`${ts}  |  ${action}  |  IP: ${ip}`, {
        x: MARGIN_X,
        y,
        size: 7.8,
        font,
        color: darkText
      });
      y -= 13;
    }
  }

  // 5. Legal Disclaimer Footer on every page
  const allPages = pdfDoc.getPages();
  const generatedStr = formatTimestamp(new Date());
  allPages.forEach((p, idx) => {
    p.drawLine({
      start: { x: MARGIN_X, y: 48 },
      end: { x: PAGE_W - MARGIN_X, y: 48 },
      thickness: 0.5,
      color: borderGray
    });
    p.drawText(
      'This certificate records a standard electronic signature executed under s13(2)/(3) of the SA Electronic Communications and Transactions Act 25 of 2002.',
      { x: MARGIN_X, y: 36, size: 6.5, font, color: mutedText }
    );
    p.drawText(
      `Generated by Sayina (sayina.co.za) on ${safeText(generatedStr, 60)}  |  Page ${idx + 1} of ${allPages.length}`,
      { x: MARGIN_X, y: 24, size: 6.5, font, color: mutedText }
    );
  });

  pdfDoc.setTitle(`Certificate of Completion - ${safeText(envelope.name || 'Envelope', 120)}`);
  pdfDoc.setAuthor('Sayina E-Signature Platform');
  pdfDoc.setSubject('ECT Act 25 of 2002 & POPIA Certificate of Completion');
  pdfDoc.setProducer('Sayina E-Signature Platform');
  pdfDoc.setKeywords(['Sayina', 'CertificateOfCompletion', 'ECT-Act-25-2002', 'POPIA', safeText(envelope.id || '', 64)]);

  const certBytes = await pdfDoc.save();
  const certificatePdfBuffer = Buffer.from(certBytes);
  const certificateSha256Hash = crypto.createHash('sha256').update(certificatePdfBuffer).digest('hex');

  return { certificatePdfBuffer, certificateSha256Hash };
};

module.exports = {
  stampSignedDocument,
  generateCertificateOfCompletion
};
