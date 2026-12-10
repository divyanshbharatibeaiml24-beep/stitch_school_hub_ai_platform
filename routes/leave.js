'use strict';

/**
 * Student leave applications — information-only.
 * Students submit; assigned teachers are notified and can read the full
 * application (attachment included). There is deliberately NO approve /
 * reject / decision endpoint or status workflow.
 * Mounted under /api (see server.js): /api/student/leave, /api/teacher/leave.
 */

const express = require('express');
const { db, iso } = require('../db');
const sec = require('../lib/security');
const data = require('../lib/data');
const files = require('../lib/files');

const router = express.Router();
const bad = (res, message, status = 400) => res.status(status).json({ error: message });

const LEAVE_TYPES = ['Sick Leave', 'Casual Leave', 'Personal Leave', 'Family Function', 'Other'];

function present(row, student) {
  return {
    id: row.id,
    student_id: row.student_id,
    student_name: student ? student.name : row.student_name || null,
    registration_no: student ? student.registration_no : row.registration_no || null,
    class: student ? student.class : row.class || null,
    section: student ? student.section : row.section || null,
    department: student ? student.department : row.department || null,
    start_date: row.start_date,
    end_date: row.end_date,
    leave_type: row.leave_type,
    reason: row.reason,
    has_attachment: Boolean(row.attachment_stored),
    attachment_name: row.attachment_name || null,
    created_at: row.created_at,
  };
}

function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return false;
  const d = new Date(value + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/* Student: list own history with auto-filled identity */
router.get('/student/leave', sec.requireAuth, sec.requireRole('student'), (req, res) => {
  const student = req.auth.subject;
  const rows = db.prepare(
    'SELECT * FROM leave_applications WHERE student_id = ? ORDER BY created_at DESC'
  ).all(student.id);
  res.json({
    student: {
      id: student.id,
      name: student.name,
      registration_no: student.registration_no,
      class: student.class,
      section: student.section,
      department: student.department,
    },
    applications: rows.map((r) => present(r, student)),
    types: LEAVE_TYPES,
  });
});

/* Student: submit (multipart so the optional document rides along).
   JSON also accepted when req.body is already parsed (files.single passes through). */
router.post('/student/leave', sec.requireAuth, sec.requireRole('student'), files.single('file'), (req, res) => {
  const student = req.auth.subject;
  const start = String(req.body.start_date || '').trim();
  const end = String(req.body.end_date || '').trim();
  const type = String(req.body.leave_type || 'Sick Leave').trim();
  const reason = String(req.body.reason || '').trim().slice(0, 1000);

  if (!validDate(start) || !validDate(end)) return bad(res, 'Choose a valid leave start and end date.');
  if (end < start) return bad(res, 'Leave end date must be on or after the start date.');
  if (!LEAVE_TYPES.includes(type)) return bad(res, 'Choose a valid leave type.');
  if (!reason) return bad(res, 'Please give a reason for your leave.');

  let attachment = null;
  if (req.file) {
    try {
      attachment = files.save(req.file.buffer, req.file.originalname, 'leave');
    } catch (err) {
      return bad(res, err.message || 'That supporting document is not accepted.', err.status || 400);
    }
  }

  const now = iso();
  const info = db.prepare(
    `INSERT INTO leave_applications
       (student_id, start_date, end_date, leave_type, reason, attachment_name, attachment_stored, created_at)
     VALUES (?,?,?,?,?,?,?,?)`
  ).run(
    student.id, start, end, type, reason,
    attachment ? attachment.original_name : null,
    attachment ? attachment.stored_name : null,
    now,
  );
  const appId = Number(info.lastInsertRowid);
  const row = db.prepare('SELECT * FROM leave_applications WHERE id = ?').get(appId);

  // Notify ONLY the assigned class teacher for this student's class/section.
  const classTeacher = data.classTeacherFor(student.class, student.section);
  const teachers = classTeacher ? [classTeacher] : [];
  teachers.forEach((t) => {
    db.prepare(
      'INSERT INTO notifications (role, subject_id, title, body, created_at) VALUES (?,?,?,?,?)'
    ).run(
      'teacher', t.teacher_id, 'Student leave application',
      `${student.name} (${student.registration_no}) · ${start} to ${end} · ${reason.slice(0, 100)}`,
      now,
    );
  });

  sec.audit(req, 'student.leave_submitted', 'student', student.id, `${type} ${start}..${end}`);
  res.status(201).json({ application: present(row, student), notified_teachers: teachers.length });
});

/* Student: download own attachment */
router.get('/student/leave/:id/attachment', sec.requireAuth, sec.requireRole('student'), (req, res) => {
  const row = db.prepare('SELECT * FROM leave_applications WHERE id = ? AND student_id = ?')
    .get(Number(req.params.id), req.auth.subject.id);
  if (!row || !row.attachment_stored) return bad(res, 'No attachment found.', 404);
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.sendFile(files.resolve(row.attachment_stored));
});

/* Teacher: applications ONLY where this teacher is the flagged class teacher */
router.get('/teacher/leave', sec.requireAuth, sec.requireRole('teacher'), (req, res) => {
  const teacherId = req.auth.subject.id;
  const rows = db.prepare(
    `SELECT l.*, s.name AS student_name, s.registration_no, s.class, s.section, s.department
     FROM leave_applications l JOIN students s ON s.id = l.student_id
     WHERE EXISTS (
       SELECT 1 FROM teacher_assignments ta
       WHERE ta.teacher_id = ? AND ta.class = s.class AND ta.section = s.section AND ta.is_class_teacher = 1
     )
     ORDER BY l.created_at DESC LIMIT 200`
  ).all(teacherId);
  res.json({ applications: rows.map((r) => present(r, null)) });
});

router.get('/teacher/leave/:id', sec.requireAuth, sec.requireRole('teacher'), (req, res) => {
  const row = db.prepare(
    `SELECT l.*, s.name AS student_name, s.registration_no, s.class, s.section, s.department
     FROM leave_applications l JOIN students s ON s.id = l.student_id WHERE l.id = ?`
  ).get(Number(req.params.id));
  if (!row || !data.isClassTeacherOfStudent(req.auth.subject.id, row.student_id)) {
    return bad(res, 'Leave application not found.', 404);
  }
  res.json({ application: present(row, null) });
});

/* Teacher: read the supporting document for an application they can see */
router.get('/teacher/leave/:id/attachment', sec.requireAuth, sec.requireRole('teacher'), (req, res) => {
  const row = db.prepare('SELECT * FROM leave_applications WHERE id = ?').get(Number(req.params.id));
  if (!row || !row.attachment_stored || !data.isClassTeacherOfStudent(req.auth.subject.id, row.student_id)) {
    return bad(res, 'No attachment found.', 404);
  }
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.sendFile(files.resolve(row.attachment_stored));
});

module.exports = router;
