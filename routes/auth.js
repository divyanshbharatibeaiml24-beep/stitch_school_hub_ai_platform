'use strict';

const express = require('express');
const bcrypt = require('bcryptjs');
const { db, hashPassword, iso } = require('../db');
const sec = require('../lib/security');
const { sendSms } = require('../lib/sms');
const { sendMail } = require('../lib/mail');
const { publicStudent, publicTeacher } = require('../lib/data');

const router = express.Router();

const DASHBOARD = {
  student: '/portal/student/dashboard.html',
  teacher: '/portal/teacher/dashboard.html',
  admin: '/portal/admin/dashboard.html',
};

function normalizeRole(value) {
  const role = String(value || 'student');
  return ['student', 'teacher'].includes(role) ? role : null;
}

const digits = (v) => String(v || '').replace(/\D/g, '');
const tail = (v) => digits(v).slice(-10);

function passwordProblem(password) {
  if (typeof password !== 'string' || password.length < 8) return 'Use a password of at least 8 characters.';
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) return 'Use at least one letter and one number.';
  if (password.length > 72) return 'Password must be 72 characters or fewer.';
  return null;
}

function tooMany(res, bucket, label) {
  if (bucket.allowed) return false;
  res.status(429).json({ error: `Too many ${label} attempts. Try again in ${bucket.retryAfter} seconds.` });
  return true;
}

function findStudent(identifier) {
  const value = String(identifier || '').trim();
  if (!value) return null;
  return db
    .prepare('SELECT * FROM students WHERE registration_no = ? COLLATE NOCASE OR admission_no = ? COLLATE NOCASE')
    .get(value, value);
}

function notifyAdmins(title, body) {
  db.prepare('INSERT INTO notifications (role, subject_id, title, body, created_at) VALUES (?,?,?,?,?)').run(
    'admin', null, title, body, iso()
  );
}

/* ------------------------------------------------------------- session api */

router.get('/csrf', (req, res) => {
  const cookies = sec.parseCookies(req.headers.cookie);
  const token = cookies[sec.CSRF_COOKIE] || require('node:crypto').randomBytes(24).toString('hex');
  res.setHeader('Set-Cookie', sec.csrfCookie(token));
  res.json({ token });
});

router.get('/session', (req, res) => {
  if (!req.auth) return res.json({ authenticated: false });
  const { role, subject } = req.auth;
  const profile = role === 'student'
    ? publicStudent(subject)
    : role === 'teacher'
      ? publicTeacher(subject)
      : { id: subject.id, admin_id: subject.admin_id, name: subject.name, email: subject.email, permissions: subject.permissions };
  return res.json({ authenticated: true, role, profile, redirect: DASHBOARD[role] });
  return res.json({ authenticated: true, role, profile, redirect: DASHBOARD[role] });
});

router.post('/login', (req, res) => {
  const ip = sec.clientIp(req);
  const role = normalizeRole(req.body.role);
  if (!role) return res.status(400).json({ error: 'Unknown role.' });
  if (tooMany(res, sec.rateLimit(`login:ip:${ip}`, 15, 5 * 60_000), 'sign-in')) return;

  const identifier = String(req.body.identifier || '').trim();
  const password = String(req.body.password || '');
  if (!identifier || !password) return res.status(400).json({ error: 'Enter your credentials to continue.' });
  if (tooMany(res, sec.rateLimit(`login:id:${role}:${identifier.toLowerCase()}`, 6, 5 * 60_000), 'sign-in')) return;

  const fail = (message, status = 401) => {
    sec.audit(req, 'auth.login_failed', role, identifier, message);
    return res.status(status).json({ error: message });
  };

  if (role === 'student') {
    const student = findStudent(identifier);
    if (!student) return fail('Invalid registration number or password.');
    if (!student.password_hash) return fail('This account is not activated yet. Complete student registration first.', 409);
    if (student.account_status !== 'active') return fail('This account is not active. Please contact the administration.', 403);
    if (!bcrypt.compareSync(password, student.password_hash)) return fail('Invalid registration number or password.');
    sec.issueSession(res, 'student', student.id, req);
    sec.audit(req, 'auth.login', 'student', student.id, 'Student signed in');
    return res.json({ ok: true, role, redirect: DASHBOARD.student });
  }

  if (role === 'teacher') {
    const teacher = db.prepare('SELECT * FROM teachers WHERE teacher_id = ? COLLATE NOCASE OR email = ? COLLATE NOCASE').get(identifier, identifier);
    if (!teacher) return fail('Invalid Teacher ID, email or password.');
    if (teacher.approval_status === 'pending') return fail('Your signup request is awaiting administrator approval.', 403);
    if (teacher.approval_status === 'declined') return fail('Your signup request was declined. Please contact the administration.', 403);
    if (!teacher.password_hash) return fail('Your staff account is not activated yet. Use the teacher activation flow first.', 409);
    if (teacher.account_status !== 'active') return fail('This staff account is not active. Please contact the administration.', 403);
    if (!bcrypt.compareSync(password, teacher.password_hash)) return fail('Invalid Teacher ID, email or password.');
    if (teacher.is_admin) {
      const admin = db.prepare('SELECT * FROM admins WHERE email = ? COLLATE NOCASE').get(teacher.email);
      if (!admin) return fail('Administrator profile is not configured. Please contact support.', 403);
      sec.issueSession(res, 'admin', admin.id, req);
      sec.audit(req, 'auth.login', 'admin', admin.id, 'Authorized administrator signed in through Teacher login');
      return res.json({ ok: true, role: 'admin', redirect: DASHBOARD.admin });
    }
    sec.issueSession(res, 'teacher', teacher.id, req);
    sec.audit(req, 'auth.login', 'teacher', teacher.id, 'Teacher signed in');
    return res.json({ ok: true, role, redirect: DASHBOARD.teacher });
  }

  return fail('Unknown role.', 400);
});

router.post('/logout', sec.requireAuth, (req, res) => {
  sec.audit(req, 'auth.logout', req.auth.role, req.auth.subject.id, 'Session ended');
  sec.revokeSession(req);
  res.setHeader('Set-Cookie', [
    sec.clearCookie(sec.SESSION_COOKIE),
    sec.clearCookie(sec.CSRF_COOKIE),
  ]);
  res.json({ ok: true });
});

/* ------------------------------------------------ student signup + recovery */

router.post('/student/signup/verify', (req, res) => {
  const ip = sec.clientIp(req);
  if (tooMany(res, sec.rateLimit(`signup:ip:${ip}`, 12, 10 * 60_000), 'registration')) return;

  const student = findStudent(req.body.identifier);
  if (!student) {
    return res.status(404).json({
      error: 'Invalid Registration Number or Admission Number. Please contact the administration.',
    });
  }
  if (student.password_hash) {
    return res.status(409).json({ error: 'This student account is already registered. Please sign in or reset your password.' });
  }
  if (student.account_status === 'disabled') {
    return res.status(403).json({ error: 'This account has been deactivated. Please contact the administration.' });
  }
  const supplied = tail(req.body.mobile);
  const registered = tail(student.mobile);
  if (!supplied || supplied !== registered) {
    return res.status(403).json({ error: "The mobile number does not match our records for this student." });
  }
  return res.json({
    ok: true,
    ticket: sec.signTicket({ purpose: 'student-signup', studentId: student.id }),
    student: {
      name: student.name,
      registration_no: student.registration_no,
      class: student.class,
      section: student.section,
      department: student.department,
      mobile: sec.maskMobile(student.mobile),
    },
  });
});

router.post('/student/signup/complete', (req, res) => {
  const ticket = sec.verifyTicket(req.body.ticket, 'student-signup');
  if (!ticket) return res.status(410).json({ error: 'Your verification expired. Please verify your details again.' });
  const problem = passwordProblem(req.body.password);
  if (problem) return res.status(400).json({ error: problem });

  const student = db.prepare('SELECT * FROM students WHERE id = ?').get(ticket.studentId);
  if (!student) return res.status(404).json({ error: 'Student record not found.' });
  if (student.password_hash) return res.status(409).json({ error: 'This account is already registered. Please sign in.' });

  db.prepare('UPDATE students SET password_hash = ?, account_status = ? WHERE id = ?').run(
    hashPassword(req.body.password), 'active', student.id
  );
  sec.audit(req, 'student.account_activated', 'student', student.id, 'Student created their password');
  sec.issueSession(res, 'student', student.id, req);
  return res.json({ ok: true, redirect: DASHBOARD.student });
});

router.post('/recover/start', async (req, res) => {
  const ip = sec.clientIp(req);
  if (tooMany(res, sec.rateLimit(`recover:ip:${ip}`, 8, 15 * 60_000), 'password reset')) return;

  const student = findStudent(req.body.identifier);
  if (!student) {
    return res.status(404).json({ error: 'Invalid Registration Number or Admission Number. Please contact the administration.' });
  }
  if (tail(req.body.mobile) !== tail(student.mobile)) {
    return res.status(403).json({ error: 'The mobile number does not match our records for this student.' });
  }
  if (student.account_status === 'disabled') {
    return res.status(403).json({ error: 'This account has been deactivated. Please contact the administration.' });
  }

  const otp = sec.createOtp({
    purpose: 'password-reset',
    subjectKey: student.registration_no,
    channel: 'sms',
    destination: student.mobile,
  });

  try {
    await sendSms(student.mobile, `Your Shree Sharada verification code is ${otp.code}. It expires in 5 minutes. Never share this code.`);
  } catch (err) {
    console.error('[otp] delivery failed:', err.message);
    return res.status(502).json({ error: 'We could not deliver the verification code right now. Please try again shortly.' });
  }

  sec.audit(req, 'auth.otp_sent', 'student', student.id, 'Password reset OTP dispatched');
  return res.json({
    ok: true,
    challenge_id: otp.id,
    masked_mobile: sec.maskMobile(student.mobile),
    expires_in: Math.round((otp.expiresAt - Date.now()) / 1000),
  });
});

router.post('/recover/resend', async (req, res) => {
  const row = db.prepare('SELECT * FROM otp_verifications WHERE id = ?').get(String(req.body.challenge_id || ''));
  if (!row || row.consumed_at) return res.status(404).json({ error: 'This verification request is no longer valid.' });
  if (row.resends >= sec.OTP_MAX_RESENDS) {
    return res.status(429).json({ error: 'Resend limit reached. Start the reset process again later.' });
  }
  const { randomInt, createHash } = require('node:crypto');
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const hash = createHash('sha256').update(`${row.id}:${code}`).digest('hex');
  db.prepare(
    'UPDATE otp_verifications SET code_hash = ?, attempts = 0, resends = resends + 1, expires_at = ? WHERE id = ?'
  ).run(hash, Date.now() + sec.OTP_TTL_MS, row.id);
  try {
    await sendSms(row.destination, `Your Shree Sharada verification code is ${code}. It expires in 5 minutes. Never share this code.`);
  } catch (err) {
    return res.status(502).json({ error: 'We could not deliver the verification code right now.' });
  }
  return res.json({ ok: true, expires_in: Math.round(sec.OTP_TTL_MS / 1000) });
});

router.post('/recover/verify', (req, res) => {
  if (tooMany(res, sec.rateLimit(`otp:${req.body.challenge_id}`, 8, 10 * 60_000), 'verification')) return;
  const result = sec.verifyOtpRow(req.body.challenge_id, req.body.code);
  if (!result.ok) return res.status(400).json({ error: result.reason });
  const student = findStudent(result.row.subject_key);
  if (!student) return res.status(404).json({ error: 'Student record not found.' });
  sec.consumeOtp(result.row.id);
  return res.json({ ok: true, ticket: sec.signTicket({ purpose: 'password-reset', studentId: student.id }) });
});

router.post('/recover/complete', (req, res) => {
  const ticket = sec.verifyTicket(req.body.ticket, 'password-reset');
  if (!ticket) return res.status(410).json({ error: 'Your verification expired. Please start the reset again.' });
  const problem = passwordProblem(req.body.password);
  if (problem) return res.status(400).json({ error: problem });

  db.prepare('UPDATE students SET password_hash = ?, account_status = ? WHERE id = ?').run(
    hashPassword(req.body.password), 'active', ticket.studentId
  );
  db.prepare('UPDATE login_sessions SET revoked_at = ? WHERE role = ? AND subject_id = ? AND revoked_at IS NULL')
    .run(iso(), 'student', ticket.studentId);
  sec.audit(req, 'auth.password_reset', 'student', ticket.studentId, 'Password reset through OTP verification');
  return res.json({ ok: true, redirect: '/portal/login.html' });
});

/* ------------------------------------------------------- teacher workflows */

router.post('/teacher/signup/start', async (req, res) => {
  const ip = sec.clientIp(req);
  if (tooMany(res, sec.rateLimit(`teacher-signup:${ip}`, 10, 15 * 60_000), 'verification')) return;

  const tid = String(req.body.teacher_id || '').trim();
  const email = String(req.body.email || '').trim().toLowerCase();
  const teacher = db.prepare('SELECT * FROM teachers WHERE teacher_id = ? COLLATE NOCASE').get(tid);

  if (!teacher || !email || teacher.email.toLowerCase() !== email) {
    return res.status(404).json({ error: 'Invalid Teacher ID or registered email. Please contact the administration.' });
  }
  if (teacher.approval_status === 'declined') {
    return res.status(403).json({ error: 'Your signup request was declined. Please contact the administration.' });
  }

  const alreadyActive = teacher.approval_status === 'approved' && teacher.password_hash && teacher.account_status === 'active';
  if (alreadyActive) {
    return res.status(409).json({ error: 'This staff account is already activated. Please sign in.' });
  }

  const otp = sec.createOtp({
    purpose: 'teacher-verify',
    subjectKey: teacher.teacher_id,
    channel: 'email',
    destination: teacher.email,
  });
  try {
    await sendMail(
      teacher.email,
      'Shree Sharada — staff verification code',
      `Hello ${teacher.name},\n\nYour Shree Sharada staff verification code is ${otp.code}. It expires in 5 minutes.\n\nIf you did not request this, please contact the administration.`
    );
  } catch (err) {
    console.error('[mail] delivery failed:', err.message);
    return res.status(502).json({ error: 'We could not send the verification email right now.' });
  }
  sec.audit(req, 'teacher.otp_sent', 'teacher', teacher.id, 'Teacher verification code dispatched');
  return res.json({
    ok: true,
    challenge_id: otp.id,
    masked_email: teacher.email.replace(/^(.).*(@.*)$/, (_m, a, b) => `${a}•••${b}`),
    stage: teacher.approval_status === 'approved' ? 'activation' : 'approval',
  });
});

router.post('/teacher/signup/verify', (req, res) => {
  if (tooMany(res, sec.rateLimit(`otp:${req.body.challenge_id}`, 8, 10 * 60_000), 'verification')) return;
  const result = sec.verifyOtpRow(req.body.challenge_id, req.body.code);
  if (!result.ok) return res.status(400).json({ error: result.reason });

  const teacher = db.prepare('SELECT * FROM teachers WHERE teacher_id = ? COLLATE NOCASE').get(result.row.subject_key);
  if (!teacher) return res.status(404).json({ error: 'Teacher record not found.' });
  sec.consumeOtp(result.row.id);

  if (teacher.approval_status === 'approved') {
    return res.json({
      ok: true,
      stage: 'activation',
      ticket: sec.signTicket({ purpose: 'teacher-activate', teacherId: teacher.id }),
      teacher: { teacher_id: teacher.teacher_id, name: teacher.name, department: teacher.department },
    });
  }

  const existing = db
    .prepare("SELECT * FROM teacher_signup_requests WHERE teacher_id = ? AND status = 'pending'")
    .get(teacher.id);
  if (!existing) {
    db.prepare(
      'INSERT INTO teacher_signup_requests (teacher_id, teacher_ref, email, mobile, status, created_at) VALUES (?,?,?,?,?,?)'
    ).run(teacher.id, teacher.teacher_id, teacher.email, teacher.mobile || '', 'pending', iso());
    notifyAdmins('Teacher signup request', `${teacher.name} (${teacher.teacher_id}) is awaiting approval.`);
  }
  sec.audit(req, 'teacher.signup_requested', 'teacher', teacher.id, 'Teacher submitted a signup request');
  return res.json({ ok: true, stage: 'pending', teacher: { teacher_id: teacher.teacher_id, name: teacher.name, department: teacher.department } });
});

router.post('/teacher/activate', (req, res) => {
  const ticket = sec.verifyTicket(req.body.ticket, 'teacher-activate');
  if (!ticket) return res.status(410).json({ error: 'Your activation window expired. Verify your staff email again.' });
  const problem = passwordProblem(req.body.password);
  if (problem) return res.status(400).json({ error: problem });

  const teacher = db.prepare('SELECT * FROM teachers WHERE id = ?').get(ticket.teacherId);
  if (!teacher) return res.status(404).json({ error: 'Teacher record not found.' });
  if (teacher.approval_status !== 'approved') {
    return res.status(403).json({ error: 'Your account has not been approved by the administration yet.' });
  }
  if (teacher.password_hash) return res.status(409).json({ error: 'This staff account is already activated.' });

  db.prepare('UPDATE teachers SET password_hash = ?, account_status = ? WHERE id = ?').run(
    hashPassword(req.body.password), 'active', teacher.id
  );
  sec.audit(req, 'teacher.account_activated', 'teacher', teacher.id, 'Teacher activated staff credentials');
  sec.issueSession(res, 'teacher', teacher.id, req);
  return res.json({ ok: true, redirect: DASHBOARD.teacher });
});

module.exports = router;
