'use strict';

const express = require('express');
const { db, iso, hashPassword } = require('../db');
const sec = require('../lib/security');
const data = require('../lib/data');
const files = require('../lib/files');

const router = express.Router();
router.use(sec.requireAuth, sec.requireRole('admin'));

const CLASSES = ['Grade 9', 'Grade 10', 'Grade 11', 'Grade 12'];
const SECTIONS = ['A', 'B'];
const DEPARTMENTS = ['Science', 'Commerce', 'Humanities'];
const STUDENT_STATUSES = ['active', 'inactive', 'suspended', 'graduated', 'transferred', 'disabled'];
const TEACHER_STATUSES = ['active', 'inactive', 'suspended', 'on_leave', 'resigned', 'disabled'];
const SEMESTERS = ['Semester 1', 'Semester 2'];
const ACADEMIC_YEARS = ['Year 1', 'Year 2', 'Year 3', 'Year 4'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/* ---------------------------------------------------------------- helpers */

function clean(value) { return value == null ? '' : String(value).trim(); }

/** Records only the fields that actually changed, as {field: {from, to}}. */
function diffOf(before, next) {
  const changed = {};
  Object.entries(next).forEach(([field, to]) => {
    const from = before[field] == null ? '' : String(before[field]);
    if (from !== to) changed[field] = { from: from || null, to: to || null };
  });
  return changed;
}

function revokeStudentSessions(student) {
  db.prepare("UPDATE login_sessions SET revoked_at = ? WHERE role = 'student' AND subject_id = ? AND revoked_at IS NULL")
    .run(iso(), student.id);
}

function revokeTeacherSessions(teacherId) {
  db.prepare("UPDATE login_sessions SET revoked_at = ? WHERE role = 'teacher' AND subject_id = ? AND revoked_at IS NULL")
    .run(iso(), teacherId);
}

function passwordOrNull(value) {
  const password = clean(value);
  if (!password) return null;
  if (password.length < 8 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) return 'weak';
  return password;
}

function auditFor(entity, entityId) {
  return db.prepare('SELECT * FROM audit_logs WHERE entity = ? AND entity_id = ? ORDER BY id DESC LIMIT 50')
    .all(entity, String(entityId));
}

async function saveProfilePhoto(req, res, table, id) {
  if (!req.file) return res.status(400).json({ error: 'Choose a JPG or PNG photo to upload.' });
  const row = db.prepare(`SELECT profile_photo FROM ${table} WHERE id = ?`).get(id);
  if (!row) return res.status(404).json({ error: 'Record not found.' });
  let stored;
  try {
    stored = files.save(req.file.buffer, req.file.originalname, 'photos');
  } catch (err) {
    return res.status(err.status || 400).json({ error: err.message });
  }
  if (row.profile_photo) files.remove(row.profile_photo);
  db.prepare(`UPDATE ${table} SET profile_photo = ? WHERE id = ?`).run(stored.stored_name, id);
  sec.audit(req, table === 'students' ? 'student.photo_changed' : 'teacher.photo_changed',
    table === 'students' ? 'student' : 'teacher', id, stored.original_name);
  return res.json({ ok: true, profile_photo_name: stored.original_name });
}


/* ------------------------------------------------------------- overview */

router.get('/overview', (req, res) => {
  const count = (sql, ...args) => Number(db.prepare(sql).get(...args).c || 0);

  const totalStudents = count('SELECT COUNT(*) AS c FROM students');
  const activeStudents = count("SELECT COUNT(*) AS c FROM students WHERE account_status = 'active'");
  const totalTeachers = count('SELECT COUNT(*) AS c FROM teachers');
  const activeStaff = count("SELECT COUNT(*) AS c FROM teachers WHERE account_status = 'active' AND approval_status = 'approved'");
  const pendingApprovals = count("SELECT COUNT(*) AS c FROM teacher_signup_requests WHERE status = 'pending'");
  const totalClasses = count('SELECT COUNT(*) AS c FROM (SELECT DISTINCT class, section FROM students)');

  const attendance = db
    .prepare(
      `SELECT
        SUM(CASE WHEN status = 'present' THEN 1 ELSE 0 END) AS present,
        SUM(CASE WHEN status = 'absent' THEN 1 ELSE 0 END) AS absent,
        SUM(CASE WHEN status IN ('late','excused') THEN 1 ELSE 0 END) AS other,
        COUNT(*) AS total
       FROM attendance`
    )
    .get();

  const byClass = db
    .prepare(
      `SELECT s.class, s.section, COUNT(DISTINCT s.id) AS students,
        ROUND(AVG(CASE WHEN a.status IN ('present','late','excused') THEN 100.0 ELSE 0 END), 1) AS attendance
       FROM students s LEFT JOIN attendance a ON a.student_id = s.id
       GROUP BY s.class, s.section ORDER BY s.class, s.section`
    )
    .all();

  const recentActivity = db
    .prepare("SELECT * FROM audit_logs ORDER BY id DESC LIMIT 8")
    .all();
  const notifications = db
    .prepare('SELECT * FROM notifications ORDER BY created_at DESC LIMIT 6')
    .all();

  res.json({
    stats: {
      totalStudents,
      activeStudents,
      inactiveStudents: totalStudents - activeStudents,
      totalTeachers,
      activeStaff,
      pendingApprovals,
      totalClasses,
      attendancePercent: attendance.total
        ? Math.round(((attendance.present + attendance.other) / attendance.total) * 1000) / 10
        : 0,
      presentMarks: Number(attendance.present || 0),
      absentMarks: Number(attendance.absent || 0),
    },
    byClass,
    recentActivity,
    notifications,
    announcements: data.announcementsFor('admin', req.auth.subject).slice(0, 4),
  });
});

/* -------------------------------------------------------------- students */

router.get('/students', (req, res) => {
  const q = String(req.query.q || '').trim();
  const cls = req.query.class;
  const section = req.query.section;
  const status = req.query.status;
  const department = req.query.department;
  const semester = req.query.semester;
  const year = req.query.year;

  const where = [];
  const args = [];
  if (q) {
    where.push('(registration_no LIKE ? OR admission_no LIKE ? OR name LIKE ? OR department LIKE ?)');
    args.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
  }
  if (cls) { where.push('class = ?'); args.push(cls); }
  if (section) { where.push('section = ?'); args.push(section); }
  if (status) { where.push('account_status = ?'); args.push(status); }
  if (department) { where.push('department = ?'); args.push(department); }
  if (semester) { where.push('semester = ?'); args.push(semester); }
  if (year) { where.push('academic_year = ?'); args.push(year); }

  const sql = `SELECT * FROM students ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY class, section, name`;
  const rows = db.prepare(sql).all(...args).map((s) => ({
    ...data.publicStudent(s),
    has_password: Boolean(s.password_hash),
    attendance: data.attendanceStats(s.id).percent,
  }));
  res.json({ students: rows });
});

router.post('/students', (req, res) => {
  const b = req.body;
  const required = ['registration_no', 'admission_no', 'name', 'class', 'section', 'department', 'mobile'];
  for (const field of required) {
    if (!String(b[field] || '').trim()) return res.status(400).json({ error: `The ${field.replace('_', ' ')} is required.` });
  }
  if (!CLASSES.includes(b.class) || !SECTIONS.includes(b.section) || !DEPARTMENTS.includes(b.department)) {
    return res.status(400).json({ error: 'Choose a valid class, section and department.' });
  }
  if (b.semester && !SEMESTERS.includes(b.semester)) return res.status(400).json({ error: 'Choose a valid semester.' });
  if (b.academic_year && !ACADEMIC_YEARS.includes(b.academic_year)) return res.status(400).json({ error: 'Choose a valid academic year.' });
  if (b.email && !EMAIL_RE.test(String(b.email).trim())) return res.status(400).json({ error: 'Enter a valid email address.' });
  const status = STUDENT_STATUSES.includes(b.account_status) ? b.account_status : 'inactive';
  const password = passwordOrNull(b.password);
  if (password === 'weak') return res.status(400).json({ error: 'The password needs at least 8 characters with a letter and a number.' });
  if (status === 'active' && !password) return res.status(400).json({ error: 'Give the student a password, or leave the account inactive until they register.' });
  const dup = db
    .prepare('SELECT id FROM students WHERE registration_no = ? COLLATE NOCASE OR admission_no = ? COLLATE NOCASE')
    .get(b.registration_no, b.admission_no);
  if (dup) return res.status(409).json({ error: 'That registration or admission number already exists.' });

  const info = db
    .prepare(
      `INSERT INTO students (registration_no, admission_no, name, dob, class, section, department, mobile,
        parent_mobile, parent_name, parent_relationship, email, course, academic_year, semester, address,
        emergency_contact_name, emergency_contact_mobile, password_hash, account_status, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
    )
    .run(
      String(b.registration_no).trim(), String(b.admission_no).trim(), String(b.name).trim(), b.dob || null,
      b.class, b.section, b.department, String(b.mobile).trim(), b.parent_mobile || null, b.parent_name || null,
      b.parent_relationship || 'Guardian', b.email || null, b.course || null, b.academic_year || null,
      b.semester || null, b.address || null, b.emergency_contact_name || null, b.emergency_contact_mobile || null,
      password ? hashPassword(password) : null, status, iso()
    );
  const id = Number(info.lastInsertRowid);
  db.prepare(
    'INSERT INTO parents (parent_id, student_registration_no, name, mobile, relationship, account_status, created_at) VALUES (?,?,?,?,?,?,?)'
  ).run(`P-${String(id).padStart(4, '0')}`, String(b.registration_no).trim(), b.parent_name || null, b.parent_mobile || String(b.mobile).trim(), b.parent_relationship || 'Guardian', 'active', iso());

  sec.audit(req, 'student.created', 'student', id, `${b.name} (${b.registration_no}) · status: ${status}`);
  res.status(201).json({ ok: true, student: data.publicStudent(db.prepare('SELECT * FROM students WHERE id = ?').get(id)) });
});

router.patch('/students/:id', (req, res) => {
  const id = Number(req.params.id);
  const student = db.prepare('SELECT * FROM students WHERE id = ?').get(id);
  if (!student) return res.status(404).json({ error: 'Student not found.' });

  const fields = ['name', 'dob', 'class', 'section', 'department', 'mobile', 'parent_mobile', 'parent_name',
    'parent_relationship', 'email', 'registration_no', 'admission_no', 'course', 'academic_year', 'semester',
    'address', 'emergency_contact_name', 'emergency_contact_mobile'];
  const next = {};
  fields.forEach((f) => {
    if (req.body[f] === undefined) return;
    const value = clean(req.body[f]);
    if (['registration_no', 'admission_no', 'name', 'mobile'].includes(f) && !value) return;
    next[f] = value;
  });
  if (req.body.account_status !== undefined) {
    if (!STUDENT_STATUSES.includes(req.body.account_status)) return res.status(400).json({ error: 'Invalid account status.' });
    next.account_status = req.body.account_status;
  }
  const changed = diffOf(student, next);
  if (!Object.keys(changed).length) return res.status(400).json({ error: 'Nothing to update.' });
  if (next.class !== undefined && !CLASSES.includes(next.class)) return res.status(400).json({ error: 'Invalid class.' });
  if (next.section !== undefined && !SECTIONS.includes(next.section)) return res.status(400).json({ error: 'Invalid section.' });
  if (next.department !== undefined && !DEPARTMENTS.includes(next.department)) return res.status(400).json({ error: 'Invalid department.' });
  if (next.semester && !SEMESTERS.includes(next.semester)) return res.status(400).json({ error: 'Invalid semester.' });
  if (next.academic_year && !ACADEMIC_YEARS.includes(next.academic_year)) return res.status(400).json({ error: 'Invalid academic year.' });
  if (next.email && !EMAIL_RE.test(next.email)) return res.status(400).json({ error: 'Enter a valid email address.' });
  if (changed.account_status && changed.account_status.to === 'active' && !student.password_hash) {
    return res.status(409).json({ error: 'The student must complete registration (set a password) before the account can be active.' });
  }
  // Registration renames cascade to linked parent rows via the foreign key.
  const updates = Object.entries(next).map(([f]) => `${f} = ?`);
  const values = Object.values(next);
  values.push(id);
  try {
    db.prepare(`UPDATE students SET ${updates.join(', ')} WHERE id = ?`).run(...values);
  } catch (err) {
    return res.status(409).json({ error: 'That registration or admission number is already in use.' });
  }
  if (next.mobile || next.parent_mobile || next.parent_name || next.parent_relationship) {
    db.prepare('UPDATE parents SET mobile = COALESCE(?, mobile), name = COALESCE(?, name), relationship = COALESCE(?, relationship) WHERE student_registration_no = ?')
      .run(next.parent_mobile || null, next.parent_name || null, next.parent_relationship || null, student.registration_no);
  }
  if (changed.account_status && changed.account_status.to !== 'active') revokeStudentSessions(student);
  sec.audit(req, 'student.updated', 'student', id, JSON.stringify(changed));
  res.json({ ok: true, student: data.publicStudent(db.prepare('SELECT * FROM students WHERE id = ?').get(id)) });
});

router.post('/students/:id/status', (req, res) => {
  const id = Number(req.params.id);
  const status = String(req.body.status || '');
  if (!STUDENT_STATUSES.includes(status)) return res.status(400).json({ error: 'Invalid status.' });
  const student = db.prepare('SELECT * FROM students WHERE id = ?').get(id);
  if (!student) return res.status(404).json({ error: 'Student not found.' });
  if (status === 'active' && !student.password_hash) {
    return res.status(409).json({ error: 'The student must complete registration before the account can be active.' });
  }
  db.prepare('UPDATE students SET account_status = ? WHERE id = ?').run(status, id);
  if (status !== 'active') revokeStudentSessions(student);
  sec.audit(req, 'student.status_changed', 'student', id,
    JSON.stringify({ account_status: { from: student.account_status, to: status } }));
  res.json({ ok: true, student: data.publicStudent(db.prepare('SELECT * FROM students WHERE id = ?').get(id)) });
});

router.post('/students/:id/photo', files.single('file'), (req, res) => saveProfilePhoto(req, res, 'students', Number(req.params.id)));

router.post('/students/:id/password', (req, res) => {
  const id = Number(req.params.id);
  const student = db.prepare('SELECT * FROM students WHERE id = ?').get(id);
  if (!student) return res.status(404).json({ error: 'Student not found.' });
  const password = passwordOrNull(req.body.password);
  if (password === 'weak' || !password) return res.status(400).json({ error: 'The password needs at least 8 characters with a letter and a number.' });
  db.prepare('UPDATE students SET password_hash = ? WHERE id = ?').run(hashPassword(password), id);
  revokeStudentSessions(student);
  sec.audit(req, 'student.password_reset', 'student', id, 'Password set by administrator');
  res.json({ ok: true });
});

router.get('/students/:id', (req, res) => {
  const student = db.prepare('SELECT * FROM students WHERE id = ?').get(Number(req.params.id));
  if (!student) return res.status(404).json({ error: 'Student not found.' });
  const parent = db.prepare('SELECT * FROM parents WHERE student_registration_no = ?').get(student.registration_no);
  res.json({
    student: { ...data.publicStudent(student), has_password: Boolean(student.password_hash) },
    parent,
    attendance: data.attendanceStats(student.id),
    history: db.prepare('SELECT * FROM attendance WHERE student_id = ? ORDER BY date DESC LIMIT 30').all(student.id),
    grades: data.gradesFor(student.id),
    feedback: data.feedbackFor(student.id),
    audit_history: auditFor('student', student.id),
  });
});

/* -------------------------------------------------------------- teachers */

router.get('/teachers', (req, res) => {
  const q = String(req.query.q || '').trim();
  const department = req.query.department;
  const status = req.query.status;
  const approval = req.query.approval;
  const where = [];
  const args = [];
  if (q) {
    where.push('(teacher_id LIKE ? OR name LIKE ? OR email LIKE ?)');
    args.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }
  if (department) { where.push('department = ?'); args.push(department); }
  if (status) { where.push('account_status = ?'); args.push(status); }
  if (approval) { where.push('approval_status = ?'); args.push(approval); }
  const rows = db
    .prepare(`SELECT * FROM teachers ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY approval_status, name`)
    .all(...args);
  res.json({ teachers: rows.map(data.publicTeacher) });
});

router.get('/teachers/:id', (req, res) => {
  const teacher = db.prepare('SELECT * FROM teachers WHERE id = ?').get(Number(req.params.id));
  if (!teacher) return res.status(404).json({ error: 'Teacher not found.' });
  res.json({
    teacher: data.publicTeacher(teacher),
    students: db
      .prepare(
        `SELECT DISTINCT s.id, s.name, s.registration_no, s.class, s.section
         FROM students s JOIN teacher_assignments ta
           ON ta.class = s.class AND ta.section = s.section AND ta.teacher_id = ?
         ORDER BY s.class, s.section, s.name`
      )
      .all(teacher.id),
    audit_history: auditFor('teacher', teacher.id),
  });
});

router.post('/teachers', (req, res) => {
  const b = req.body;
  for (const f of ['teacher_id', 'name', 'email']) {
    if (!String(b[f] || '').trim()) return res.status(400).json({ error: `The ${f.replace('_', ' ')} is required.` });
  }
  if (!EMAIL_RE.test(String(b.email).trim())) return res.status(400).json({ error: 'Enter a valid email address.' });
  if (b.approval_status && !['pending', 'approved', 'declined'].includes(b.approval_status)) return res.status(400).json({ error: 'Invalid approval status.' });
  if (b.account_status && !TEACHER_STATUSES.includes(b.account_status)) return res.status(400).json({ error: 'Invalid account status.' });
  const password = passwordOrNull(b.password);
  if (password === 'weak') return res.status(400).json({ error: 'The password needs at least 8 characters with a letter and a number.' });
  const approval = b.approval_status || 'approved';
  const status = TEACHER_STATUSES.includes(b.account_status) ? b.account_status : 'inactive';
  if (status === 'active' && (approval !== 'approved' || !password)) return res.status(400).json({ error: 'An active account needs approval and a password.' });
  const dup = db
    .prepare('SELECT id FROM teachers WHERE teacher_id = ? COLLATE NOCASE OR email = ? COLLATE NOCASE')
    .get(b.teacher_id, b.email);
  if (dup) return res.status(409).json({ error: 'That Teacher ID or email already exists.' });
  const info = db
    .prepare(
      `INSERT INTO teachers (teacher_id, name, email, mobile, department, designation, qualification, experience,
         joining_date, address, emergency_contact_name, emergency_contact_mobile, password_hash,
         account_status, approval_status, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
    )
    .run(String(b.teacher_id).trim(), String(b.name).trim(), String(b.email).trim(), b.mobile || null,
      b.department || null, b.designation || null, b.qualification || null, b.experience || null,
      b.joining_date || null, b.address || null, b.emergency_contact_name || null,
      b.emergency_contact_mobile || null, password ? hashPassword(password) : null, status, approval, iso());
  const id = Number(info.lastInsertRowid);
  sec.audit(req, 'teacher.created', 'teacher', id, `${b.name} (${b.teacher_id}) · status: ${status}, approval: ${approval}`);
  res.status(201).json({ ok: true, teacher: data.publicTeacher(db.prepare('SELECT * FROM teachers WHERE id = ?').get(id)) });
});

router.patch('/teachers/:id', (req, res) => {
  const id = Number(req.params.id);
  const teacher = db.prepare('SELECT * FROM teachers WHERE id = ?').get(id);
  if (!teacher) return res.status(404).json({ error: 'Teacher not found.' });
  const fields = ['name', 'email', 'mobile', 'department', 'designation', 'qualification', 'experience',
    'joining_date', 'address', 'emergency_contact_name', 'emergency_contact_mobile', 'teacher_id'];
  const next = {};
  fields.forEach((f) => { if (req.body[f] !== undefined) next[f] = clean(req.body[f]); });
  if (req.body.account_status !== undefined) {
    if (!TEACHER_STATUSES.includes(req.body.account_status)) return res.status(400).json({ error: 'Invalid account status.' });
    next.account_status = req.body.account_status;
  }
  if (req.body.approval_status !== undefined) {
    if (!['pending', 'approved', 'declined'].includes(req.body.approval_status)) return res.status(400).json({ error: 'Invalid approval status.' });
    next.approval_status = req.body.approval_status;
  }
  const changed = diffOf(teacher, next);
  if (!Object.keys(changed).length) return res.status(400).json({ error: 'Nothing to update.' });
  if (next.email && !EMAIL_RE.test(next.email)) return res.status(400).json({ error: 'Enter a valid email address.' });
  const effectiveApproval = next.approval_status || teacher.approval_status;
  const effectiveStatus = next.account_status || teacher.account_status;
  if (effectiveStatus === 'active' && (effectiveApproval !== 'approved' || !teacher.password_hash)) {
    return res.status(409).json({ error: 'Only approved staff with activated credentials can be set active.' });
  }
  const updates = Object.entries(next).map(([f]) => `${f} = ?`);
  const values = Object.values(next);
  values.push(id);
  try {
    db.prepare(`UPDATE teachers SET ${updates.join(', ')} WHERE id = ?`).run(...values);
  } catch {
    return res.status(409).json({ error: 'That Teacher ID or email is already used by another teacher.' });
  }
  if (effectiveStatus !== 'active' || effectiveApproval !== 'approved') revokeTeacherSessions(id);
  sec.audit(req, 'teacher.updated', 'teacher', id, JSON.stringify(changed));
  res.json({ ok: true, teacher: data.publicTeacher(db.prepare('SELECT * FROM teachers WHERE id = ?').get(id)) });
});

router.post('/teachers/:id/photo', files.single('file'), (req, res) => saveProfilePhoto(req, res, 'teachers', Number(req.params.id)));

router.post('/teachers/:id/password', (req, res) => {
  const id = Number(req.params.id);
  if (!db.prepare('SELECT id FROM teachers WHERE id = ?').get(id)) return res.status(404).json({ error: 'Teacher not found.' });
  const password = passwordOrNull(req.body.password);
  if (password === 'weak' || !password) return res.status(400).json({ error: 'The password needs at least 8 characters with a letter and a number.' });
  db.prepare('UPDATE teachers SET password_hash = ? WHERE id = ?').run(hashPassword(password), id);
  revokeTeacherSessions(id);
  sec.audit(req, 'teacher.password_reset', 'teacher', id, 'Password set by administrator');
  res.json({ ok: true });
});

router.post('/teachers/:id/assign', (req, res) => {
  const id = Number(req.params.id);
  const { class: cls, section, subject } = req.body;
  if (!CLASSES.includes(cls) || !SECTIONS.includes(section) || !String(subject || '').trim()) {
    return res.status(400).json({ error: 'Provide a valid class, section and subject.' });
  }
  if (!db.prepare('SELECT id FROM teachers WHERE id = ?').get(id)) {
    return res.status(404).json({ error: 'Teacher not found.' });
  }
  db.prepare('INSERT OR IGNORE INTO teacher_assignments (teacher_id, class, section, subject) VALUES (?,?,?,?)')
    .run(id, cls, section, String(subject).trim());
  sec.audit(req, 'teacher.assignment_added', 'teacher', id, `${cls} ${section} · ${subject}`);
  res.json({ ok: true, assignments: data.teacherAssignments(id) });
});

router.post('/teachers/:id/class-teacher', (req, res) => {
  const id = Number(req.params.id);
  const { class: cls, section, subject } = req.body;
  if (!CLASSES.includes(cls) || !SECTIONS.includes(section) || !String(subject || '').trim()) {
    return res.status(400).json({ error: 'Provide a valid class, section and subject.' });
  }
  const target = db.prepare('SELECT id FROM teacher_assignments WHERE teacher_id = ? AND class = ? AND section = ? AND subject = ?').get(id, cls, section, String(subject).trim());
  if (!target) return res.status(404).json({ error: 'That teacher assignment does not exist.' });
  db.prepare('UPDATE teacher_assignments SET is_class_teacher = 0 WHERE class = ? AND section = ?').run(cls, section);
  db.prepare('UPDATE teacher_assignments SET is_class_teacher = 1 WHERE id = ?').run(target.id);
  sec.audit(req, 'teacher.class_teacher_set', 'teacher', id, `${cls} ${section} � ${String(subject).trim()}`);
  res.json({ ok: true, assignments: data.teacherAssignments(id) });
});

router.delete('/teachers/:id/assign', (req, res) => {
  const id = Number(req.params.id);
  const { class: cls, section, subject } = req.query;
  db.prepare('DELETE FROM teacher_assignments WHERE teacher_id = ? AND class = ? AND section = ? AND subject = ?')
    .run(id, cls, section, subject);
  sec.audit(req, 'teacher.assignment_removed', 'teacher', id, `${cls} ${section} · ${subject}`);
  res.json({ ok: true, assignments: data.teacherAssignments(id) });
});

router.post('/teachers/:id/status', (req, res) => {
  const id = Number(req.params.id);
  const status = String(req.body.status || '');
  if (!TEACHER_STATUSES.includes(status)) return res.status(400).json({ error: 'Invalid status.' });
  const teacher = db.prepare('SELECT * FROM teachers WHERE id = ?').get(id);
  if (!teacher) return res.status(404).json({ error: 'Teacher not found.' });
  if (status === 'active' && (teacher.approval_status !== 'approved' || !teacher.password_hash)) {
    return res.status(409).json({ error: 'Only approved teachers with activated credentials can be set active.' });
  }
  db.prepare('UPDATE teachers SET account_status = ? WHERE id = ?').run(status, id);
  if (status !== 'active') revokeTeacherSessions(id);
  sec.audit(req, 'teacher.status_changed', 'teacher', id,
    JSON.stringify({ account_status: { from: teacher.account_status, to: status } }));
  res.json({ ok: true, teacher: data.publicTeacher(db.prepare('SELECT * FROM teachers WHERE id = ?').get(id)) });
});

/* ------------------------------------------------------- approval queue */

router.get('/requests', (req, res) => {
  const status = req.query.status || 'pending';
  const rows = db
    .prepare(
      `SELECT r.*, t.name, t.department, t.mobile AS registered_mobile
       FROM teacher_signup_requests r JOIN teachers t ON t.id = r.teacher_id
       WHERE (? = 'all' OR r.status = ?) ORDER BY r.created_at DESC`
    )
    .all(status, status);
  const history = db
    .prepare(
      `SELECT r.*, t.name, t.department FROM teacher_signup_requests r
       JOIN teachers t ON t.id = r.teacher_id WHERE r.status != 'pending' ORDER BY r.decided_at DESC LIMIT 20`
    )
    .all();
  res.json({ requests: rows, history, pending: db.prepare("SELECT COUNT(*) AS c FROM teacher_signup_requests WHERE status='pending'").get().c });
});

router.post('/requests/:id/approve', (req, res) => {
  const id = Number(req.params.id);
  const request = db.prepare('SELECT * FROM teacher_signup_requests WHERE id = ?').get(id);
  if (!request) return res.status(404).json({ error: 'Request not found.' });
  if (request.status !== 'pending') return res.status(409).json({ error: 'This request has already been decided.' });

  db.prepare("UPDATE teacher_signup_requests SET status = 'approved', decided_at = ?, decided_by = ? WHERE id = ?")
    .run(iso(), req.auth.subject.id, id);
  db.prepare("UPDATE teachers SET approval_status = 'approved', account_status = 'inactive' WHERE id = ?")
    .run(request.teacher_id);
  db.prepare('INSERT INTO notifications (role, subject_id, title, body, created_at) VALUES (?,?,?,?,?)')
    .run('teacher', request.teacher_id, 'Signup request approved', 'The administration approved your staff account. Verify your email to create your password.', iso());
  sec.audit(req, 'teacher.request_approved', 'teacher', request.teacher_id, `Request #${id}`);
  res.json({ ok: true });
});

router.post('/requests/:id/decline', (req, res) => {
  const id = Number(req.params.id);
  const reason = String(req.body.reason || '').slice(0, 300);
  const request = db.prepare('SELECT * FROM teacher_signup_requests WHERE id = ?').get(id);
  if (!request) return res.status(404).json({ error: 'Request not found.' });
  if (request.status !== 'pending') return res.status(409).json({ error: 'This request has already been decided.' });

  db.prepare("UPDATE teacher_signup_requests SET status = 'declined', reason = ?, decided_at = ?, decided_by = ? WHERE id = ?")
    .run(reason || null, iso(), req.auth.subject.id, id);
  db.prepare("UPDATE teachers SET approval_status = 'declined', account_status = 'inactive', password_hash = NULL WHERE id = ?")
    .run(request.teacher_id);
  db.prepare("UPDATE login_sessions SET revoked_at = ? WHERE role = 'teacher' AND subject_id = ? AND revoked_at IS NULL")
    .run(iso(), request.teacher_id);
  sec.audit(req, 'teacher.request_declined', 'teacher', request.teacher_id, reason || 'No reason provided');
  res.json({ ok: true });
});

/* ----------------------------------------------------------- announcements */

router.get('/announcements', (req, res) => {
  const rows = db.prepare('SELECT * FROM announcements ORDER BY created_at DESC').all();
  res.json({ announcements: rows });
});

router.post('/announcements', (req, res) => {
  const b = req.body;
  const title = String(b.title || '').trim();
  const body = String(b.body || '').trim();
  if (title.length < 3) return res.status(400).json({ error: 'Give the announcement a title.' });
  if (body.length < 5) return res.status(400).json({ error: 'Add some announcement content.' });
  const priority = ['normal', 'important', 'urgent'].includes(b.priority) ? b.priority : 'normal';
  const audience = ['all', 'students', 'teachers', 'class'].includes(b.audience) ? b.audience : 'all';
  if (audience === 'class' && !CLASSES.includes(b.target_class)) {
    return res.status(400).json({ error: 'Choose the class this announcement targets.' });
  }
  const status = b.status === 'draft' ? 'draft' : 'published';
  const scheduled = b.scheduled_for ? new Date(b.scheduled_for).toISOString() : null;
  const publishedAt = status === 'published' ? (scheduled && new Date(scheduled) > new Date() ? scheduled : iso()) : null;

  const info = db
    .prepare(
      `INSERT INTO announcements (title, body, priority, audience, target_class, status, published_at, scheduled_for, created_by, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?)`
    )
    .run(title, body, priority, audience, audience === 'class' ? b.target_class : null, status, publishedAt, scheduled, req.auth.subject.id, iso());
  sec.audit(req, 'announcement.created', 'announcement', Number(info.lastInsertRowid), title);
  res.status(201).json({ ok: true });
});

router.patch('/announcements/:id', (req, res) => {
  const id = Number(req.params.id);
  const row = db.prepare('SELECT * FROM announcements WHERE id = ?').get(id);
  if (!row) return res.status(404).json({ error: 'Announcement not found.' });
  const next = {
    title: req.body.title ?? row.title,
    body: req.body.body ?? row.body,
    priority: req.body.priority ?? row.priority,
    audience: req.body.audience ?? row.audience,
    target_class: req.body.target_class ?? row.target_class,
    status: req.body.status ?? row.status,
  };
  if (!['normal', 'important', 'urgent'].includes(next.priority)) return res.status(400).json({ error: 'Invalid priority.' });
  if (!['all', 'students', 'teachers', 'class'].includes(next.audience)) return res.status(400).json({ error: 'Invalid audience.' });
  const publishedAt = next.status === 'published' ? (row.published_at || iso()) : null;
  db.prepare(
    `UPDATE announcements SET title = ?, body = ?, priority = ?, audience = ?, target_class = ?, status = ?, published_at = ? WHERE id = ?`
  ).run(String(next.title).trim(), String(next.body).trim(), next.priority, next.audience,
    next.audience === 'class' ? next.target_class : null, next.status, publishedAt, id);
  sec.audit(req, 'announcement.updated', 'announcement', id, next.title);
  res.json({ ok: true });
});

router.delete('/announcements/:id', (req, res) => {
  const id = Number(req.params.id);
  const row = db.prepare('SELECT * FROM announcements WHERE id = ?').get(id);
  if (!row) return res.status(404).json({ error: 'Announcement not found.' });
  db.prepare('DELETE FROM announcements WHERE id = ?').run(id);
  sec.audit(req, 'announcement.deleted', 'announcement', id, row.title);
  res.json({ ok: true });
});

/* ------------------------------------------------------------- attendance */

router.get('/attendance', (req, res) => {
  const byClass = data.attendanceBySubjectClass();
  const low = db
    .prepare(
      `SELECT s.id, s.name, s.registration_no, s.class, s.section,
        COUNT(a.id) AS total,
        SUM(CASE WHEN a.status IN ('present','late','excused') THEN 1 ELSE 0 END) AS attended
       FROM students s JOIN attendance a ON a.student_id = s.id
       GROUP BY s.id HAVING ROUND(100.0 * attended / total, 1) < 80
       ORDER BY (100.0 * attended / total) ASC LIMIT 25`
    )
    .all()
    .map((r) => ({ ...r, percent: Math.round((r.attended / r.total) * 1000) / 10 }));
  const absences = db
    .prepare(
      `SELECT a.date, a.status, s.name, s.registration_no, s.class, s.section
       FROM attendance a JOIN students s ON s.id = a.student_id
       WHERE a.status = 'absent' ORDER BY a.date DESC LIMIT 40`
    )
    .all();
  res.json({ byClass, low, absences });
});

/* -------------------------------------------------------------- academics */

router.get('/academics', (req, res) => {
  const subjects = db
    .prepare(
      `SELECT subject, COUNT(DISTINCT student_id) AS students, ROUND(AVG(100.0 * marks / max_marks), 1) AS average
       FROM grades GROUP BY subject ORDER BY subject`
    )
    .all();
  const byClass = db
    .prepare(
      `SELECT s.class, ROUND(AVG(100.0 * g.marks / g.max_marks), 1) AS average
       FROM grades g JOIN students s ON s.id = g.student_id GROUP BY s.class ORDER BY s.class`
    )
    .all();
  const exams = db
    .prepare(
      `SELECT exam_name, COUNT(*) AS entries, ROUND(AVG(100.0 * marks / max_marks), 1) AS average
       FROM grades GROUP BY exam_name ORDER BY exam_name`
    )
    .all();
  res.json({ subjects, byClass, exams });
});

/* ------------------------------------------------------- learning modules */

router.get('/learning', (req, res) => {
  const count = (sql, ...args) => Number(db.prepare(sql).get(...args).c || 0);
  const assignmentStats = {
    total: count('SELECT COUNT(*) AS c FROM assignments'),
    published: count("SELECT COUNT(*) AS c FROM assignments WHERE status = 'published'"),
    drafts: count("SELECT COUNT(*) AS c FROM assignments WHERE status = 'draft'"),
    submissions: count('SELECT COUNT(*) AS c FROM assignment_submissions'),
    evaluated: count("SELECT COUNT(*) AS c FROM assignment_submissions WHERE status = 'evaluated'"),
  };
  const materialStats = {
    total: count('SELECT COUNT(*) AS c FROM study_materials'),
    published: count("SELECT COUNT(*) AS c FROM study_materials WHERE status = 'published'"),
    downloads: count('SELECT COALESCE(SUM(downloads),0) AS c FROM study_materials'),
  };
  const quizStats = {
    total: count('SELECT COUNT(*) AS c FROM quizzes'),
    pending: count("SELECT COUNT(*) AS c FROM quizzes WHERE approval_status = 'pending'"),
    published: count("SELECT COUNT(*) AS c FROM quizzes WHERE status = 'published'"),
    attempts: count('SELECT COUNT(*) AS c FROM quiz_attempts'),
    average: Number(db.prepare('SELECT COALESCE(ROUND(AVG(percentage),1),0) AS c FROM quiz_attempts').get().c || 0),
  };

  const assignments = db
    .prepare(
      `SELECT a.id, a.title, a.subject, a.class, a.section, a.status, a.due_at, a.max_marks,
         t.name AS teacher_name,
         (SELECT COUNT(*) FROM assignment_submissions s WHERE s.assignment_id = a.id) AS submissions
       FROM assignments a LEFT JOIN teachers t ON t.id = a.teacher_id
       ORDER BY a.created_at DESC LIMIT 12`
    )
    .all();
  const materials = db
    .prepare(
      `SELECT m.id, m.title, m.subject, m.class, m.section, m.unit_no, m.chapter_name, m.status,
         m.downloads, m.size, m.created_at, t.name AS teacher_name
       FROM study_materials m LEFT JOIN teachers t ON t.id = m.teacher_id
       ORDER BY m.created_at DESC LIMIT 12`
    )
    .all();
  const quizzes = db
    .prepare(
      `SELECT q.id, q.title, q.subject, q.class, q.section, q.approval_status, q.status,
         q.total_questions, t.name AS teacher_name,
         (SELECT COUNT(*) FROM quiz_attempts a WHERE a.quiz_id = q.id) AS attempts,
         (SELECT ROUND(AVG(a.percentage),1) FROM quiz_attempts a WHERE a.quiz_id = q.id) AS average
       FROM quizzes q LEFT JOIN teachers t ON t.id = q.teacher_id
       ORDER BY q.created_at DESC LIMIT 12`
    )
    .all();

  res.json({ assignmentStats, materialStats, quizStats, assignments, materials, quizzes });
});

/* ----------------------------------------------------------------- audit */

router.get('/audit', (req, res) => {
  const entity = String(req.query.entity || '').trim();
  const entityId = String(req.query.entity_id || '').trim();
  const where = [];
  const args = [];
  if (entity) { where.push('entity = ?'); args.push(entity); }
  if (entityId) { where.push('entity_id = ?'); args.push(entityId); }
  const rows = db
    .prepare(`SELECT * FROM audit_logs ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY id DESC LIMIT 200`)
    .all(...args);
  res.json({ logs: rows });
});

router.get('/sessions', (req, res) => {
  const rows = db
    .prepare(
      `SELECT id, role, subject_id, ip, user_agent, created_at, expires_at, revoked_at
       FROM login_sessions ORDER BY id DESC LIMIT 50`
    )
    .all();
  const labels = new Map();
  rows.forEach((r) => {
    const key = `${r.role}:${r.subject_id}`;
    if (labels.has(key)) return;
    let label = 'Unknown';
    if (r.role === 'student') {
      const s = db.prepare('SELECT name, registration_no FROM students WHERE id = ?').get(r.subject_id);
      if (s) label = `${s.name} · ${s.registration_no}`;
    } else if (r.role === 'teacher') {
      const t = db.prepare('SELECT name, teacher_id FROM teachers WHERE id = ?').get(r.subject_id);
      if (t) label = `${t.name} · ${t.teacher_id}`;
    } else if (r.role === 'admin') {
      const a = db.prepare('SELECT name FROM admins WHERE id = ?').get(r.subject_id);
      if (a) label = a.name;
    }
    labels.set(key, label);
  });
  res.json({
    sessions: rows.map((r) => ({ ...r, label: labels.get(`${r.role}:${r.subject_id}`) || 'Unknown' })),
  });
});

router.get('/meta', (req, res) => {
  res.json({
    classes: CLASSES,
    sections: SECTIONS,
    departments: DEPARTMENTS,
    subjects: db.prepare('SELECT DISTINCT subject FROM grades ORDER BY subject').all().map((r) => r.subject),
    student_statuses: STUDENT_STATUSES,
    teacher_statuses: TEACHER_STATUSES,
    semesters: SEMESTERS,
    academic_years: ACADEMIC_YEARS,
  });
});

module.exports = router;
