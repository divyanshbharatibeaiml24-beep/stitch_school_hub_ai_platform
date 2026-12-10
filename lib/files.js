'use strict';

/**
 * Secure upload storage for assignment attachments, student submissions and
 * study material PDFs. Files live under data/uploads (never served statically)
 * and are only reachable through authenticated, authorized endpoints.
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const multer = require('multer');

const UPLOAD_ROOT = path.join(__dirname, '..', 'data', 'uploads');
const MAX_BYTES = Math.max(1, Number(process.env.MAX_UPLOAD_MB) || 12) * 1024 * 1024;

const KINDS = {
  assignments: { allowed: ['pdf', 'jpg', 'jpeg', 'png'], dir: 'assignments' },
  submissions: { allowed: ['pdf', 'jpg', 'jpeg', 'png'], dir: 'submissions' },
  materials: { allowed: ['pdf'], dir: 'materials' },
  photos: { allowed: ['jpg', 'jpeg', 'png'], dir: 'photos' },
  leave: { allowed: ['pdf', 'jpg', 'jpeg', 'png'], dir: 'leave' },
};

for (const kind of Object.values(KINDS)) {
  fs.mkdirSync(path.join(UPLOAD_ROOT, kind.dir), { recursive: true });
}

const uploader = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_BYTES, files: 5, fields: 40 },
});

/** Wraps a multer middleware so multer errors become clean 4xx responses. */
function single(field = 'file') {
  return (req, res, next) => {
    uploader.single(field)(req, res, (err) => {
      if (!err) return next();
      const message = err.code === 'LIMIT_FILE_SIZE'
        ? `Files must be ${Math.round(MAX_BYTES / (1024 * 1024))} MB or smaller.`
        : 'Upload a single file using the attachment field.';
      return res.status(400).json({ error: message });
    });
  };
}

function array(field = 'files', max = 5) {
  return (req, res, next) => {
    uploader.array(field, max)(req, res, (err) => {
      if (!err) return next();
      const message = err.code === 'LIMIT_FILE_SIZE'
        ? `Files must be ${Math.round(MAX_BYTES / (1024 * 1024))} MB or smaller.`
        : err.code === 'LIMIT_UNEXPECTED_FILE'
          ? `You can upload at most ${max} files.`
          : 'Could not read the uploaded files.';
      return res.status(400).json({ error: message });
    });
  };
}

/** Reads the real file signature instead of trusting the extension/MIME type. */
function sniff(buffer) {
  if (!buffer || buffer.length < 8) return null;
  if (buffer.slice(0, 5).toString('latin1') === '%PDF-') {
    return { ext: 'pdf', mime: 'application/pdf' };
  }
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (buffer.slice(0, 8).equals(png)) {
    return { ext: 'png', mime: 'image/png' };
  }
  return null;
}

function cleanName(name) {
  return String(name || 'file')
    .replace(/[\\/]/g, '_')
    .replace(/[\u0000-\u001f]/g, '')
    .slice(0, 180) || 'file';
}

/**
 * Validates and persists one uploaded file.
 * Returns { original_name, stored_name, mime, size } or throws a 400 error.
 */
function save(buffer, originalName, kind) {
  const config = KINDS[kind];
  if (!config) throw Object.assign(new Error('Unknown upload type.'), { status: 400 });
  const detected = sniff(buffer);
  if (!detected) {
    throw Object.assign(new Error('Upload a PDF, JPG, JPEG or PNG file.'), { status: 400 });
  }
  if (!config.allowed.includes(detected.ext)) {
    const label = config.allowed.includes('pdf') && config.allowed.length === 1 ? 'PDF' : 'PDF or image';
    throw Object.assign(new Error(`Only ${label} files are accepted here.`), { status: 400 });
  }
  const stem = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}`;
  const storedName = `${config.dir}/${stem}.${detected.ext}`;
  const absolute = path.join(UPLOAD_ROOT, storedName);
  fs.mkdirSync(path.dirname(absolute), { recursive: true });
  fs.writeFileSync(absolute, buffer, { mode: 0o600 });
  return {
    original_name: cleanName(originalName),
    stored_name: storedName,
    mime: detected.mime,
    size: buffer.length,
  };
}

/** Resolves a stored name to an absolute path, refusing traversal attempts. */
function resolve(storedName) {
  const absolute = path.resolve(UPLOAD_ROOT, String(storedName || ''));
  if (!absolute.startsWith(path.resolve(UPLOAD_ROOT) + path.sep)) {
    throw Object.assign(new Error('Invalid file reference.'), { status: 400 });
  }
  return absolute;
}

function remove(storedName) {
  try {
    fs.unlinkSync(resolve(storedName));
  } catch (_) {
    /* file already gone — nothing to do */
  }
}

async function extractPdfText(buffer) {
  const { PDFParse } = require('pdf-parse');
  const parser = new PDFParse({ data: buffer });
  try {
    const result = await parser.getText();
    return String((result && result.text) || '').replace(/\s+\n/g, '\n').trim();
  } finally {
    try { await parser.destroy(); } catch (_) { /* ignore cleanup */ }
  }
}

module.exports = {
  UPLOAD_ROOT,
  MAX_BYTES,
  single,
  array,
  save,
  resolve,
  remove,
  sniff,
  extractPdfText,
};
