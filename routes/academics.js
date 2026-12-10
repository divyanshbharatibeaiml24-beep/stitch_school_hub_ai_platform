'use strict';

/**
 * Academic learning API — assignments, submissions, study materials and
 * chapter quizzes. Every permission is enforced here, never in the browser.
 */

const express = require('express');
const { db, iso } = require('../db');
const sec = require('../lib/security');
const data = require('../lib/data');
const files = require('../lib/files');
const ai = require('../lib/ai');

const router = express.Router();

const str = (value, max = 4000) => String(value == null ? '' : value).trim().slice(0, max);
const num = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : NaN;
};
const bad = (res, message, status = 400) => res.status(status).json({ error: message });
const SEMESTERS = ['Semester 1', 'Semester 2'];

/* ------------------------------------------------------------- utilities */

function linkedStudent(req) {
  return req.auth.role === 'student' ? req.auth.subject : null;
}

function teacherCanManage(teacherId, cls, section, subject) {
  return Boolean(
    db
      .prepare('SELECT 1 FROM teacher_assignments WHERE teacher_id = ? AND class = ? AND section = ? AND subject = ?')
      .get(teacherId, cls, section, subject)
  );
}

function teacherSubjectPairs(teacherId) {
  return db
    .prepare('SELECT class, section, subject FROM teacher_assignments WHERE teacher_id = ? ORDER BY class, section, subject')
    .all(teacherId);
}

function studentBucket(assignment, submission, now) {
  if (submission) {
    if (submission.status === 'evaluated') return 'evaluated';
    return 'submitted';
  }
  if (assignment.status === 'closed') return 'overdue';
  const due = new Date(assignment.due_at).getTime();
  if (Number.isFinite(due) && due < now) return 'overdue';
  if (Number.isFinite(due) && due - now <= 7 * 24 * 60 * 60 * 1000) return 'pending';
  return 'upcoming';
}

function assignmentFiles(assignmentId) {
  return db
    .prepare('SELECT id, original_name, mime, size, created_at FROM assignment_files WHERE assignment_id = ? ORDER BY id')
    .all(assignmentId);
}

function submissionFiles(submissionId) {
  return db
    .prepare('SELECT id, original_name, mime, size, created_at FROM submission_files WHERE submission_id = ? ORDER BY id')
    .all(submissionId);
}

function submissionFor(assignmentId, studentId) {
  if (!studentId) return null;
  const row = db
    .prepare('SELECT * FROM assignment_submissions WHERE assignment_id = ? AND student_id = ?')
    .get(assignmentId, studentId);
  if (!row) return null;
  return { ...row, files: submissionFiles(row.id) };
}

function serializeAssignment(row, { role, studentId, now, withFiles = true } = {}) {
  const submission = submissionFor(row.id, studentId);
  return {
    id: row.id,
    teacher_id: row.teacher_id,
    teacher_name: row.teacher_name || null,
    title: row.title,
    subject: row.subject,
    class: row.class,
    section: row.section,
    semester: row.semester,
    unit_no: row.unit_no,
    chapter: row.chapter,
    description: row.description,
    instructions: row.instructions,
    max_marks: row.max_marks,
    due_at: row.due_at,
    allowed_types: row.allowed_types,
    max_files: row.max_files,
    allow_late: Boolean(row.allow_late),
    allow_resubmit: Boolean(row.allow_resubmit),
    status: row.status,
    created_at: row.created_at,
    updated_at: row.updated_at,
    files: withFiles ? assignmentFiles(row.id) : [],
    submission: submission || null,
    is_late: submission ? submission.status === 'late' : false,
    bucket: role === 'student'
      ? studentBucket(row, submission, now)
      : undefined,
    submission_count: row.submission_count === undefined ? undefined : Number(row.submission_count),
  };
}

function canViewAssignment(req, row) {
  const role = req.auth.role;
  if (role === 'admin') return true;
  if (role === 'teacher') return row.teacher_id === req.auth.subject.id;
  const student = linkedStudent(req);
  if (!student) return false;
  if (row.class !== student.class || row.section !== student.section) return false;
  return row.status !== 'draft' || Boolean(submissionFor(row.id, student.id));
}

/* ---------------------------------------------------------- academic meta */

router.get('/academic/meta', sec.requireAuth, (req, res) => {
  const role = req.auth.role;
  const payload = { semesters: SEMESTERS, assignments: [], classes: [], subjects: [] };
  if (role === 'teacher') {
    payload.assignments = teacherSubjectPairs(req.auth.subject.id);
    payload.classes = [...new Set(payload.assignments.map((a) => `${a.class}|${a.section}`))].map((key) => {
      const [cls, section] = key.split('|');
      return { class: cls, section };
    });
  } else if (role === 'admin') {
    payload.classes = [{ class: 'Grade 9', section: 'A' }, { class: 'Grade 10', section: 'A' }];
  } else {
    const student = linkedStudent(req);
    if (student) {
      payload.classes = [{ class: student.class, section: student.section }];
      payload.subjects = db
        .prepare('SELECT DISTINCT subject FROM grades WHERE student_id = ? ORDER BY subject')
        .all(student.id)
        .map((r) => r.subject);
    }
  }
  payload.ai = ai.status();
  res.json(payload);
});

/* ----------------------------------------------------------- assignments */

router.get('/assignments', sec.requireAuth, (req, res) => {
  const role = req.auth.role;
  const now = Date.now();
  const student = linkedStudent(req);
  let rows;

  if (role === 'teacher') {
    rows = db
      .prepare(
        `SELECT a.*, t.name AS teacher_name,
           (SELECT COUNT(*) FROM assignment_submissions s WHERE s.assignment_id = a.id) AS submission_count
         FROM assignments a JOIN teachers t ON t.id = a.teacher_id
         WHERE a.teacher_id = ? ORDER BY a.due_at DESC`
      )
      .all(req.auth.subject.id);
  } else if (role === 'admin') {
    rows = db
      .prepare(
        `SELECT a.*, t.name AS teacher_name,
           (SELECT COUNT(*) FROM assignment_submissions s WHERE s.assignment_id = a.id) AS submission_count
         FROM assignments a JOIN teachers t ON t.id = a.teacher_id
         ORDER BY a.created_at DESC`
      )
      .all();
  } else {
    if (!student) return res.json({ assignments: [] });
    rows = db
      .prepare(
        `SELECT a.*, t.name AS teacher_name FROM assignments a
         JOIN teachers t ON t.id = a.teacher_id
         WHERE a.class = ? AND a.section = ? AND a.status IN ('published','closed')
         ORDER BY a.due_at`
      )
      .all(student.class, student.section);
  }

  const assignments = rows.map((row) =>
    serializeAssignment(row, { role, studentId: student ? student.id : null, now })
  );
  res.json({ assignments });
});

router.get('/assignments/:id', sec.requireAuth, (req, res) => {
  const row = db
    .prepare('SELECT a.*, t.name AS teacher_name FROM assignments a JOIN teachers t ON t.id = a.teacher_id WHERE a.id = ?')
    .get(Number(req.params.id));
  if (!row) return bad(res, 'Assignment not found.', 404);
  if (!canViewAssignment(req, row)) return bad(res, 'You do not have access to this assignment.', 403);
  const student = linkedStudent(req);
  res.json({
    assignment: serializeAssignment(row, {
      role: req.auth.role,
      studentId: student ? student.id : null,
      now: Date.now(),
    }),
  });
});

router.post('/assignments', sec.requireAuth, sec.requireRole('teacher'), files.array('files', 3), (req, res) => {
  const teacher = req.auth.subject;
  const title = str(req.body.title, 160);
  const subject = str(req.body.subject, 80);
  const cls = str(req.body.class, 40);
  const section = str(req.body.section, 4);
  const dueAt = str(req.body.due_at, 40);
  const maxMarks = num(req.body.max_marks || 10);
  const status = req.body.status === 'published' ? 'published' : 'draft';
  const allowed = str(req.body.allowed_types || 'pdf,jpg,jpeg,png', 60)
    .split(',').map((t) => t.trim().toLowerCase()).filter((t) => ['pdf', 'jpg', 'jpeg', 'png'].includes(t));

  if (title.length < 3) return bad(res, 'Give the assignment a title.');
  if (!teacherCanManage(teacher.id, cls, section, subject)) {
    return bad(res, 'You can only create assignments for your own classes and subjects.', 403);
  }
  if (!dueAt || Number.isNaN(new Date(dueAt).getTime())) return bad(res, 'Choose a valid submission deadline.');
  if (!Number.isFinite(maxMarks) || maxMarks < 1 || maxMarks > 1000) return bad(res, 'Maximum marks must be between 1 and 1000.');
  if (!allowed.length) return bad(res, 'Choose at least one allowed file type.');

  const saved = [];
  try {
    (req.files || []).forEach((file) => {
      saved.push(files.save(file.buffer, file.originalname, 'assignments'));
    });
  } catch (error) {
    saved.forEach((f) => files.remove(f.stored_name));
    return bad(res, error.message);
  }

  const now = iso();
  const result = db
    .prepare(
      `INSERT INTO assignments (teacher_id, title, subject, class, section, semester, unit_no, chapter,
         description, instructions, max_marks, due_at, allowed_types, max_files, allow_late, allow_resubmit,
         status, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
    )
    .run(
      teacher.id, title, subject, cls, section, str(req.body.semester, 40) || 'Semester 2',
      Number(req.body.unit_no) || null, str(req.body.chapter, 160) || null,
      str(req.body.description, 4000) || null, str(req.body.instructions, 4000) || null,
      Math.round(maxMarks), new Date(dueAt).toISOString(), allowed.join(','),
      Math.min(5, Math.max(1, Number(req.body.max_files) || 3)),
      req.body.allow_late === '1' || req.body.allow_late === true ? 1 : 0,
      req.body.allow_resubmit === '0' || req.body.allow_resubmit === false ? 0 : 1,
      status, now, now
    );
  const assignmentId = Number(result.lastInsertRowid);
  const insFile = db.prepare(
    'INSERT INTO assignment_files (assignment_id, original_name, stored_name, mime, size, created_at) VALUES (?,?,?,?,?,?)'
  );
  saved.forEach((f) => insFile.run(assignmentId, f.original_name, f.stored_name, f.mime, f.size, now));

  sec.audit(req, 'assignment.created', 'assignment', assignmentId, `${title} · ${cls} ${section} · ${subject}`);
  const row = db.prepare('SELECT a.*, t.name AS teacher_name FROM assignments a JOIN teachers t ON t.id = a.teacher_id WHERE a.id = ?').get(assignmentId);
  res.status(201).json({ assignment: serializeAssignment(row, { role: 'teacher', now: Date.now() }) });
});

router.put('/assignments/:id', sec.requireAuth, sec.requireRole('teacher'), files.array('files', 3), (req, res) => {
  const row = db.prepare('SELECT * FROM assignments WHERE id = ?').get(Number(req.params.id));
  if (!row) return bad(res, 'Assignment not found.', 404);
  if (row.teacher_id !== req.auth.subject.id) return bad(res, 'You can only edit your own assignments.', 403);

  const updates = [];
  const values = [];
  const set = (column, value) => { updates.push(`${column} = ?`); values.push(value); };

  if (req.body.title !== undefined) {
    const title = str(req.body.title, 160);
    if (title.length < 3) return bad(res, 'Give the assignment a title.');
    set('title', title);
  }
  ['description', 'instructions', 'chapter'].forEach((field) => {
    if (req.body[field] !== undefined) set(field, str(req.body[field], 4000) || null);
  });
  if (req.body.unit_no !== undefined) set('unit_no', Number(req.body.unit_no) || null);
  if (req.body.semester !== undefined) set('semester', str(req.body.semester, 40));
  if (req.body.max_marks !== undefined) {
    const maxMarks = num(req.body.max_marks);
    if (!Number.isFinite(maxMarks) || maxMarks < 1 || maxMarks > 1000) return bad(res, 'Maximum marks must be between 1 and 1000.');
    set('max_marks', Math.round(maxMarks));
  }
  if (req.body.due_at !== undefined) {
    const dueAt = str(req.body.due_at, 40);
    if (!dueAt || Number.isNaN(new Date(dueAt).getTime())) return bad(res, 'Choose a valid submission deadline.');
    set('due_at', new Date(dueAt).toISOString());
  }
  if (req.body.status !== undefined) {
    const status = String(req.body.status);
    if (!['draft', 'published', 'closed'].includes(status)) return bad(res, 'Unknown assignment status.');
    set('status', status);
  }
  if (req.body.allow_late !== undefined) set('allow_late', req.body.allow_late === '1' || req.body.allow_late === true ? 1 : 0);
  if (req.body.allow_resubmit !== undefined) set('allow_resubmit', req.body.allow_resubmit === '0' ? 0 : 1);

  const saved = [];
  try {
    (req.files || []).forEach((file) => saved.push(files.save(file.buffer, file.originalname, 'assignments')));
  } catch (error) {
    saved.forEach((f) => files.remove(f.stored_name));
    return bad(res, error.message);
  }

  if (updates.length) {
    set('updated_at', iso());
    values.push(row.id);
    db.prepare(`UPDATE assignments SET ${updates.join(', ')} WHERE id = ?`).run(...values);
  }
  const now = iso();
  const insFile = db.prepare(
    'INSERT INTO assignment_files (assignment_id, original_name, stored_name, mime, size, created_at) VALUES (?,?,?,?,?,?)'
  );
  saved.forEach((f) => insFile.run(row.id, f.original_name, f.stored_name, f.mime, f.size, now));

  sec.audit(req, 'assignment.updated', 'assignment', row.id, updates.map((u) => u.split(' ')[0]).join(', ') || 'attachment added');
  const updated = db.prepare('SELECT a.*, t.name AS teacher_name FROM assignments a JOIN teachers t ON t.id = a.teacher_id WHERE a.id = ?').get(row.id);
  res.json({ assignment: serializeAssignment(updated, { role: 'teacher', now: Date.now() }) });
});

router.delete('/assignment-files/:id', sec.requireAuth, sec.requireRole('teacher', 'admin'), (req, res) => {
  const file = db.prepare('SELECT * FROM assignment_files WHERE id = ?').get(Number(req.params.id));
  if (!file) return bad(res, 'Attachment not found.', 404);
  const assignment = db.prepare('SELECT * FROM assignments WHERE id = ?').get(file.assignment_id);
  if (req.auth.role === 'teacher' && (!assignment || assignment.teacher_id !== req.auth.subject.id)) {
    return bad(res, 'You can only manage your own assignments.', 403);
  }
  db.prepare('DELETE FROM assignment_files WHERE id = ?').run(file.id);
  files.remove(file.stored_name);
  res.json({ ok: true });
});

/* ------------------------------------------------------------- downloads */

function sendStored(res, stored, originalName, mime, inline) {
  res.setHeader('Content-Type', mime || 'application/octet-stream');
  res.setHeader(
    'Content-Disposition',
    `${inline ? 'inline' : 'attachment'}; filename="${encodeURIComponent(originalName)}"; filename*=UTF-8''${encodeURIComponent(originalName)}`
  );
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  return res.sendFile(files.resolve(stored));
}

router.get('/assignment-files/:id', sec.requireAuth, (req, res) => {
  const file = db.prepare('SELECT * FROM assignment_files WHERE id = ?').get(Number(req.params.id));
  if (!file) return bad(res, 'Attachment not found.', 404);
  const assignment = db
    .prepare('SELECT a.*, t.name AS teacher_name FROM assignments a JOIN teachers t ON t.id = a.teacher_id WHERE a.id = ?')
    .get(file.assignment_id);
  if (!assignment || !canViewAssignment(req, assignment)) {
    return bad(res, 'You do not have access to this file.', 403);
  }
  return sendStored(res, file.stored_name, file.original_name, file.mime, req.query.inline === '1');
});

router.get('/submission-files/:id', sec.requireAuth, (req, res) => {
  const file = db.prepare('SELECT * FROM submission_files WHERE id = ?').get(Number(req.params.id));
  if (!file) return bad(res, 'File not found.', 404);
  const submission = db.prepare('SELECT * FROM assignment_submissions WHERE id = ?').get(file.submission_id);
  const assignment = submission
    ? db.prepare('SELECT * FROM assignments WHERE id = ?').get(submission.assignment_id)
    : null;
  if (!submission || !assignment) return bad(res, 'File not found.', 404);

  const role = req.auth.role;
  let allowed = false;
  if (role === 'admin') allowed = true;
  else if (role === 'teacher') allowed = assignment.teacher_id === req.auth.subject.id;
  else {
    const student = linkedStudent(req);
    allowed = Boolean(student && submission.student_id === student.id && role === 'student');
  }
  if (!allowed) return bad(res, 'You do not have access to this file.', 403);
  return sendStored(res, file.stored_name, file.original_name, file.mime, req.query.inline === '1');
});

/* -------------------------------------------------------- submissions */

router.post('/assignments/:id/submit', sec.requireAuth, sec.requireRole('student'), files.array('files', 5), (req, res) => {
  const student = req.auth.subject;
  const assignment = db.prepare('SELECT * FROM assignments WHERE id = ?').get(Number(req.params.id));
  if (!assignment) return bad(res, 'Assignment not found.', 404);
  if (assignment.class !== student.class || assignment.section !== student.section) {
    return bad(res, 'This assignment is not for your class.', 403);
  }
  if (assignment.status !== 'published') return bad(res, 'This assignment is no longer accepting submissions.', 409);

  const existing = db
    .prepare('SELECT * FROM assignment_submissions WHERE assignment_id = ? AND student_id = ?')
    .get(assignment.id, student.id);
  if (existing && !assignment.allow_resubmit) {
    return bad(res, 'You have already submitted this assignment and resubmission is not allowed.', 409);
  }

  const now = Date.now();
  const isLate = new Date(assignment.due_at).getTime() < now;
  if (isLate && !assignment.allow_late) {
    return bad(res, 'The deadline has passed. Late submissions are not allowed for this assignment.', 403);
  }

  const uploaded = req.files || [];
  if (!uploaded.length) return bad(res, 'Attach at least one PDF or photo of your work.');

  const allowed = assignment.allowed_types.split(',').map((t) => t.trim().toLowerCase());
  const saved = [];
  try {
    uploaded.forEach((file) => {
      const detected = files.sniff(file.buffer);
      if (!detected || !allowed.includes(detected.ext)) {
        throw Object.assign(new Error(`Upload only ${allowed.map((t) => t.toUpperCase()).join(', ')} files for this assignment.`), { status: 400 });
      }
      saved.push(files.save(file.buffer, file.originalname, 'submissions'));
    });
  } catch (error) {
    saved.forEach((f) => files.remove(f.stored_name));
    return bad(res, error.message);
  }

  const timestamp = iso();
  let submissionId;
  db.exec('BEGIN');
  try {
    if (existing) {
      submissionFiles(existing.id).forEach((f) => files.remove(f.stored_name));
      db.prepare('DELETE FROM submission_files WHERE submission_id = ?').run(existing.id);
      db.prepare(
        `UPDATE assignment_submissions SET description = ?, status = ?, marks = NULL, feedback = NULL,
           submitted_at = ?, evaluated_at = NULL, evaluated_by = NULL WHERE id = ?`
      ).run(str(req.body.description, 2000) || null, isLate ? 'late' : 'submitted', timestamp, existing.id);
      submissionId = existing.id;
    } else {
      const result = db
        .prepare(
          'INSERT INTO assignment_submissions (assignment_id, student_id, description, status, submitted_at) VALUES (?,?,?,?,?)'
        )
        .run(assignment.id, student.id, str(req.body.description, 2000) || null, isLate ? 'late' : 'submitted', timestamp);
      submissionId = Number(result.lastInsertRowid);
    }
    const insFile = db.prepare(
      'INSERT INTO submission_files (submission_id, original_name, stored_name, mime, size, created_at) VALUES (?,?,?,?,?,?)'
    );
    saved.forEach((f) => insFile.run(submissionId, f.original_name, f.stored_name, f.mime, f.size, timestamp));
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    saved.forEach((f) => files.remove(f.stored_name));
    throw error;
  }

  sec.audit(req, 'assignment.submitted', 'assignment', assignment.id, `${assignment.title}${isLate ? ' (late)' : ''}`);
  const submission = db.prepare('SELECT * FROM assignment_submissions WHERE id = ?').get(submissionId);
  res.status(201).json({ ok: true, submission: { ...submission, files: submissionFiles(submissionId) } });
});

router.get('/assignments/:id/submissions', sec.requireAuth, sec.requireRole('teacher', 'admin'), (req, res) => {
  const assignment = db.prepare('SELECT * FROM assignments WHERE id = ?').get(Number(req.params.id));
  if (!assignment) return bad(res, 'Assignment not found.', 404);
  if (req.auth.role === 'teacher' && assignment.teacher_id !== req.auth.subject.id) {
    return bad(res, 'You can only view submissions for your own assignments.', 403);
  }
  const rows = db
    .prepare(
      `SELECT s.*, st.name AS student_name, st.registration_no, st.class, st.section
       FROM assignment_submissions s JOIN students st ON st.id = s.student_id
       WHERE s.assignment_id = ? ORDER BY s.submitted_at DESC`
    )
    .all(assignment.id);
  res.json({
    assignment: { id: assignment.id, title: assignment.title, max_marks: assignment.max_marks, due_at: assignment.due_at },
    submissions: rows.map((row) => ({ ...row, files: submissionFiles(row.id) })),
  });
});

router.post('/submissions/:id/evaluate', sec.requireAuth, sec.requireRole('teacher'), (req, res) => {
  const submission = db.prepare('SELECT * FROM assignment_submissions WHERE id = ?').get(Number(req.params.id));
  if (!submission) return bad(res, 'Submission not found.', 404);
  const assignment = db.prepare('SELECT * FROM assignments WHERE id = ?').get(submission.assignment_id);
  if (!assignment || assignment.teacher_id !== req.auth.subject.id) {
    return bad(res, 'You can only evaluate submissions for your own assignments.', 403);
  }

  const status = req.body.status === 'resubmission_requested' ? 'resubmission_requested' : 'evaluated';
  const feedback = str(req.body.feedback, 2000) || null;
  let marks = null;
  if (status === 'evaluated') {
    marks = num(req.body.marks);
    if (!Number.isFinite(marks) || marks < 0 || marks > assignment.max_marks) {
      return bad(res, `Enter marks between 0 and ${assignment.max_marks}.`);
    }
  }

  db.prepare(
    'UPDATE assignment_submissions SET status = ?, marks = ?, feedback = ?, evaluated_at = ?, evaluated_by = ? WHERE id = ?'
  ).run(status, marks, feedback, iso(), req.auth.subject.id, submission.id);

  sec.audit(req, 'assignment.evaluated', 'submission', submission.id, `${assignment.title}: ${status}`);
  const updated = db.prepare('SELECT * FROM assignment_submissions WHERE id = ?').get(submission.id);
  res.json({ submission: { ...updated, files: submissionFiles(updated.id) } });
});

/* ------------------------------------------------------- study materials */

function materialVisibility(req) {
  const role = req.auth.role;
  if (role === 'admin') {
    return db
      .prepare('SELECT m.*, t.name AS teacher_name, (mc.content IS NOT NULL) AS has_text FROM study_materials m LEFT JOIN teachers t ON t.id = m.teacher_id LEFT JOIN material_content mc ON mc.material_id = m.id ORDER BY m.created_at DESC')
      .all();
  }
  if (role === 'teacher') {
    return db
      .prepare(
        `SELECT m.*, t.name AS teacher_name, (mc.content IS NOT NULL) AS has_text FROM study_materials m
         LEFT JOIN teachers t ON t.id = m.teacher_id
         LEFT JOIN material_content mc ON mc.material_id = m.id
         WHERE m.teacher_id = ? ORDER BY m.created_at DESC`
      )
      .all(req.auth.subject.id);
  }
  const student = linkedStudent(req);
  if (!student) return [];
  return db
    .prepare(
      `SELECT m.*, t.name AS teacher_name, (mc.content IS NOT NULL) AS has_text FROM study_materials m
       LEFT JOIN teachers t ON t.id = m.teacher_id
       LEFT JOIN material_content mc ON mc.material_id = m.id
       WHERE m.status = 'published' AND m.class = ?
         AND (m.section IS NULL OR m.section = ?)
       ORDER BY m.subject, m.unit_no, m.chapter_no, m.created_at DESC`
    )
    .all(student.class, student.section);
}

function serializeMaterial(row, { includeStatus = false } = {}) {
  return {
    id: row.id,
    title: row.title,
    subject: row.subject,
    class: row.class,
    section: row.section,
    department: row.department,
    semester: row.semester,
    unit_no: row.unit_no,
    chapter_no: row.chapter_no,
    chapter_name: row.chapter_name,
    description: row.description,
    original_name: row.original_name,
    mime: row.mime,
    size: row.size,
    downloads: row.downloads,
    teacher_name: row.teacher_name || null,
    created_at: row.created_at,
    has_text: Boolean(row.has_text),
    ...(includeStatus ? { status: row.status } : {}),
  };
}

router.get('/materials', sec.requireAuth, (req, res) => {
  const rows = materialVisibility(req);
  const materials = rows.map((row) =>
    serializeMaterial(row, { includeStatus: req.auth.role !== 'student' })
  );
  const quizzes = quizzesVisibleTo(req).map((q) => ({
    id: q.id,
    title: q.title,
    subject: q.subject,
    chapter_no: q.chapter_no,
    chapter_name: q.chapter_name,
    material_id: q.material_id,
    status: q.status,
    approval_status: q.approval_status,
    total_questions: q.total_questions,
    attempt: q.attempt || null,
  }));
  res.json({ materials, quizzes });
});

router.post('/materials', sec.requireAuth, sec.requireRole('teacher'), files.single('file'), async (req, res, next) => {
  try {
    const teacher = req.auth.subject;
    const title = str(req.body.title, 160);
    const subject = str(req.body.subject, 80);
    const cls = str(req.body.class, 40);
    const section = str(req.body.section, 4) || null;

    if (title.length < 3) return bad(res, 'Give the study material a title.');
    if (!teacherCanManage(teacher.id, cls, section || '', subject) && !(section === null && teacherSubjectPairs(teacher.id).some((p) => p.class === cls && p.subject === subject))) {
      return bad(res, 'You can only upload material for your own classes and subjects.', 403);
    }
    if (!req.file) return bad(res, 'Attach the chapter PDF.');

    let stored;
    try {
      stored = files.save(req.file.buffer, req.file.originalname, 'materials');
    } catch (error) {
      return bad(res, error.message);
    }

    let text = '';
    try {
      text = await files.extractPdfText(req.file.buffer);
    } catch (_) {
      text = '';
    }

    const now = iso();
    const result = db
      .prepare(
        `INSERT INTO study_materials (teacher_id, title, subject, class, section, department, semester,
           unit_no, chapter_no, chapter_name, description, original_name, stored_name, mime, size,
           status, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
      )
      .run(
        teacher.id, title, subject, cls, section, teacher.department, str(req.body.semester, 40) || 'Semester 2',
        Number(req.body.unit_no) || null, Number(req.body.chapter_no) || null,
        str(req.body.chapter_name, 160) || null, str(req.body.description, 2000) || null,
        stored.original_name, stored.stored_name, stored.mime, stored.size,
        req.body.status === 'published' ? 'published' : 'draft', now, now
      );
    const materialId = Number(result.lastInsertRowid);
    db.prepare(
      'INSERT INTO material_content (material_id, content, status, extracted_at) VALUES (?,?,?,?)'
    ).run(materialId, text || null, text ? 'extracted' : 'failed', now);

    sec.audit(req, 'material.uploaded', 'material', materialId, `${title} · ${cls} ${section || ''}`);
    const row = db
      .prepare('SELECT m.*, t.name AS teacher_name, (mc.content IS NOT NULL) AS has_text FROM study_materials m LEFT JOIN teachers t ON t.id = m.teacher_id LEFT JOIN material_content mc ON mc.material_id = m.id WHERE m.id = ?')
      .get(materialId);
    res.status(201).json({ material: serializeMaterial(row, { includeStatus: true }) });
  } catch (error) {
    next(error);
  }
});

router.put('/materials/:id', sec.requireAuth, sec.requireRole('teacher'), files.single('file'), async (req, res, next) => {
  try {
    const material = db.prepare('SELECT * FROM study_materials WHERE id = ?').get(Number(req.params.id));
    if (!material) return bad(res, 'Study material not found.', 404);
    if (material.teacher_id !== req.auth.subject.id) return bad(res, 'You can only manage your own materials.', 403);

    const updates = [];
    const values = [];
    const set = (column, value) => { updates.push(`${column} = ?`); values.push(value); };

    ['title', 'description', 'chapter_name', 'semester'].forEach((field) => {
      if (req.body[field] !== undefined) set(field, str(req.body[field], 2000) || null);
    });
    if (req.body.title !== undefined && str(req.body.title, 160).length < 3) return bad(res, 'Give the study material a title.');
    if (req.body.unit_no !== undefined) set('unit_no', Number(req.body.unit_no) || null);
    if (req.body.chapter_no !== undefined) set('chapter_no', Number(req.body.chapter_no) || null);
    if (req.body.status !== undefined) {
      if (!['draft', 'published'].includes(req.body.status)) return bad(res, 'Unknown material status.');
      set('status', req.body.status);
    }

    if (req.file) {
      let stored;
      try {
        stored = files.save(req.file.buffer, req.file.originalname, 'materials');
      } catch (error) {
        return bad(res, error.message);
      }
      let text = '';
      try { text = await files.extractPdfText(req.file.buffer); } catch (_) { text = ''; }
      files.remove(material.stored_name);
      ['original_name', 'stored_name', 'mime', 'size'].forEach((k) => set(k, stored[k]));
      db.prepare('INSERT OR REPLACE INTO material_content (material_id, content, status, extracted_at) VALUES (?,?,?,?)').run(
        material.id, text || null, text ? 'extracted' : 'failed', iso()
      );
    }

    if (!updates.length) return bad(res, 'No changes were provided.');
    set('updated_at', iso());
    values.push(material.id);
    db.prepare(`UPDATE study_materials SET ${updates.join(', ')} WHERE id = ?`).run(...values);

    sec.audit(req, 'material.updated', 'material', material.id, updates.map((u) => u.split(' ')[0]).join(', '));
    const row = db
      .prepare('SELECT m.*, t.name AS teacher_name, (mc.content IS NOT NULL) AS has_text FROM study_materials m LEFT JOIN teachers t ON t.id = m.teacher_id LEFT JOIN material_content mc ON mc.material_id = m.id WHERE m.id = ?')
      .get(material.id);
    res.json({ material: serializeMaterial(row, { includeStatus: true }) });
  } catch (error) {
    next(error);
  }
});

router.delete('/materials/:id', sec.requireAuth, sec.requireRole('teacher', 'admin'), (req, res) => {
  const material = db.prepare('SELECT * FROM study_materials WHERE id = ?').get(Number(req.params.id));
  if (!material) return bad(res, 'Study material not found.', 404);
  if (req.auth.role === 'teacher' && material.teacher_id !== req.auth.subject.id) {
    return bad(res, 'You can only manage your own materials.', 403);
  }
  files.remove(material.stored_name);
  db.prepare('DELETE FROM study_materials WHERE id = ?').run(material.id);
  sec.audit(req, 'material.deleted', 'material', material.id, material.title);
  res.json({ ok: true });
});

function canAccessMaterial(req, material) {
  if (req.auth.role === 'admin') return true;
  if (req.auth.role === 'teacher') return material.teacher_id === req.auth.subject.id;
  const student = linkedStudent(req);
  if (!student) return false;
  return material.status === 'published'
    && material.class === student.class
    && (!material.section || material.section === student.section);
}

router.get('/materials/:id/download', sec.requireAuth, (req, res) => {
  const material = db.prepare('SELECT * FROM study_materials WHERE id = ?').get(Number(req.params.id));
  if (!material) return bad(res, 'Study material not found.', 404);
  if (!canAccessMaterial(req, material)) return bad(res, 'You do not have access to this material.', 403);
  if (req.auth.role === 'student') {
    db.prepare('UPDATE study_materials SET downloads = downloads + 1 WHERE id = ?').run(material.id);
  }
  return sendStored(res, material.stored_name, material.original_name, material.mime, req.query.inline === '1');
});

/* ------------------------------------------------------------- quizzes */

function quizzesVisibleTo(req) {
  const role = req.auth.role;
  if (role === 'admin') {
    return db
      .prepare(
        `SELECT q.*, t.name AS teacher_name,
           (SELECT COUNT(*) FROM quiz_attempts a WHERE a.quiz_id = q.id) AS attempt_count
         FROM quizzes q LEFT JOIN teachers t ON t.id = q.teacher_id ORDER BY q.created_at DESC`
      )
      .all();
  }
  if (role === 'teacher') {
    return db
      .prepare(
        `SELECT q.*, t.name AS teacher_name,
           (SELECT COUNT(*) FROM quiz_attempts a WHERE a.quiz_id = q.id) AS attempt_count,
           (SELECT ROUND(AVG(a.percentage), 1) FROM quiz_attempts a WHERE a.quiz_id = q.id) AS average
         FROM quizzes q LEFT JOIN teachers t ON t.id = q.teacher_id
         WHERE q.teacher_id = ? ORDER BY q.created_at DESC`
      )
      .all(req.auth.subject.id);
  }
  const student = linkedStudent(req);
  if (!student) return [];
  return db
    .prepare(
      `SELECT q.*, t.name AS teacher_name,
         (SELECT COUNT(*) FROM quiz_attempts a WHERE a.quiz_id = q.id AND a.student_id = ?) AS attempted,
         (SELECT a.score FROM quiz_attempts a WHERE a.quiz_id = q.id AND a.student_id = ?) AS attempt_score,
         (SELECT a.percentage FROM quiz_attempts a WHERE a.quiz_id = q.id AND a.student_id = ?) AS attempt_percentage,
         (SELECT a.submitted_at FROM quiz_attempts a WHERE a.quiz_id = q.id AND a.student_id = ?) AS attempted_at
       FROM quizzes q LEFT JOIN teachers t ON t.id = q.teacher_id
       WHERE q.class = ? AND (q.section IS NULL OR q.section = ?)
         AND q.status = 'published' AND q.approval_status = 'approved'
       ORDER BY q.created_at DESC`
    )
    .all(student.id, student.id, student.id, student.id, student.class, student.section)
    .map((q) => ({ ...q, attempted: Boolean(q.attempted) }));
}

function quizAccess(req, quiz) {
  if (req.auth.role === 'admin') return true;
  if (req.auth.role === 'teacher') return quiz.teacher_id === req.auth.subject.id;
  const student = linkedStudent(req);
  return Boolean(
    student &&
    quiz.class === student.class &&
    (!quiz.section || quiz.section === student.section) &&
    quiz.status === 'published' &&
    quiz.approval_status === 'approved'
  );
}

function questionsFor(quizId) {
  return db.prepare('SELECT * FROM quiz_questions WHERE quiz_id = ? ORDER BY position').all(quizId);
}

function publicQuestion(q) {
  return {
    id: q.id,
    position: q.position,
    question: q.question,
    options: [
      { key: 'A', text: q.option_a },
      { key: 'B', text: q.option_b },
      { key: 'C', text: q.option_c },
      { key: 'D', text: q.option_d },
    ],
  };
}

router.get('/quizzes', sec.requireAuth, (req, res) => {
  const quizzes = quizzesVisibleTo(req);
  res.json({ quizzes });
});

router.get('/quizzes/:id', sec.requireAuth, (req, res) => {
  const quiz = db
    .prepare('SELECT q.*, t.name AS teacher_name FROM quizzes q LEFT JOIN teachers t ON t.id = q.teacher_id WHERE q.id = ?')
    .get(Number(req.params.id));
  if (!quiz) return bad(res, 'Quiz not found.', 404);
  if (!quizAccess(req, quiz)) return bad(res, 'You do not have access to this quiz.', 403);

  const questions = questionsFor(quiz.id);
  const isManager = req.auth.role === 'teacher' || req.auth.role === 'admin';
  if (isManager) {
    return res.json({
      quiz,
      questions: questions.map((q) => ({
        ...q,
        options: [q.option_a, q.option_b, q.option_c, q.option_d],
      })),
    });
  }

  const student = linkedStudent(req);
  const attempt = student
    ? db.prepare('SELECT * FROM quiz_attempts WHERE quiz_id = ? AND student_id = ?').get(quiz.id, student.id)
    : null;
  const payload = {
    quiz: { ...quiz, questions: questions.length },
    // Never include the answer key before the student has submitted.
    questions: attempt ? [] : questions.map(publicQuestion),
    attempt: attempt || null,
  };
  if (attempt) {
    const responses = db
      .prepare('SELECT question_id, selected, is_correct FROM quiz_responses WHERE attempt_id = ?')
      .all(attempt.id);
    const byId = new Map(responses.map((r) => [r.question_id, r]));
    payload.review = questions.map((q) => ({
      ...publicQuestion(q),
      correct: q.correct,
      explanation: q.explanation,
      selected: byId.get(q.id) ? byId.get(q.id).selected : null,
      is_correct: Boolean(byId.get(q.id) && byId.get(q.id).is_correct),
    }));
  }
  res.json(payload);
});

router.post('/materials/:id/generate-quiz', sec.requireAuth, sec.requireRole('teacher'), async (req, res, next) => {
  try {
    const material = db.prepare('SELECT * FROM study_materials WHERE id = ?').get(Number(req.params.id));
    if (!material) return bad(res, 'Study material not found.', 404);
    if (material.teacher_id !== req.auth.subject.id) {
      return bad(res, 'You can only generate quizzes from your own materials.', 403);
    }
    const content = db.prepare('SELECT content, status FROM material_content WHERE material_id = ?').get(material.id);
    if (!content || !content.content || content.content.length < 80) {
      return bad(res, 'No readable text was found in this PDF, so a chapter quiz cannot be generated.', 409);
    }

    const questions = await ai.generateQuiz({ material, text: content.content });
    const now = iso();
    db.exec('BEGIN');
    try {
      // Replace any unapproved draft quiz for the same material.
      const drafts = db
        .prepare("SELECT id FROM quizzes WHERE material_id = ? AND approval_status = 'pending'")
        .all(material.id);
      drafts.forEach((d) => db.prepare('DELETE FROM quizzes WHERE id = ?').run(d.id));

      const result = db
        .prepare(
          `INSERT INTO quizzes (material_id, teacher_id, subject, class, section, chapter_no, chapter_name,
             title, total_questions, max_score, approval_status, status, created_at, updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,'pending','draft',?,?)`
        )
        .run(
          material.id, req.auth.subject.id, material.subject, material.class, material.section,
          material.chapter_no, material.chapter_name,
          `Chapter quiz · ${material.chapter_name || material.title}`,
          questions.length, questions.length, now, now
        );
      const quizId = Number(result.lastInsertRowid);
      const insQuestion = db.prepare(
        `INSERT INTO quiz_questions (quiz_id, position, question, option_a, option_b, option_c, option_d,
           correct, explanation, difficulty) VALUES (?,?,?,?,?,?,?,?,?,?)`
      );
      questions.forEach((q, i) => {
        insQuestion.run(quizId, i + 1, q.question, q.options[0], q.options[1], q.options[2], q.options[3], q.correct, q.explanation, q.difficulty);
      });
      db.exec('COMMIT');
      sec.audit(req, 'quiz.generated', 'quiz', quizId, `${questions.length} questions · ${material.title}`);
      const quiz = db.prepare('SELECT * FROM quizzes WHERE id = ?').get(quizId);
      res.status(201).json({ quiz, questions: questionsFor(quizId) });
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  } catch (error) {
    next(error);
  }
});

router.post('/quizzes/:id/approve', sec.requireAuth, sec.requireRole('teacher'), (req, res) => {
  const quiz = db.prepare('SELECT * FROM quizzes WHERE id = ?').get(Number(req.params.id));
  if (!quiz) return bad(res, 'Quiz not found.', 404);
  if (quiz.teacher_id !== req.auth.subject.id) return bad(res, 'You can only approve your own quizzes.', 403);
  const count = db.prepare('SELECT COUNT(*) AS c FROM quiz_questions WHERE quiz_id = ?').get(quiz.id).c;
  if (Number(count) !== 10) return bad(res, 'A quiz must have exactly 10 questions before it can be approved.', 409);
  db.prepare("UPDATE quizzes SET approval_status = 'approved', updated_at = ? WHERE id = ?").run(iso(), quiz.id);
  sec.audit(req, 'quiz.approved', 'quiz', quiz.id, quiz.title);
  res.json({ quiz: db.prepare('SELECT * FROM quizzes WHERE id = ?').get(quiz.id) });
});

router.post('/quizzes/:id/publish', sec.requireAuth, sec.requireRole('teacher'), (req, res) => {
  const quiz = db.prepare('SELECT * FROM quizzes WHERE id = ?').get(Number(req.params.id));
  if (!quiz) return bad(res, 'Quiz not found.', 404);
  if (quiz.teacher_id !== req.auth.subject.id) return bad(res, 'You can only publish your own quizzes.', 403);
  if (quiz.approval_status !== 'approved') return bad(res, 'Approve the quiz before publishing it to students.', 409);
  db.prepare("UPDATE quizzes SET status = 'published', updated_at = ? WHERE id = ?").run(iso(), quiz.id);
  sec.audit(req, 'quiz.published', 'quiz', quiz.id, quiz.title);
  res.json({ quiz: db.prepare('SELECT * FROM quizzes WHERE id = ?').get(quiz.id) });
});

router.post('/quizzes/:id/attempts', sec.requireAuth, sec.requireRole('student'), (req, res) => {
  const quiz = db
    .prepare('SELECT q.*, t.name AS teacher_name FROM quizzes q LEFT JOIN teachers t ON t.id = q.teacher_id WHERE q.id = ?')
    .get(Number(req.params.id));
  if (!quiz) return bad(res, 'Quiz not found.', 404);
  const student = req.auth.subject;
  if (!quizAccess(req, quiz)) return bad(res, 'This quiz is not available to you.', 403);

  const existing = db.prepare('SELECT id FROM quiz_attempts WHERE quiz_id = ? AND student_id = ?').get(quiz.id, student.id);
  if (existing) return bad(res, 'You have already attempted this quiz.', 409);

  const questions = questionsFor(quiz.id);
  if (questions.length !== 10) return bad(res, 'This quiz is not ready yet.', 409);

  const answers = req.body.answers && typeof req.body.answers === 'object' ? req.body.answers : {};
  let correct = 0;
  let unanswered = 0;
  const rows = questions.map((q) => {
    const selected = ['A', 'B', 'C', 'D'].includes(String(answers[q.id] || answers[String(q.id)] || '').toUpperCase())
      ? String(answers[q.id] || answers[String(q.id)]).toUpperCase()
      : null;
    if (!selected) unanswered += 1;
    const isCorrect = selected === q.correct;
    if (isCorrect) correct += 1;
    return { question: q, selected, isCorrect };
  });
  const incorrect = questions.length - correct - unanswered;
  const percentage = Math.round((correct / questions.length) * 1000) / 10;
  const now = iso();

  db.exec('BEGIN');
  try {
    const result = db
      .prepare(
        `INSERT INTO quiz_attempts (quiz_id, student_id, score, correct_count, incorrect_count, unanswered_count,
           percentage, status, started_at, submitted_at) VALUES (?,?,?,?,?,?,?, 'completed', ?, ?)`
      )
      .run(quiz.id, student.id, correct, correct, incorrect, unanswered, percentage, now, now);
    const attemptId = Number(result.lastInsertRowid);
    const insResponse = db.prepare(
      'INSERT INTO quiz_responses (attempt_id, question_id, selected, is_correct) VALUES (?,?,?,?)'
    );
    rows.forEach((r) => insResponse.run(attemptId, r.question.id, r.selected, r.isCorrect ? 1 : 0));
    db.exec('COMMIT');
    sec.audit(req, 'quiz.attempted', 'quiz', quiz.id, `Score ${correct}/${questions.length}`);

    res.status(201).json({
      attempt: {
        id: attemptId,
        quiz_id: quiz.id,
        score: correct,
        max_score: questions.length,
        correct_count: correct,
        incorrect_count: incorrect,
        unanswered_count: unanswered,
        percentage,
        submitted_at: now,
      },
      review: rows.map((r) => ({
        ...publicQuestion(r.question),
        correct: r.question.correct,
        explanation: r.question.explanation,
        selected: r.selected,
        is_correct: r.isCorrect,
      })),
    });
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
});

router.get('/quizzes/:id/results', sec.requireAuth, (req, res) => {
  const quiz = db.prepare('SELECT * FROM quizzes WHERE id = ?').get(Number(req.params.id));
  if (!quiz) return bad(res, 'Quiz not found.', 404);

  if (req.auth.role === 'student') {
    const student = linkedStudent(req);
    if (!student) return bad(res, 'No linked student record.', 404);
    const attempt = db
      .prepare('SELECT * FROM quiz_attempts WHERE quiz_id = ? AND student_id = ?')
      .get(quiz.id, student.id);
    if (!attempt) return bad(res, 'You have not attempted this quiz yet.', 404);
    const questions = questionsFor(quiz.id);
    const responses = db.prepare('SELECT * FROM quiz_responses WHERE attempt_id = ?').all(attempt.id);
    const byQuestion = new Map(responses.map((r) => [r.question_id, r]));
    return res.json({
      quiz: { id: quiz.id, title: quiz.title, subject: quiz.subject, chapter_name: quiz.chapter_name },
      attempt,
      review: questions.map((q) => {
        const response = byQuestion.get(q.id);
        return {
          ...publicQuestion(q),
          correct: q.correct,
          explanation: q.explanation,
          selected: response ? response.selected : null,
          is_correct: Boolean(response && response.is_correct),
        };
      }),
    });
  }

  if (!quizAccess(req, quiz)) return bad(res, 'You do not have access to these results.', 403);
  const attempts = db
    .prepare(
      `SELECT a.*, s.name AS student_name, s.registration_no
       FROM quiz_attempts a JOIN students s ON s.id = a.student_id
       WHERE a.quiz_id = ? ORDER BY a.submitted_at DESC`
    )
    .all(quiz.id);
  const average = attempts.length
    ? Math.round((attempts.reduce((acc, a) => acc + a.percentage, 0) / attempts.length) * 10) / 10
    : 0;
  res.json({ quiz, attempts, average });
});

module.exports = router;
