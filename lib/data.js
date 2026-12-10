'use strict';

const { db, iso, nowMs } = require('../db');

const GRADE_SCALE = [
  { min: 90, letter: 'A+', label: 'Outstanding' },
  { min: 80, letter: 'A', label: 'Excellent' },
  { min: 70, letter: 'B', label: 'Very good' },
  { min: 60, letter: 'C', label: 'Good' },
  { min: 50, letter: 'D', label: 'Satisfactory' },
  { min: 0, letter: 'F', label: 'Needs improvement' },
];

function letterFor(percent) {
  return GRADE_SCALE.find((g) => percent >= g.min) || GRADE_SCALE[GRADE_SCALE.length - 1];
}

function attendanceStats(studentId) {
  const rows = db
    .prepare(
      `SELECT status, COUNT(*) AS count FROM attendance WHERE student_id = ? GROUP BY status`
    )
    .all(studentId);
  const counts = { present: 0, absent: 0, late: 0, excused: 0 };
  rows.forEach((r) => { counts[r.status] = Number(r.count); });
  const total = counts.present + counts.absent + counts.late + counts.excused;
  const attended = counts.present + counts.late + counts.excused;
  const percent = total ? Math.round((attended / total) * 1000) / 10 : 0;
  const recentAbsences = db
    .prepare(
      `SELECT date, status FROM attendance WHERE student_id = ? AND status IN ('absent','excused')
       ORDER BY date DESC LIMIT 6`
    )
    .all(studentId);
  return {
    ...counts,
    total,
    attended,
    percent,
    warning: total > 0 && percent < 75,
    recentAbsences,
  };
}

function attendanceBySubjectClass() {
  return db.prepare(
    `SELECT class, section, COUNT(*) AS marks,
      SUM(CASE WHEN status = 'present' THEN 1 ELSE 0 END) AS present,
      SUM(CASE WHEN status = 'absent' THEN 1 ELSE 0 END) AS absent
     FROM attendance a JOIN students s ON s.id = a.student_id
     GROUP BY class, section ORDER BY class, section`
  ).all();
}

function gradesFor(studentId) {
  const rows = db
    .prepare(
      `SELECT g.*, t.name AS teacher_name FROM grades g
       LEFT JOIN teachers t ON t.id = g.teacher_id
       WHERE g.student_id = ? ORDER BY g.subject, g.exam_name`
    )
    .all(studentId);
  const bySubject = new Map();
  rows.forEach((r) => {
    const percent = r.max_marks ? (r.marks / r.max_marks) * 100 : 0;
    if (!bySubject.has(r.subject)) bySubject.set(r.subject, { subject: r.subject, exams: [], total: 0, max: 0 });
    const entry = bySubject.get(r.subject);
    entry.exams.push({
      exam_name: r.exam_name,
      marks: r.marks,
      max_marks: r.max_marks,
      percent: Math.round(percent * 10) / 10,
      grade: letterFor(percent).letter,
      teacher_name: r.teacher_name,
      updated_at: r.updated_at,
    });
    entry.total += r.marks;
    entry.max += r.max_marks;
  });
  const subjects = [...bySubject.values()].map((s) => {
    const percent = s.max ? (s.total / s.max) * 100 : 0;
    const scale = letterFor(percent);
    return {
      subject: s.subject,
      exams: s.exams,
      percent: Math.round(percent * 10) / 10,
      grade: scale.letter,
      remark: scale.label,
    };
  });
  const overallPercent = subjects.length
    ? Math.round((subjects.reduce((acc, s) => acc + s.percent, 0) / subjects.length) * 10) / 10
    : 0;
  return { subjects, overallPercent, overallGrade: letterFor(overallPercent).letter };
}

function feedbackFor(studentId) {
  return db
    .prepare(
      `SELECT f.*, t.name AS teacher_name, t.department FROM student_feedback f
       LEFT JOIN teachers t ON t.id = f.teacher_id
       WHERE f.student_id = ? ORDER BY f.created_at DESC LIMIT 20`
    )
    .all(studentId);
}

function timetableFor(cls, section) {
  return db
    .prepare(
      `SELECT tt.*, t.name AS teacher_name FROM timetable tt
       LEFT JOIN teachers t ON t.id = tt.teacher_id
       WHERE tt.class = ? AND tt.section = ?
       ORDER BY tt.day_of_week, tt.period`
    )
    .all(cls, section);
}

function announcementsFor(role, subject) {
  const published = `status = 'published'
    AND (published_at IS NULL OR published_at <= ?)
    AND (scheduled_for IS NULL OR scheduled_for <= ?)`;

  const nowIso = new Date(nowMs()).toISOString();
  let rows;
  if (role === 'admin') {
    rows = db.prepare(`SELECT * FROM announcements WHERE status = 'published' ORDER BY priority = 'urgent' DESC, created_at DESC`).all();
  } else if (role === 'teacher') {
    const classes = teacherClasses(subject ? subject.id : -1);
    rows = db
      .prepare(
        `SELECT * FROM announcements WHERE ${published}
         AND (audience IN ('all','teachers') OR (audience = 'class' AND target_class IN (${classes.map(() => '?').join(',') || "''"})))
         ORDER BY created_at DESC`
      )
      .all(nowIso, nowIso, ...classes);
  } else if (role === 'student') {
    rows = db
      .prepare(
        `SELECT * FROM announcements WHERE ${published}
         AND (audience IN ('all','students') OR (audience = 'class' AND target_class = ?))
         ORDER BY created_at DESC`
      )
      .all(nowIso, nowIso, subject.class);
  } else {
    rows = [];
  }

  const subjectId = role === 'admin' ? subject.id : subject.id;
  const readIds = new Set(
    db
      .prepare('SELECT announcement_id FROM announcements_read WHERE role = ? AND subject_id = ?')
      .all(role, subjectId)
      .map((r) => r.announcement_id)
  );
  return rows.map((r) => ({ ...r, read: readIds.has(r.id) }));
}

function teacherClasses(teacherId) {
  return db
    .prepare('SELECT DISTINCT class FROM teacher_assignments WHERE teacher_id = ?')
    .all(teacherId)
    .map((r) => r.class);
}

function teacherAssignments(teacherId) {
  return db
    .prepare('SELECT * FROM teacher_assignments WHERE teacher_id = ? ORDER BY class, section, subject')
    .all(teacherId);
}

function studentCountForAssignment(teacherId) {
  const assignments = teacherAssignments(teacherId);
  const seen = new Set();
  let count = 0;
  assignments.forEach((a) => {
    const students = db
      .prepare('SELECT id FROM students WHERE class = ? AND section = ?')
      .all(a.class, a.section);
    students.forEach((s) => {
      if (!seen.has(s.id)) { seen.add(s.id); count += 1; }
    });
  });
  return count;
}


/** Class teacher for a class/section (assignment flagged is_class_teacher). */
function classTeacherFor(cls, section) {
  return db.prepare(
    'SELECT ta.*, t.name AS teacher_name FROM teacher_assignments ta JOIN teachers t ON t.id = ta.teacher_id WHERE ta.class = ? AND ta.section = ? AND ta.is_class_teacher = 1 ORDER BY ta.id LIMIT 1'
  ).get(cls, section) || null;
}

function isClassTeacherOfStudent(teacherId, studentId) {
  const student = db.prepare('SELECT * FROM students WHERE id = ?').get(studentId);
  if (!student) return false;
  const row = db.prepare(
    'SELECT 1 FROM teacher_assignments WHERE teacher_id = ? AND class = ? AND section = ? AND is_class_teacher = 1 LIMIT 1'
  ).get(teacherId, student.class, student.section);
  return Boolean(row);
}

/** Does this teacher teach the given student? */
function teacherCanAccessStudent(teacherId, studentId) {
  const student = db.prepare('SELECT * FROM students WHERE id = ?').get(studentId);
  if (!student) return false;
  const row = db
    .prepare('SELECT 1 FROM teacher_assignments WHERE teacher_id = ? AND class = ? AND section = ? LIMIT 1')
    .get(teacherId, student.class, student.section);
  return Boolean(row);
}

function publicStudent(student) {
  if (!student) return null;
  return {
    id: student.id,
    registration_no: student.registration_no,
    admission_no: student.admission_no,
    name: student.name,
    dob: student.dob,
    class: student.class,
    section: student.section,
    department: student.department,
    email: student.email,
    email_changed_at: student.email_changed_at || null,
    email_can_change: !student.email_changed_at,
    mobile: student.mobile,
    parent_name: student.parent_name,
    parent_mobile: student.parent_mobile,
    parent_relationship: student.parent_relationship,
    course: student.course || null,
    academic_year: student.academic_year || null,
    semester: student.semester || null,
    address: student.address || null,
    emergency_contact_name: student.emergency_contact_name || null,
    emergency_contact_mobile: student.emergency_contact_mobile || null,
    profile_photo_name: student.profile_photo ? true : false,
    has_photo: Boolean(student.profile_photo),
    account_status: student.account_status,
    created_at: student.created_at,
  };
}

function publicTeacher(t) {
  if (!t) return null;
  return {
    id: t.id,
    teacher_id: t.teacher_id,
    name: t.name,
    email: t.email,
    mobile: t.mobile,
    department: t.department,
    designation: t.designation || null,
    qualification: t.qualification || null,
    experience: t.experience || null,
    joining_date: t.joining_date || null,
    address: t.address || null,
    emergency_contact_name: t.emergency_contact_name || null,
    emergency_contact_mobile: t.emergency_contact_mobile || null,
    profile_photo_name: t.profile_photo ? true : false,
    account_status: t.account_status,
    approval_status: t.approval_status,
    created_at: t.created_at,
    assignments: teacherAssignments(t.id),
    classes: [...new Set(teacherAssignments(t.id).map((a) => `${a.class} ${a.section}`))],
    subjects: [...new Set(teacherAssignments(t.id).map((a) => a.subject))],
  };
}

module.exports = {
  letterFor,
  attendanceStats,
  attendanceBySubjectClass,
  gradesFor,
  feedbackFor,
  timetableFor,
  announcementsFor,
  teacherClasses,
  teacherAssignments,
  studentCountForAssignment,
  teacherCanAccessStudent,
  classTeacherFor,
  isClassTeacherOfStudent,
  publicStudent,
  publicTeacher,
};
