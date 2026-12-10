'use strict';

const express = require('express');
const bcrypt = require('bcryptjs');
const { db, hashPassword, iso } = require('../db');
const sec = require('../lib/security');
const data = require('../lib/data');
const { publicStudent } = require('../lib/data');

const router = express.Router();

function currentStudent(req) {
  return req.auth.role === 'student' ? req.auth.subject : null;
}

/* --------------------------------------------------------------- profile */

router.get('/me', sec.requireAuth, (req, res) => {
  const { role, subject } = req.auth;
  if (role === 'student') return res.json({ role, profile: publicStudent(subject) });
  if (role === 'teacher') return res.json({ role, profile: data.publicTeacher(subject) });
  if (role === 'admin') {
    return res.json({
      role,
      profile: {
        id: subject.id,
        admin_id: subject.admin_id,
        name: subject.name,
        email: subject.email,
        permissions: subject.permissions,
        created_at: subject.created_at,
      },
    });
  }
  return res.status(404).json({ error: 'Profile not found.' });
});

const EDITABLE = {
  student: ['email'],
  teacher: ['mobile', 'department'],
  admin: [],
};
const EMAIL_ALREADY_CHANGED = 'Your email address has already been changed once. Please contact the administrator for any further changes.';

router.patch('/me', sec.requireAuth, (req, res) => {
  const { role, subject } = req.auth;

  // Students: email is the ONLY editable field, and only once (backend-enforced).
  if (role === 'student') {
    if (req.body.email === undefined) {
      return res.status(400).json({ error: 'Students can only change their email address from their profile.' });
    }
    const value = String(req.body.email).trim().slice(0, 160);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      return res.status(400).json({ error: 'Enter a valid email address.' });
    }
    if (value.toLowerCase() === String(subject.email || '').toLowerCase()) {
      return res.json({ ok: true, unchanged: true });
    }
    if (subject.email_changed_at) {
      return res.status(403).json({ error: EMAIL_ALREADY_CHANGED });
    }
    const dup = db.prepare(
      "SELECT id FROM students WHERE email = ? COLLATE NOCASE AND id != ? UNION ALL SELECT id FROM teachers WHERE email = ? COLLATE NOCASE UNION ALL SELECT id FROM admins WHERE email = ? COLLATE NOCASE LIMIT 1"
    ).get(value, subject.id, value, value);
    if (dup) return res.status(409).json({ error: 'That email address is already registered.' });
    const previousEmail = subject.email || null;
    const changedAt = iso();
    db.prepare('UPDATE students SET email = ?, email_changed_at = ? WHERE id = ? AND email_changed_at IS NULL').run(value, changedAt, subject.id);
    sec.audit(req, 'profile.email_changed', 'student', subject.id,
      `Previous email: ${previousEmail || '(none)'}; new email: ${value}; changed at: ${changedAt}`);
    return res.json({ ok: true, email: value, email_changed_at: changedAt, email_can_change: false });
  }

  const allowed = EDITABLE[role] || [];
  const updates = [];
  const values = [];
  allowed.forEach((field) => {
    if (req.body[field] === undefined) return;
    const value = String(req.body[field]).trim().slice(0, 160);
    if (field === 'mobile' && !/^[0-9+()\-\s]{7,20}$/.test(value)) {
      return res.status(400).json({ error: 'Enter a valid mobile number.' });
    }
    if (field === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      return res.status(400).json({ error: 'Enter a valid email address.' });
    }
    updates.push(`${field} = ?`);
    values.push(value);
  });
  if (!updates.length) return res.status(400).json({ error: 'No permitted fields were provided.' });

  const table = { student: 'students', teacher: 'teachers', admin: 'admins' }[role];
  values.push(subject.id);
  db.prepare(`UPDATE ${table} SET ${updates.join(', ')} WHERE id = ?`).run(...values);
  sec.audit(req, 'profile.updated', role, subject.id, `Updated: ${updates.map((u) => u.split(' ')[0]).join(', ')}`);
  return res.json({ ok: true });
});

router.post('/me/password', sec.requireAuth, (req, res) => {
  const { role, subject } = req.auth;
  const current = String(req.body.current_password || '');
  const next = String(req.body.new_password || '');
  if (!subject.password_hash || !bcrypt.compareSync(current, subject.password_hash)) {
    return res.status(401).json({ error: 'Your current password is incorrect.' });
  }
  if (next.length < 8 || !/[A-Za-z]/.test(next) || !/[0-9]/.test(next)) {
    return res.status(400).json({ error: 'Use at least 8 characters including a letter and a number.' });
  }
  const table = { student: 'students', teacher: 'teachers', admin: 'admins' }[role];
  db.prepare(`UPDATE ${table} SET password_hash = ? WHERE id = ?`).run(hashPassword(next), subject.id);
  sec.audit(req, 'profile.password_changed', role, subject.id, 'Password changed');
  return res.json({ ok: true });
});

/* --------------------------------------------------------- announcements */

router.get('/announcements', sec.requireAuth, (req, res) => {
  const { role, subject } = req.auth;
  const items = data.announcementsFor(role, subject);
  res.json({ announcements: items, unread: items.filter((a) => !a.read).length });
});

router.post('/announcements/:id/read', sec.requireAuth, (req, res) => {
  const { role, subject } = req.auth;
  const visible = data.announcementsFor(role, subject).some((a) => a.id === Number(req.params.id));
  if (!visible) return res.status(404).json({ error: 'Announcement not found.' });
  db.prepare('INSERT OR REPLACE INTO announcements_read (announcement_id, role, subject_id, read_at) VALUES (?,?,?,?)').run(
    Number(req.params.id), role, subject.id, iso()
  );
  res.json({ ok: true });
});

/* ---------------------------------------------------------- student data */

router.get('/student/overview', sec.requireAuth, sec.requireRole('student'), (req, res) => {
  const student = currentStudent(req);
  if (!student) return res.status(404).json({ error: 'Linked student record not found.' });
  const attendance = data.attendanceStats(student.id);
  const grades = data.gradesFor(student.id);
  const feedback = data.feedbackFor(student.id);
  const announcements = data.announcementsFor(req.auth.role, req.auth.subject);
  const timetable = data.timetableFor(student.class, student.section);
  return res.json({
    student: publicStudent(student),
    attendance,
    grades,
    feedback,
    announcements,
    timetable,
    guardian: null,
    read_only: false,
  });
});

/* ------------------------------------------------------------- timetable */

router.get('/timetable', sec.requireAuth, (req, res) => {
  const { role, subject } = req.auth;
  if (role === 'student') return res.json({ slots: data.timetableFor(subject.class, subject.section) });
  if (role === 'teacher') {
    return res.json({ slots: db.prepare('SELECT tt.*, s.name AS teacher_name FROM timetable tt JOIN teachers s ON s.id = tt.teacher_id WHERE tt.teacher_id = ? ORDER BY day_of_week, period').all(subject.id) });
  }
  return res.json({ slots: db.prepare('SELECT tt.*, t.name AS teacher_name FROM timetable tt LEFT JOIN teachers t ON t.id = tt.teacher_id ORDER BY class, section, day_of_week, period').all() });
});

/* ---------------------------------------------------------- notifications */

router.get('/notifications', sec.requireAuth, (req, res) => {
  const { role, subject } = req.auth;
  const rows = db
    .prepare('SELECT * FROM notifications WHERE role = ? AND (subject_id IS NULL OR subject_id = ?) ORDER BY created_at DESC LIMIT 30')
    .all(role, subject.id);
  res.json({ notifications: rows, unread: rows.filter((r) => !r.read_at).length });
});

module.exports = router;
