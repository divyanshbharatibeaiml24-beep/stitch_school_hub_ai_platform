'use strict';

const express = require('express');
const { db, iso } = require('../db');
const sec = require('../lib/security');
const data = require('../lib/data');

const router = express.Router();
router.use(sec.requireAuth, sec.requireRole('teacher'));

function teacherId(req) {
  return req.auth.subject.id;
}

function assignmentFor(teacher, cls, section) {
  return db
    .prepare('SELECT * FROM teacher_assignments WHERE teacher_id = ? AND class = ? AND section = ?')
    .all(teacher.id, cls, section);
}

/* -------------------------------------------------------------- overview */

router.get('/overview', (req, res) => {
  const teacher = req.auth.subject;
  const assignments = data.teacherAssignments(teacher.id);
  const students = db
    .prepare(
      `SELECT DISTINCT s.id, s.name, s.registration_no, s.class, s.section, s.department
       FROM students s
       JOIN teacher_assignments ta ON ta.class = s.class AND ta.section = s.section AND ta.teacher_id = ?`
    )
    .all(teacher.id);

  const slots = db
    .prepare(
      `SELECT tt.* FROM timetable tt WHERE tt.teacher_id = ? ORDER BY tt.day_of_week, tt.period`
    )
    .all(teacher.id);

  const todayDow = new Date().getDay();
  const today = slots.filter((s) => s.day_of_week === todayDow);
  const upcoming = slots
    .filter((s) => s.day_of_week > todayDow)
    .slice(0, 4);

  const announcements = data.announcementsFor('teacher', teacher).slice(0, 5);
  const pendingFeedback = db
    .prepare(
      `SELECT COUNT(*) AS c FROM students s
       JOIN teacher_assignments ta ON ta.class = s.class AND ta.section = s.section AND ta.teacher_id = ?
       LEFT JOIN student_feedback f ON f.student_id = s.id AND f.teacher_id = ?
       WHERE f.id IS NULL`
    )
    .get(teacher.id, teacher.id);

  const classes = [...new Set(assignments.map((a) => `${a.class} · ${a.section}`))];
  const classAverages = classes.map((label) => {
    const [cls, section] = label.split(' · ');
    const row = db
      .prepare(
        `SELECT AVG(CASE WHEN a.status IN ('present','late','excused') THEN 1.0 ELSE 0.0 END) AS pct
         FROM attendance a JOIN students s ON s.id = a.student_id
         WHERE s.class = ? AND s.section = ?`
      )
      .get(cls, section);
    return { label, attendance: row.pct ? Math.round(row.pct * 1000) / 10 : 0 };
  });

  res.json({
    teacher: data.publicTeacher(teacher),
    assignments,
    classes,
    classAverages,
    studentCount: students.length,
    todayClasses: today,
    upcomingClasses: upcoming,
    announcements,
    unreadAnnouncements: announcements.filter((a) => !a.read).length,
    studentsWithoutFeedback: Number(pendingFeedback.c || 0),
  });
});

/* --------------------------------------------------------------- roster */

router.get('/roster', (req, res) => {
  const teacher = req.auth.subject;
  const cls = req.query.class;
  const section = req.query.section;
  const assignments = data.teacherAssignments(teacher.id);
  const pairs = new Set(assignments.map((a) => `${a.class}|${a.section}`));
  if (cls && section && !pairs.has(`${cls}|${section}`)) {
    return res.status(403).json({ error: 'You are not assigned to that class.' });
  }

  let students;
  if (cls && section) {
    students = db.prepare('SELECT * FROM students WHERE class = ? AND section = ? ORDER BY name').all(cls, section);
  } else {
    const ids = new Set();
    students = [];
    assignments.forEach((a) => {
      db.prepare('SELECT * FROM students WHERE class = ? AND section = ? ORDER BY name').all(a.class, a.section)
        .forEach((s) => {
          if (!ids.has(s.id)) { ids.add(s.id); students.push(s); }
        });
    });
  }

  const roster = students.map((s) => {
    const att = data.attendanceStats(s.id);
    const grades = data.gradesFor(s.id);
    return {
      ...data.publicStudent(s),
      attendance: att.percent,
      absences: att.absent,
      average: grades.overallPercent,
      grade: grades.overallGrade,
    };
  });
  res.json({ students: roster });
});

router.get('/students/:id', (req, res) => {
  const teacher = req.auth.subject;
  const id = Number(req.params.id);
  if (!data.teacherCanAccessStudent(teacher.id, id)) {
    return res.status(403).json({ error: 'This student is outside your assigned classes.' });
  }
  const student = db.prepare('SELECT * FROM students WHERE id = ?').get(id);
  if (!student) return res.status(404).json({ error: 'Student not found.' });
  res.json({
    student: data.publicStudent(student),
    attendance: data.attendanceStats(student.id),
    grades: data.gradesFor(student.id),
    feedback: data.feedbackFor(student.id),
    subjects: assignmentFor(teacher, student.class, student.section).map((a) => a.subject),
  });
});

/* ----------------------------------------------------------- attendance */

router.post('/attendance', (req, res) => {
  const teacher = req.auth.subject;
  const studentId = Number(req.body.student_id);
  const status = String(req.body.status || '');
  const date = String(req.body.date || new Date().toISOString().slice(0, 10));

  if (!['present', 'absent', 'late', 'excused'].includes(status)) {
    return res.status(400).json({ error: 'Choose a valid attendance status.' });
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return res.status(400).json({ error: 'Invalid date.' });
  if (new Date(`${date}T00:00:00Z`) > new Date()) {
    return res.status(400).json({ error: 'Attendance cannot be recorded for a future date.' });
  }
  if (!data.teacherCanAccessStudent(teacher.id, studentId)) {
    return res.status(403).json({ error: 'This student is outside your assigned classes.' });
  }

  db.prepare(
    `INSERT INTO attendance (student_id, date, status, marked_by_teacher_id, updated_at)
     VALUES (?,?,?,?,?)
     ON CONFLICT(student_id, date) DO UPDATE SET status = excluded.status,
       marked_by_teacher_id = excluded.marked_by_teacher_id, updated_at = excluded.updated_at`
  ).run(studentId, date, status, teacher.id, iso());

  sec.audit(req, 'attendance.marked', 'student', studentId, `${status} on ${date}`);
  res.json({ ok: true, attendance: data.attendanceStats(studentId) });
});


/* Bulk attendance: blank checkbox = Absent for every enrolled student in the
   assigned class/section. Body: { class, section, date?, present_ids: [] }.
   Checked ids -> 'present'; every other enrolled student -> 'absent'.
   UNIQUE(student_id, date) prevents duplicate entries for the same session;
   re-saving a session updates the same rows rather than duplicating them. */
router.post('/attendance/bulk', (req, res) => {
  const teacher = req.auth.subject;
  const cls = String(req.body.class || '').trim();
  const section = String(req.body.section || '').trim();
  const date = String(req.body.date || new Date().toISOString().slice(0, 10));
  if (!cls || !section) return res.status(400).json({ error: 'Choose a class and section.' });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return res.status(400).json({ error: 'Invalid date.' });
  if (new Date(`${date}T00:00:00Z`) > new Date()) {
    return res.status(400).json({ error: 'Attendance cannot be recorded for a future date.' });
  }
  const assigned = assignmentFor(teacher, cls, section);
  if (!assigned.length) return res.status(403).json({ error: 'You are not assigned to that class.' });
  const presentIds = new Set((Array.isArray(req.body.present_ids) ? req.body.present_ids : []).map(Number));
  const students = db.prepare('SELECT id, name FROM students WHERE class = ? AND section = ? ORDER BY name').all(cls, section);
  if (!students.length) return res.status(400).json({ error: 'No students are enrolled in that class.' });
  students.forEach((st) => {
    if (presentIds.has(st.id) && !data.teacherCanAccessStudent(teacher.id, st.id)) presentIds.delete(st.id);
  });
  const ins = db.prepare(
    `INSERT INTO attendance (student_id, date, status, marked_by_teacher_id, updated_at)
     VALUES (?,?,?,?,?)
     ON CONFLICT(student_id, date) DO UPDATE SET status = excluded.status,
       marked_by_teacher_id = excluded.marked_by_teacher_id, updated_at = excluded.updated_at`
  );
  let present = 0; let absent = 0;
  students.forEach((st) => {
    const status = presentIds.has(st.id) ? 'present' : 'absent';
    ins.run(st.id, date, status, teacher.id, iso());
    if (status === 'present') present += 1; else absent += 1;
  });
  sec.audit(req, 'attendance.bulk_marked', 'class', `${cls} ${section}`, `${date}: ${present} present, ${absent} absent (blank = absent)`);
  res.json({ ok: true, date, class: cls, section, present, absent, total: students.length });
});


/* Marks editing table data: only classes/subjects assigned to this teacher.
   Query: ?class=&section=&subject=&exam_name= */
router.get('/marks', (req, res) => {
  const teacher = req.auth.subject;
  const assignments = data.teacherAssignments(teacher.id);
  const pairs = [...new Set(assignments.map((a) => `${a.class}|${a.section}`))];
  const classes = assignments.reduce((acc, a) => {
    if (!acc[a.class]) acc[a.class] = {};
    acc[a.class][a.section] = true; return acc;
  }, {});
  const cls = String(req.query.class || '').trim();
  const section = String(req.query.section || '').trim();
  const subject = String(req.query.subject || '').trim();
  const examName = String(req.query.exam_name || '').trim();
  let rows = [];
  if (cls && section) {
    if (!pairs.includes(`${cls}|${section}`)) return res.status(403).json({ error: 'You are not assigned to that class.' });
    const subjects = [...new Set(assignments.filter((a) => a.class === cls && a.section === section).map((a) => a.subject))];
    if (subject && !subjects.includes(subject)) return res.status(403).json({ error: 'You do not teach that subject in this class.' });
    const useSubjects = subject ? [subject] : subjects;
    const students = db.prepare('SELECT * FROM students WHERE class = ? AND section = ? ORDER BY name').all(cls, section);
    const exams = examName ? [examName] : [...new Set(db.prepare('SELECT DISTINCT exam_name FROM grades WHERE subject IN (' + useSubjects.map(() => '?').join(',') + ')').all(...useSubjects).map((r) => r.exam_name))];
    const effectiveExams = exams.length ? exams : ['Midterm'];
    students.forEach((st) => {
      useSubjects.forEach((subj) => {
        effectiveExams.forEach((exam) => {
          const g = db.prepare('SELECT * FROM grades WHERE student_id = ? AND subject = ? AND exam_name = ?').get(st.id, subj, exam);
          rows.push({
            student_id: st.id, name: st.name, registration_no: st.registration_no,
            class: st.class, section: st.section, subject: subj, exam_name: exam,
            previous_marks: g ? g.marks : null, max_marks: g ? g.max_marks : 100,
            teacher_id: g ? g.teacher_id : null, updated_at: g ? g.updated_at : null,
          });
        });
      });
    });
  }
  res.json({ classes, assignments, rows });
});

/* --------------------------------------------------------------- grades */

router.post('/grades', (req, res) => {
  const teacher = req.auth.subject;
  const studentId = Number(req.body.student_id);
  const subject = String(req.body.subject || '').trim();
  const examName = String(req.body.exam_name || '').trim();
  const marks = Number(req.body.marks);
  const maxMarks = Number(req.body.max_marks || 100);

  const student = db.prepare('SELECT * FROM students WHERE id = ?').get(studentId);
  if (!student) return res.status(404).json({ error: 'Student not found.' });
  const allowed = assignmentFor(teacher, student.class, student.section).map((a) => a.subject);
  if (!allowed.length) return res.status(403).json({ error: 'This student is outside your assigned classes.' });
  if (!allowed.includes(subject)) {
    return res.status(403).json({ error: 'You can only enter marks for subjects assigned to you.' });
  }
  if (!examName) return res.status(400).json({ error: 'Enter the examination name.' });
  if (!Number.isFinite(marks) || !Number.isFinite(maxMarks) || maxMarks <= 0 || marks < 0 || marks > maxMarks) {
    return res.status(400).json({ error: 'Marks must be between 0 and the maximum marks.' });
  }

  const previous = db.prepare('SELECT * FROM grades WHERE student_id = ? AND subject = ? AND exam_name = ?').get(studentId, subject, examName);
  db.prepare(
    `INSERT INTO grades (student_id, subject, exam_name, marks, max_marks, term, teacher_id, updated_at)
     VALUES (?,?,?,?,?,?,?,?)
     ON CONFLICT(student_id, subject, exam_name) DO UPDATE SET marks = excluded.marks,
       max_marks = excluded.max_marks, teacher_id = excluded.teacher_id, updated_at = excluded.updated_at`
  ).run(studentId, subject, examName, marks, maxMarks, req.body.term || 'Term 2', teacher.id, iso());

  sec.audit(req, 'grades.updated', 'student', studentId,
    `${subject} / ${examName}: previous ${previous ? previous.marks + '/' + previous.max_marks : '(not entered)'} -> updated ${marks}/${maxMarks} by teacher ${teacher.teacher_id || teacher.id} at ${iso()}`);
  res.json({ ok: true, grades: data.gradesFor(studentId), previous_marks: previous ? previous.marks : null, previous_max_marks: previous ? previous.max_marks : null });
});

/* ------------------------------------------------------------- feedback */

router.post('/feedback', (req, res) => {
  const teacher = req.auth.subject;
  const studentId = Number(req.body.student_id);
  const message = String(req.body.message || '').trim();
  const category = ['academic', 'behaviour', 'attendance'].includes(req.body.category)
    ? req.body.category
    : 'academic';
  if (message.length < 10) return res.status(400).json({ error: 'Write at least a short sentence of feedback.' });
  if (message.length > 1000) return res.status(400).json({ error: 'Feedback must be under 1000 characters.' });
  if (!data.teacherCanAccessStudent(teacher.id, studentId)) {
    return res.status(403).json({ error: 'This student is outside your assigned classes.' });
  }
  db.prepare('INSERT INTO student_feedback (student_id, teacher_id, category, message, created_at) VALUES (?,?,?,?,?)').run(
    studentId, teacher.id, category, message, iso()
  );
  sec.audit(req, 'feedback.created', 'student', studentId, `Feedback (${category})`);
  res.json({ ok: true, feedback: data.feedbackFor(studentId) });
});

/* ------------------------------------------------------------ timetable */

router.get('/timetable', (req, res) => {
  const teacher = req.auth.subject;
  const slots = db
    .prepare(
      `SELECT tt.*, s.name AS teacher_name FROM timetable tt
       JOIN teachers s ON s.id = tt.teacher_id
       WHERE tt.teacher_id = ? ORDER BY day_of_week, period`
    )
    .all(teacher.id);
  res.json({ slots });
});

module.exports = router;
