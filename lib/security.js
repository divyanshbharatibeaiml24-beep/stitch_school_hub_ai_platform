'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { db, iso, nowMs } = require('../db');

/* --------------------------------------------------------------- secrets */

function loadSecret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  const dir = path.join(__dirname, '..', 'data');
  const file = path.join(dir, '.session-secret');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8').trim();
  const secret = crypto.randomBytes(48).toString('hex');
  fs.writeFileSync(file, secret, { mode: 0o600 });
  return secret;
}

const SECRET = loadSecret();

const sha256 = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');
const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('hex');

/* -------------------------------------------------------------- sessions */

const SESSION_COOKIE = 'sh_session';
const CSRF_COOKIE = 'sh_csrf';
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;

function parseCookies(header = '') {
  const out = {};
  header.split(';').forEach((part) => {
    const idx = part.indexOf('=');
    if (idx === -1) return;
    const key = part.slice(0, idx).trim();
    if (!key || out[key] !== undefined) return;
    out[key] = decodeURIComponent(part.slice(idx + 1).trim());
  });
  return out;
}

function cookie(name, value, { maxAge = null, httpOnly = true } = {}) {
  const bits = [`${name}=${encodeURIComponent(value)}`, 'Path=/', 'SameSite=Lax'];
  if (httpOnly) bits.push('HttpOnly');
  if (maxAge !== null) bits.push(`Max-Age=${Math.floor(maxAge / 1000)}`);
  if (process.env.COOKIE_SECURE === '1') bits.push('Secure');
  return bits.join('; ');
}

function clearCookie(name) {
  return cookie(name, '', { maxAge: 0 });
}

function csrfCookie(token) {
  return cookie(CSRF_COOKIE, token, { maxAge: SESSION_TTL_MS, httpOnly: false });
}

function issueSession(res, role, subjectId, req) {
  const token = randomToken(32);
  const expiresAt = nowMs() + SESSION_TTL_MS;
  db.prepare(
    'INSERT INTO login_sessions (token_hash, role, subject_id, ip, user_agent, created_at, expires_at) VALUES (?,?,?,?,?,?,?)'
  ).run(sha256(token), role, subjectId, clientIp(req), String(req.headers['user-agent'] || '').slice(0, 255), iso(), expiresAt);

  const csrf = randomToken(24);
  res.setHeader('Set-Cookie', [
    cookie(SESSION_COOKIE, token, { maxAge: SESSION_TTL_MS }),
    cookie(CSRF_COOKIE, csrf, { maxAge: SESSION_TTL_MS, httpOnly: false }),
  ]);
  return csrf;
}

function readSession(req) {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[SESSION_COOKIE];
  if (!token) return null;
  const row = db
    .prepare('SELECT * FROM login_sessions WHERE token_hash = ? AND revoked_at IS NULL')
    .get(sha256(token));
  if (!row) return null;
  if (row.expires_at < nowMs()) {
    db.prepare('UPDATE login_sessions SET revoked_at = ? WHERE id = ?').run(iso(), row.id);
    return null;
  }
  return row;
}

function revokeSession(req) {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[SESSION_COOKIE];
  if (!token) return;
  db.prepare('UPDATE login_sessions SET revoked_at = ? WHERE token_hash = ?').run(iso(), sha256(token));
}

/* ------------------------------------------------------------------ CSRF */

function csrfValid(req) {
  const cookies = parseCookies(req.headers.cookie);
  const sent = req.get('x-csrf-token') || (req.body && req.body._csrf);
  if (!cookies[CSRF_COOKIE] || !sent) return false;
  const a = Buffer.from(String(sent));
  const b = Buffer.from(cookies[CSRF_COOKIE]);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Attaches req.session and req.auth for every request. */
function attachAuth(req, res, next) {
  const session = readSession(req);
  req.session = session;
  if (!session) return next();
  let subject = null;
  if (session.role === 'student') {
    subject = db.prepare('SELECT * FROM students WHERE id = ?').get(session.subject_id);
  } else if (session.role === 'teacher') {
    subject = db
      .prepare('SELECT * FROM teachers WHERE id = ? AND approval_status = ?')
      .get(session.subject_id, 'approved');
  } else if (session.role === 'admin') {
    subject = db.prepare('SELECT * FROM admins WHERE id = ?').get(session.subject_id);
  }
  if (!subject) {
    revokeSession(req);
    req.session = null;
    return next();
  }
  // Only 'active' accounts may hold a session. Suspended / on-leave / resigned
  // / graduated / transferred / inactive / disabled accounts have their
  // session revoked here defensively, even if the admin status change missed
  // it. Their records stay in the database for authorized administrators.
  if (subject.account_status && subject.account_status !== 'active') {
    revokeSession(req);
    req.session = null;
    return next();
  }
  req.auth = { role: session.role, subject };
  return next();
}

function requireAuth(req, res, next) {
  if (!req.auth) return res.status(401).json({ error: 'Not signed in.' });
  return next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.auth) return res.status(401).json({ error: 'Not signed in.' });
    if (!roles.includes(req.auth.role)) return res.status(403).json({ error: 'You do not have access to this resource.' });
    return next();
  };
}

function csrfGuard(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (!csrfValid(req)) return res.status(403).json({ error: 'Your security token expired. Please refresh the page.' });
  return next();
}

/* ----------------------------------------------------------- rate limits */

const buckets = new Map();

function rateLimit(key, max, windowMs) {
  const now = nowMs();
  let bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    bucket = { count: 0, resetAt: now + windowMs };
    buckets.set(key, bucket);
  }
  bucket.count += 1;
  if (bucket.count > max) {
    return { allowed: false, retryAfter: Math.ceil((bucket.resetAt - now) / 1000) };
  }
  return { allowed: true, remaining: max - bucket.count };
}

function resetRateLimit(key) {
  buckets.delete(key);
}

setInterval(() => {
  const now = nowMs();
  for (const [key, bucket] of buckets) if (bucket.resetAt <= now) buckets.delete(key);
}, 60_000).unref();

function clientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length) return forwarded.split(',')[0].trim();
  return req.socket && req.socket.remoteAddress ? req.socket.remoteAddress : 'unknown';
}

/* ----------------------------------------------------- signed one-shot tickets */

const TICKET_TTL_MS = 10 * 60 * 1000;

function signTicket(payload) {
  const body = Buffer.from(JSON.stringify({ ...payload, exp: nowMs() + TICKET_TTL_MS })).toString('base64url');
  const sig = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifyTicket(ticket, purpose) {
  if (typeof ticket !== 'string' || ticket.indexOf('.') === -1) return null;
  const [body, sig] = ticket.split('.');
  const expected = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  let payload;
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (!payload || payload.exp < nowMs() || payload.purpose !== purpose) return null;
  return payload;
}

/* -------------------------------------------------------------------- OTP */

const OTP_TTL_MS = 5 * 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const OTP_MAX_RESENDS = 3;

function generateOtp() {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
}

function createOtp({ purpose, subjectKey, channel, destination }) {
  const id = randomToken(16);
  const code = generateOtp();
  db.prepare(
    `INSERT INTO otp_verifications (id, purpose, subject_key, channel, destination, code_hash, expires_at, created_at)
     VALUES (?,?,?,?,?,?,?,?)`
  ).run(id, purpose, subjectKey, channel, destination, sha256(`${id}:${code}`), nowMs() + OTP_TTL_MS, iso());
  return { id, code, expiresAt: nowMs() + OTP_TTL_MS };
}

function verifyOtpRow(id, code) {
  const row = db.prepare('SELECT * FROM otp_verifications WHERE id = ?').get(String(id || ''));
  if (!row) return { ok: false, reason: 'This verification request is no longer valid.' };
  if (row.consumed_at) return { ok: false, reason: 'This code has already been used.' };
  if (row.expires_at < nowMs()) return { ok: false, reason: 'This code has expired. Request a new one.' };
  if (row.attempts >= OTP_MAX_ATTEMPTS) {
    return { ok: false, reason: 'Too many incorrect attempts. Request a new code.' };
  }
  const matches = sha256(`${row.id}:${String(code || '').trim()}`) === row.code_hash;
  db.prepare('UPDATE otp_verifications SET attempts = attempts + 1 WHERE id = ?').run(row.id);
  if (!matches) return { ok: false, reason: 'Incorrect verification code.', row };
  return { ok: true, row };
}

function consumeOtp(id) {
  db.prepare('UPDATE otp_verifications SET consumed_at = ? WHERE id = ?').run(iso(), id);
}

/* ----------------------------------------------------------------- audit */

function audit(req, action, entity, entityId, detail) {
  const role = req.auth ? req.auth.role : 'anonymous';
  const ref = req.auth
    ? (req.auth.subject.registration_no || req.auth.subject.teacher_id || req.auth.subject.admin_id || req.auth.subject.parent_id || req.auth.subject.id)
    : null;
  db.prepare(
    'INSERT INTO audit_logs (actor_role, actor_ref, action, entity, entity_id, detail, ip, created_at) VALUES (?,?,?,?,?,?,?,?)'
  ).run(role, ref, action, entity || null, entityId == null ? null : String(entityId), detail || null, clientIp(req), iso());
}

module.exports = {
  SESSION_COOKIE,
  CSRF_COOKIE,
  parseCookies,
  issueSession,
  revokeSession,
  clearCookie,
  csrfCookie,
  attachAuth,
  requireAuth,
  requireRole,
  csrfGuard,
  rateLimit,
  resetRateLimit,
  clientIp,
  signTicket,
  verifyTicket,
  createOtp,
  verifyOtpRow,
  consumeOtp,
  OTP_MAX_RESENDS,
  OTP_TTL_MS,
  audit,
  maskMobile: require('./sms').maskMobile,
};
