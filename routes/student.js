'use strict';

/**
 * Student-only extras: academic ranking, My Teachers directory with a
 * separate Teacher Details view, and authorized profile-photo serving.
 * Mounted under /api (see server.js).
 */

const express = require('express');
const { db } = require('../db');
const sec = require('../lib/security');
const data = require('../lib/data');
const files = require('../lib/files');
const { computeRanking, rankCategoryCounts } = require('../lib/ranking');

const router = express.Router();
const bad = (res, message, status = 400) => res.status(status).json({ error: message });

function publicTeacherForStudent(t, subjects) {
  return {
    id: t.id,
    teacher_id: t.teacher_id,
    name: t.name,
    email: t.email,
    department: t.department,
    designation: t.designation || null,
    qualification: t.qualification || null,
    experience: t.experience || null,
    has_photo: Boolean(t.profile_photo),
    subjects: subjects || [],
    assignments: subjects || [],
  };
}

function teachersForStudent(student) {
  const rows = db.prepare(
    `SELECT t.*, ta.subject, ta.class, ta.section
     FROM teacher_assignments ta JOIN teachers t ON t.id = ta.teacher_id
     WHERE ta.class = ? AND ta.section = ? AND t.approval_status = 'approved'
     ORDER BY ta.subject, t.name`
  ).all(student.class, student.section);
  const byId = new Map();
  rows.forEach((r) => {
    if (!byId.has(r.id)) byId.set(r.id, { teacher: r, subjects: [] });
    byId.get(r.id).subjects.push({ subject: r.subject, class: r.class, section: r.section });
  });
  return [...byId.values()];
}

router.get('/student/ranking', sec.requireAuth, sec.requireRole('student'), (req, res) => {
  res.json({ ranking: computeRanking(req.auth.subject.id), categories: rankCategoryCounts() });
});

router.get('/student/teachers', sec.requireAuth, sec.requireRole('student'), (req, res) => {
  const student = req.auth.subject;
  const teachers = teachersForStudent(student).map(({ teacher, subjects }) => {
    const pub = publicTeacherForStudent(teacher, subjects);
    pub.mobile = teacher.mobile || null;
    return pub;
  });
  res.json({ teachers, class: student.class, section: student.section });
});

router.get('/student/teachers/:id', sec.requireAuth, sec.requireRole('student'), (req, res) => {
  const student = req.auth.subject;
  const found = teachersForStudent(student).find((x) => x.teacher.id === Number(req.params.id));
  if (!found) return bad(res, 'This teacher is not assigned to your class.', 404);
  const teacher = publicTeacherForStudent(found.teacher, found.subjects);
  // Students may contact the teacher through the in-app Messages feature.
  res.json({ teacher: { ...teacher, contact: 'messages' } });
});

function servePhoto(res, stored) {
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.sendFile(files.resolve(stored));
}

router.get('/photos/teachers/:id', sec.requireAuth, (req, res) => {
  const teacher = db.prepare('SELECT * FROM teachers WHERE id = ?').get(Number(req.params.id));
  if (!teacher || !teacher.profile_photo) return bad(res, 'No photo available.', 404);
  const role = req.auth.role;
  let allowed = role === 'admin' || (role === 'teacher' && req.auth.subject.id === teacher.id);
  if (!allowed && role === 'student') {
    allowed = teachersForStudent(req.auth.subject).some((x) => x.teacher.id === teacher.id);
  }
  if (!allowed) return bad(res, 'You do not have access to this photo.', 403);
  return servePhoto(res, teacher.profile_photo);
});

router.get('/photos/students/:id', sec.requireAuth, (req, res) => {
  const student = db.prepare('SELECT * FROM students WHERE id = ?').get(Number(req.params.id));
  if (!student || !student.profile_photo) return bad(res, 'No photo available.', 404);
  const role = req.auth.role;
  let allowed = role === 'admin' || (role === 'student' && req.auth.subject.id === student.id);
  if (!allowed && role === 'teacher') allowed = data.teacherCanAccessStudent(req.auth.subject.id, student.id);
  if (!allowed) return bad(res, 'You do not have access to this photo.', 403);
  return servePhoto(res, student.profile_photo);
});

module.exports = router;
