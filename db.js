'use strict';

/**
 * Shree Sharada — SQLite data layer.
 * Uses Node's built-in `node:sqlite` (no native build step required).
 */

const path = require('node:path');
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');
const bcrypt = require('bcryptjs');

const DATA_DIR = path.join(__dirname, 'data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

const DB_FILE = process.env.DB_FILE || path.join(DATA_DIR, 'schoolhub.db');
const db = new DatabaseSync(DB_FILE);

db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA foreign_keys = ON');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS admins (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  admin_id      TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  permissions   TEXT NOT NULL DEFAULT 'all',
  created_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS teachers (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  teacher_id      TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name            TEXT NOT NULL,
  email           TEXT NOT NULL UNIQUE COLLATE NOCASE,
  mobile          TEXT,
  department      TEXT,
  password_hash   TEXT,
  account_status  TEXT NOT NULL DEFAULT 'inactive'
                  CHECK (account_status IN ('active','inactive','disabled','suspended','on_leave','resigned')),
  approval_status TEXT NOT NULL DEFAULT 'pending'
                  CHECK (approval_status IN ('pending','approved','declined')),
  is_admin        INTEGER NOT NULL DEFAULT 0,
  created_at      TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS students (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  registration_no     TEXT NOT NULL UNIQUE COLLATE NOCASE,
  admission_no        TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name                TEXT NOT NULL,
  dob                 TEXT,
  class               TEXT NOT NULL,
  section             TEXT NOT NULL,
  department          TEXT NOT NULL,
  mobile              TEXT NOT NULL,
  parent_mobile       TEXT,
  parent_name         TEXT,
  parent_relationship TEXT DEFAULT 'Guardian',
  email               TEXT,
  course              TEXT,
  academic_year       TEXT,
  semester            TEXT,
  address             TEXT,
  emergency_contact_name TEXT,
  emergency_contact_mobile TEXT,
  profile_photo       TEXT,
  email_changed_at    TEXT,
  password_hash       TEXT,
  account_status      TEXT NOT NULL DEFAULT 'inactive'
                      CHECK (account_status IN ('active','inactive','disabled','suspended','graduated','transferred')),

  created_at          TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS parents (
  id                     INTEGER PRIMARY KEY AUTOINCREMENT,
  parent_id              TEXT NOT NULL UNIQUE,
  student_registration_no TEXT NOT NULL COLLATE NOCASE,
  name                   TEXT,
  mobile                 TEXT NOT NULL,
  relationship           TEXT NOT NULL DEFAULT 'Guardian',
  account_status         TEXT NOT NULL DEFAULT 'active'
                         CHECK (account_status IN ('active','inactive','disabled')),
  created_at             TEXT NOT NULL,
  FOREIGN KEY (student_registration_no) REFERENCES students(registration_no) ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_parents_reg ON parents(student_registration_no);

CREATE TABLE IF NOT EXISTS attendance (
  id                    INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id            INTEGER NOT NULL,
  date                  TEXT NOT NULL,
  status                TEXT NOT NULL CHECK (status IN ('present','absent','late','excused')),
  marked_by_teacher_id  INTEGER,
  updated_at            TEXT NOT NULL,
  UNIQUE (student_id, date),
  FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
  FOREIGN KEY (marked_by_teacher_id) REFERENCES teachers(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_attendance_student ON attendance(student_id, date);

CREATE TABLE IF NOT EXISTS grades (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id    INTEGER NOT NULL,
  subject       TEXT NOT NULL,
  exam_name     TEXT NOT NULL,
  marks         REAL NOT NULL DEFAULT 0,
  max_marks     REAL NOT NULL DEFAULT 100,
  term          TEXT,
  teacher_id    INTEGER,
  updated_at    TEXT NOT NULL,
  UNIQUE (student_id, subject, exam_name),
  FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
  FOREIGN KEY (teacher_id) REFERENCES teachers(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_grades_student ON grades(student_id);

CREATE TABLE IF NOT EXISTS student_feedback (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id  INTEGER NOT NULL,
  teacher_id  INTEGER,
  category    TEXT NOT NULL DEFAULT 'academic',
  message     TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
  FOREIGN KEY (teacher_id) REFERENCES teachers(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_feedback_student ON student_feedback(student_id);

CREATE TABLE IF NOT EXISTS announcements (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  title            TEXT NOT NULL,
  body             TEXT NOT NULL,
  priority         TEXT NOT NULL DEFAULT 'normal'
                   CHECK (priority IN ('normal','important','urgent')),
  audience         TEXT NOT NULL DEFAULT 'all'
                   CHECK (audience IN ('all','students','parents','teachers','class')),
  target_class     TEXT,
  status           TEXT NOT NULL DEFAULT 'published'
                   CHECK (status IN ('draft','published')),
  published_at     TEXT,
  scheduled_for    TEXT,
  created_by       INTEGER,
  created_at       TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS announcements_read (
  announcement_id INTEGER NOT NULL,
  role            TEXT NOT NULL,
  subject_id      INTEGER NOT NULL,
  read_at         TEXT NOT NULL,
  PRIMARY KEY (announcement_id, role, subject_id),
  FOREIGN KEY (announcement_id) REFERENCES announcements(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS notifications (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  role        TEXT NOT NULL,
  subject_id  INTEGER,
  title       TEXT NOT NULL,
  body        TEXT,
  read_at     TEXT,
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS timetable (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  class      TEXT NOT NULL,
  section    TEXT NOT NULL,
  day_of_week INTEGER NOT NULL,
  period     INTEGER NOT NULL,
  start_time TEXT NOT NULL,
  end_time   TEXT NOT NULL,
  subject    TEXT NOT NULL,
  teacher_id INTEGER,
  room       TEXT,
  UNIQUE (class, section, day_of_week, period),
  FOREIGN KEY (teacher_id) REFERENCES teachers(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS teacher_assignments (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  teacher_id INTEGER NOT NULL,
  class      TEXT NOT NULL,
  section    TEXT NOT NULL,
  subject    TEXT NOT NULL,
  is_class_teacher INTEGER NOT NULL DEFAULT 0,
  UNIQUE (teacher_id, class, section, subject),
  FOREIGN KEY (teacher_id) REFERENCES teachers(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS teacher_signup_requests (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  teacher_id  INTEGER NOT NULL,
  teacher_ref TEXT NOT NULL,
  email       TEXT NOT NULL,
  mobile      TEXT,
  status      TEXT NOT NULL DEFAULT 'pending'
              CHECK (status IN ('pending','approved','declined')),
  reason      TEXT,
  created_at  TEXT NOT NULL,
  decided_at  TEXT,
  decided_by  INTEGER,
  FOREIGN KEY (teacher_id) REFERENCES teachers(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_tsr_status ON teacher_signup_requests(status);

CREATE TABLE IF NOT EXISTS otp_verifications (
  id          TEXT PRIMARY KEY,
  purpose     TEXT NOT NULL,
  subject_key TEXT NOT NULL,
  channel     TEXT NOT NULL,
  destination TEXT NOT NULL,
  code_hash   TEXT NOT NULL,
  attempts    INTEGER NOT NULL DEFAULT 0,
  resends     INTEGER NOT NULL DEFAULT 0,
  expires_at  INTEGER NOT NULL,
  consumed_at TEXT,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_otp_key ON otp_verifications(subject_key, purpose);

CREATE TABLE IF NOT EXISTS login_sessions (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  token_hash  TEXT NOT NULL UNIQUE,
  role        TEXT NOT NULL CHECK (role IN ('student','parent','teacher','admin')),
  subject_id  INTEGER NOT NULL,
  ip          TEXT,
  user_agent  TEXT,
  created_at  TEXT NOT NULL,
  expires_at  INTEGER NOT NULL,
  revoked_at  TEXT
);
CREATE INDEX IF NOT EXISTS idx_sessions_subject ON login_sessions(role, subject_id);

CREATE TABLE IF NOT EXISTS audit_logs (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_role TEXT NOT NULL,
  actor_ref  TEXT,
  action     TEXT NOT NULL,
  entity     TEXT,
  entity_id  TEXT,
  detail     TEXT,
  ip         TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at);

/* ------------------------------------------- academic learning modules */

CREATE TABLE IF NOT EXISTS assignments (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  teacher_id    INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
  title         TEXT NOT NULL,
  subject       TEXT NOT NULL,
  class         TEXT NOT NULL,
  section       TEXT NOT NULL,
  semester      TEXT NOT NULL DEFAULT 'Semester 2',
  unit_no       INTEGER,
  chapter       TEXT,
  description   TEXT,
  instructions  TEXT,
  max_marks     INTEGER NOT NULL DEFAULT 10,
  due_at        TEXT NOT NULL,
  allowed_types TEXT NOT NULL DEFAULT 'pdf,jpg,jpeg,png',
  max_files     INTEGER NOT NULL DEFAULT 3,
  allow_late    INTEGER NOT NULL DEFAULT 0,
  allow_resubmit INTEGER NOT NULL DEFAULT 1,
  status        TEXT NOT NULL DEFAULT 'draft'
                CHECK (status IN ('draft','published','closed')),
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_assignments_class ON assignments(class, section, status);
CREATE INDEX IF NOT EXISTS idx_assignments_teacher ON assignments(teacher_id);

CREATE TABLE IF NOT EXISTS assignment_files (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  assignment_id INTEGER NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
  original_name TEXT NOT NULL,
  stored_name   TEXT NOT NULL,
  mime          TEXT NOT NULL,
  size          INTEGER NOT NULL,
  created_at    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_assignment_files ON assignment_files(assignment_id);

CREATE TABLE IF NOT EXISTS assignment_submissions (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  assignment_id INTEGER NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
  student_id    INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  description   TEXT,
  status        TEXT NOT NULL DEFAULT 'submitted'
                CHECK (status IN ('submitted','late','under_evaluation','evaluated','resubmission_requested')),
  marks         REAL,
  feedback      TEXT,
  submitted_at  TEXT NOT NULL,
  evaluated_at  TEXT,
  evaluated_by  INTEGER,
  UNIQUE (assignment_id, student_id)
);
CREATE INDEX IF NOT EXISTS idx_submissions_assignment ON assignment_submissions(assignment_id);
CREATE INDEX IF NOT EXISTS idx_submissions_student ON assignment_submissions(student_id);

CREATE TABLE IF NOT EXISTS submission_files (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  submission_id INTEGER NOT NULL REFERENCES assignment_submissions(id) ON DELETE CASCADE,
  original_name TEXT NOT NULL,
  stored_name   TEXT NOT NULL,
  mime          TEXT NOT NULL,
  size          INTEGER NOT NULL,
  created_at    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_submission_files ON submission_files(submission_id);

CREATE TABLE IF NOT EXISTS study_materials (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  teacher_id    INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
  title         TEXT NOT NULL,
  subject       TEXT NOT NULL,
  class         TEXT NOT NULL,
  section       TEXT,
  department    TEXT,
  semester      TEXT NOT NULL DEFAULT 'Semester 2',
  unit_no       INTEGER,
  chapter_no    INTEGER,
  chapter_name  TEXT,
  description   TEXT,
  original_name TEXT NOT NULL,
  stored_name   TEXT NOT NULL,
  mime          TEXT NOT NULL,
  size          INTEGER NOT NULL,
  status        TEXT NOT NULL DEFAULT 'draft'
                CHECK (status IN ('draft','published')),
  downloads     INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_materials_class ON study_materials(class, section, status);
CREATE INDEX IF NOT EXISTS idx_materials_teacher ON study_materials(teacher_id);

CREATE TABLE IF NOT EXISTS material_content (
  material_id  INTEGER PRIMARY KEY REFERENCES study_materials(id) ON DELETE CASCADE,
  content      TEXT,
  status       TEXT NOT NULL DEFAULT 'pending',
  extracted_at TEXT
);

CREATE TABLE IF NOT EXISTS quizzes (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  material_id     INTEGER REFERENCES study_materials(id) ON DELETE SET NULL,
  teacher_id      INTEGER REFERENCES teachers(id) ON DELETE SET NULL,
  subject         TEXT NOT NULL,
  class           TEXT NOT NULL,
  section         TEXT,
  chapter_no      INTEGER,
  chapter_name    TEXT,
  title           TEXT NOT NULL,
  total_questions INTEGER NOT NULL DEFAULT 10,
  max_score       INTEGER NOT NULL DEFAULT 10,
  approval_status TEXT NOT NULL DEFAULT 'pending'
                  CHECK (approval_status IN ('pending','approved')),
  status          TEXT NOT NULL DEFAULT 'draft'
                  CHECK (status IN ('draft','published')),
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_quizzes_material ON quizzes(material_id);
CREATE INDEX IF NOT EXISTS idx_quizzes_class ON quizzes(class, status, approval_status);

CREATE TABLE IF NOT EXISTS quiz_questions (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  quiz_id     INTEGER NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
  position    INTEGER NOT NULL,
  question    TEXT NOT NULL,
  option_a    TEXT NOT NULL,
  option_b    TEXT NOT NULL,
  option_c    TEXT NOT NULL,
  option_d    TEXT NOT NULL,
  correct     TEXT NOT NULL CHECK (correct IN ('A','B','C','D')),
  explanation TEXT,
  difficulty  TEXT NOT NULL DEFAULT 'medium' CHECK (difficulty IN ('easy','medium','hard'))
);
CREATE INDEX IF NOT EXISTS idx_quiz_questions ON quiz_questions(quiz_id, position);

CREATE TABLE IF NOT EXISTS quiz_attempts (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  quiz_id      INTEGER NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
  student_id   INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  score        INTEGER NOT NULL DEFAULT 0,
  correct_count INTEGER NOT NULL DEFAULT 0,
  incorrect_count INTEGER NOT NULL DEFAULT 0,
  unanswered_count INTEGER NOT NULL DEFAULT 0,
  percentage   REAL NOT NULL DEFAULT 0,
  status       TEXT NOT NULL DEFAULT 'completed',
  started_at   TEXT NOT NULL,
  submitted_at TEXT NOT NULL,
  UNIQUE (quiz_id, student_id)
);
CREATE INDEX IF NOT EXISTS idx_attempts_student ON quiz_attempts(student_id);

CREATE TABLE IF NOT EXISTS quiz_responses (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  attempt_id INTEGER NOT NULL REFERENCES quiz_attempts(id) ON DELETE CASCADE,
  question_id INTEGER NOT NULL REFERENCES quiz_questions(id) ON DELETE CASCADE,
  selected   TEXT,
  is_correct INTEGER NOT NULL DEFAULT 0,
  UNIQUE (attempt_id, question_id)
);

CREATE TABLE IF NOT EXISTS ai_conversations (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  role       TEXT NOT NULL,
  subject_id INTEGER NOT NULL,
  title      TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_conversations ON ai_conversations(role, subject_id);

CREATE TABLE IF NOT EXISTS ai_messages (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id INTEGER NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
  role            TEXT NOT NULL CHECK (role IN ('user','assistant')),
  content         TEXT NOT NULL,
  created_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_messages ON ai_messages(conversation_id, id);

/* ------------------------------------------- teacher-student messaging */

CREATE TABLE IF NOT EXISTS messages (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  sender_role   TEXT NOT NULL CHECK (sender_role IN ('teacher','student')),
  sender_id     INTEGER NOT NULL,
  receiver_role TEXT NOT NULL CHECK (receiver_role IN ('teacher','student')),
  receiver_id   INTEGER NOT NULL,
  body          TEXT NOT NULL,
  read_at       TEXT,
  created_at    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_messages_pair ON messages(sender_role, sender_id, receiver_role, receiver_id, id);
CREATE INDEX IF NOT EXISTS idx_messages_receiver ON messages(receiver_role, receiver_id, read_at);

/* ---------------------------------- daily academic ranking snapshots */

CREATE TABLE IF NOT EXISTS rank_snapshots (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  snapshot_date TEXT NOT NULL,
  score      REAL NOT NULL DEFAULT 0,
  rank       TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (student_id, snapshot_date)
);
CREATE INDEX IF NOT EXISTS idx_rank_snapshots ON rank_snapshots(student_id, snapshot_date);

/* ------------------------------------------ student leave applications
   Information-only: teachers are notified and can read applications.
   There is intentionally no status/decision column — no approve/reject flow. */
CREATE TABLE IF NOT EXISTS leave_applications (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id       INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  start_date       TEXT NOT NULL,
  end_date         TEXT NOT NULL,
  leave_type       TEXT NOT NULL DEFAULT 'Sick Leave',
  reason           TEXT NOT NULL,
  attachment_name  TEXT,
  attachment_stored TEXT,
  created_at       TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_leave_student ON leave_applications(student_id, created_at);
CREATE INDEX IF NOT EXISTS idx_leave_created ON leave_applications(created_at);
`;

db.exec(SCHEMA);

/* ------------------------------------------------- admin management fields
   Added non-destructively to existing databases; fresh databases already get
   students.course etc. from the schema above. Teacher profile columns are new
   on every database because the original schema had nowhere to store them. */
function addColumn(table, column, type) {
  const exists = db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column);
  if (!exists) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
}
['course', 'academic_year', 'semester', 'address', 'emergency_contact_name', 'emergency_contact_mobile', 'profile_photo']
  .forEach((c) => addColumn('students', c, 'TEXT'));
['designation', 'qualification', 'experience', 'joining_date', 'address', 'emergency_contact_name',
 'emergency_contact_mobile', 'profile_photo']
  .forEach((c) => addColumn('teachers', c, 'TEXT'));
addColumn('teachers', 'is_admin', "INTEGER NOT NULL DEFAULT 0");
addColumn('students', 'email_changed_at', 'TEXT');
addColumn('teacher_assignments', 'is_class_teacher', 'INTEGER NOT NULL DEFAULT 0');



/* Class-teacher backfill for existing databases: if a class/section has no
   flagged class teacher yet, flag its earliest teacher assignment. This is
   deterministic (lowest id) and idempotent; administrators can change the
   flag afterwards through Teacher Management (assign endpoint). */
(function backfillClassTeachers() {
  try {
    const groups = db.prepare('SELECT class, section, COUNT(*) AS n, SUM(is_class_teacher) AS flagged FROM teacher_assignments GROUP BY class, section').all();
    groups.forEach((g) => {
      if (!g.flagged) {
        const first = db.prepare('SELECT id FROM teacher_assignments WHERE class = ? AND section = ? ORDER BY id LIMIT 1').get(g.class, g.section);
        if (first) db.prepare('UPDATE teacher_assignments SET is_class_teacher = 1 WHERE id = ?').run(first.id);
      }
    });
  } catch (e) { /* column may not exist on very old DBs before addColumn */ }
})();

const iso = () => new Date().toISOString();
const day = (offset) => {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
};
const nowMs = () => Date.now();

function hashPassword(plain) {
  return bcrypt.hashSync(plain, 12);
}

/* ------------------------------------------------------------------ seed */

const FIRST_NAMES = [
  'Alex', 'Maya', 'Arjun', 'Sofia', 'Noah', 'Priya', 'Ethan', 'Zara', 'Liam', 'Ananya',
  'Lucas', 'Fatima', 'Owen', 'Ishaan', 'Chloe', 'Diego', 'Hana', 'Kabir', 'Emma', 'Rohan',
  'Nora', 'Yusuf', 'Grace', 'Aditya', 'Elena', 'Malik', 'Ivy', 'Reyansh', 'Clara', 'Omar',
  'Lily', 'Vivaan', 'Aurora', 'Samir', 'Ruby', 'Neel', 'Hazel', 'Aarav', 'Jade', 'Tariq',
  'Mila', 'Kian', 'Iris', 'Dev', 'Amara', 'Leo', 'Sara', 'Nikhil', 'Tara', 'Jonah',
];
const LAST_NAMES = [
  'Rivera', 'Kapoor', 'Mehta', 'Bennett', 'Fischer', 'Sharma', 'Cole', 'Ahmed', 'Brennan', 'Iyer',
  'Moreau', 'Sheikh', 'Walsh', 'Verma', 'Dubois', 'Alvarez', 'Sato', 'Khan', 'Hayes', 'Nair',
  'Lindqvist', 'Malik', 'Okafor', 'Rao', 'Petrova', 'Johnson', 'Chen', 'Gupta', 'Novak', 'Haddad',
  'Turner', 'Reddy', 'Silva', 'Ali', 'Kowalski', 'Menon', 'Bauer', 'Joshi', 'Costa', 'Rahman',
  'Andersen', 'Bose', 'Flores', 'Pillai', 'Mbeki', 'Kim', 'Das', 'Chopra', 'Aziz', 'Weber',
];

const SUBJECTS_BY_DEPT = {
  Science: ['Mathematics', 'Physics', 'Chemistry', 'Computer Science'],
  Commerce: ['Accountancy', 'Business Studies', 'Economics', 'Mathematics'],
  Humanities: ['History', 'Geography', 'Political Science', 'English'],
};

const CLASSES = ['Grade 9', 'Grade 10', 'Grade 11', 'Grade 12'];
const DEPARTMENTS = Object.keys(SUBJECTS_BY_DEPT);

const TEACHER_SEED = [
  ['T-1001', 'Dr. Elena Vance', 'elena.vance@oakridge.edu', '9811100001', 'Mathematics', 'approved'],
  ['T-1002', 'Prof. Marcus Chen', 'marcus.chen@oakridge.edu', '9811100002', 'Science', 'approved'],
  ['T-1003', 'Priya Nair', 'priya.nair@oakridge.edu', '9811100003', 'Commerce', 'approved'],
  ['T-1004', 'Samuel Okafor', 'samuel.okafor@oakridge.edu', '9811100004', 'Humanities', 'approved'],
  ['T-1005', 'Aisha Rahman', 'aisha.rahman@oakridge.edu', '9811100005', 'Science', 'approved'],
  ['T-1006', 'Daniel Kim', 'daniel.kim@oakridge.edu', '9811100006', 'Mathematics', 'approved'],
  ['T-1007', 'Grace Mbeki', 'grace.mbeki@oakridge.edu', '9811100007', 'Commerce', 'approved'],
  ['T-1008', 'Hassan Ali', 'hassan.ali@oakridge.edu', '9811100008', 'Humanities', 'approved'],
  ['T-1009', 'Ritu Chopra', 'ritu.chopra@oakridge.edu', '9811100009', 'Science', 'pending'],
  ['T-1010', 'Victor Silva', 'victor.silva@oakridge.edu', '9811100010', 'Commerce', 'pending'],
];

function seed() {
  const row = db.prepare('SELECT COUNT(*) AS c FROM students').get();
  if (row.c > 0) return;

  const now = iso();

  // No demo administrator is seeded: the only administrator is the account
  // configured through ADMIN_EMAIL / ADMIN_PASSWORD (see ensureSuperAdmin).

  // Teachers (first one is activated so the demo teacher dashboard is reachable)
  const insTeacher = db.prepare(
    `INSERT INTO teachers (teacher_id, name, email, mobile, department, password_hash,
       account_status, approval_status, created_at) VALUES (?,?,?,?,?,?,?,?,?)`
  );
  TEACHER_SEED.forEach(([tid, name, email, mobile, dept, approval], i) => {
    const active = i === 0;
    insTeacher.run(
      tid, name, email, mobile, dept,
      active ? hashPassword('Teacher@12345') : null,
      active ? 'active' : 'inactive',
      approval, now
    );
  });
  const teacherIds = db.prepare('SELECT id, teacher_id, name, department FROM teachers').all();
  const byTeacherId = Object.fromEntries(teacherIds.map((t) => [t.teacher_id, t]));

  // 50 students
  const insStudent = db.prepare(
    `INSERT INTO students (registration_no, admission_no, name, dob, class, section, department,
      mobile, parent_mobile, parent_name, parent_relationship, email, password_hash, account_status, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
  );
  const insParent = db.prepare(
    `INSERT INTO parents (parent_id, student_registration_no, name, mobile, relationship, account_status, created_at)
     VALUES (?,?,?,?,?,?,?)`
  );

  const students = [];
  for (let i = 0; i < 50; i += 1) {
    const idx = i + 1;
    const reg = `OAK-2026-${String(idx).padStart(4, '0')}`;
    const adm = `ADM-2026-${String(idx).padStart(4, '0')}`;
    const first = i === 0 ? 'Alex' : FIRST_NAMES[i % FIRST_NAMES.length];
    const last = i === 0 ? 'Rivera' : LAST_NAMES[i % LAST_NAMES.length];
    const cls = CLASSES[(Math.floor(i / 13) + 2) % CLASSES.length];
    const section = i % 2 === 0 ? 'A' : 'B';
    const department = DEPARTMENTS[i % DEPARTMENTS.length];
    const mobile = `98000${String(idx).padStart(5, '0')}`;
    const parentMobile = `97000${String(idx).padStart(5, '0')}`;
    const dob = `${2006 + (i % 4)}-${String((i % 12) + 1).padStart(2, '0')}-${String((i % 27) + 1).padStart(2, '0')}`;
    const parentName = `${i === 0 ? 'Miguel' : FIRST_NAMES[(i + 7) % FIRST_NAMES.length]} ${last}`;
    const relationship = i % 3 === 0 ? 'Mother' : i % 3 === 1 ? 'Father' : 'Guardian';
    insStudent.run(
      reg, adm, `${first} ${last}`, dob, cls, section, department,
      mobile, parentMobile, parentName, relationship,
      `${first.toLowerCase()}.${last.toLowerCase()}${idx}@oakridge.edu`,
      null, 'inactive', now
    );
    students.push({ id: Number(db.prepare('SELECT last_insert_rowid() AS id').get().id), reg, cls, section, department, name: `${first} ${last}` });
    insParent.run(`P-${String(idx).padStart(4, '0')}`, reg, parentName, parentMobile, relationship, 'active', now);
  }

  // Teacher assignments: cover every class/section/department combination for the core subjects.
  const insAssignment = db.prepare(
    'INSERT OR IGNORE INTO teacher_assignments (teacher_id, class, section, subject) VALUES (?,?,?,?)'
  );
  const assignmentPlan = [
    ['T-1001', 'Mathematics'],
    ['T-1006', 'Mathematics'],
    ['T-1002', 'Physics'],
    ['T-1005', 'Chemistry'],
    ['T-1002', 'Computer Science'],
    ['T-1003', 'Accountancy'],
    ['T-1007', 'Business Studies'],
    ['T-1003', 'Economics'],
    ['T-1004', 'History'],
    ['T-1008', 'Geography'],
    ['T-1008', 'Political Science'],
    ['T-1004', 'English'],
  ];
  CLASSES.forEach((cls, ci) => {
    ['A', 'B'].forEach((section, si) => {
      assignmentPlan.forEach(([tid, subject], ai) => {
        const teacher = byTeacherId[tid];
        if (!teacher) return;
        // Rotate so each class/section sees a stable, varied set.
        if ((ai + ci + si) % 3 === 0) {
          insAssignment.run(teacher.id, cls, section, subject);
        }
      });
    });
  });

  // Designate one class teacher per class/section (earliest assignment) so
  // student leave applications route only to that teacher. Admins can change
  // this flag later via the teacher assignment endpoint.
  ['Grade 9','Grade 10','Grade 11','Grade 12'].forEach((cls) => {
    ['A','B'].forEach((section) => {
      const first = db.prepare('SELECT id FROM teacher_assignments WHERE class = ? AND section = ? ORDER BY id LIMIT 1').get(cls, section);
      if (first) db.prepare('UPDATE teacher_assignments SET is_class_teacher = 1 WHERE id = ?').run(first.id);
    });
  });

  // Timetable for each class/section, Monday(1) to Friday(5), 6 periods.
  const insSlot = db.prepare(
    `INSERT OR IGNORE INTO timetable (class, section, day_of_week, period, start_time, end_time, subject, teacher_id, room)
     VALUES (?,?,?,?,?,?,?,?,?)`
  );
  const periods = [
    ['08:30', '09:20'], ['09:30', '10:20'], ['10:30', '11:20'],
    ['12:10', '13:00'], ['13:15', '14:05'], ['14:15', '15:05'],
  ];
  CLASSES.forEach((cls, ci) => {
    ['A', 'B'].forEach((section, si) => {
      const pool = SUBJECTS_BY_DEPT[DEPARTMENTS[(ci + si) % DEPARTMENTS.length]];
      for (let d = 1; d <= 5; d += 1) {
        periods.forEach(([start, end], p) => {
          const subject = pool[(ci + si + d + p) % pool.length];
          // Keep the timetable consistent with teacher assignments so a teacher's
          // "today" list is exactly the classes they are assigned to.
          const assigned = db
            .prepare('SELECT teacher_id FROM teacher_assignments WHERE class = ? AND section = ? AND subject = ? LIMIT 1')
            .get(cls, section, subject);
          const fallback = teacherIds.find((t) => t.department === DEPARTMENTS[(ci + si) % DEPARTMENTS.length]);
          const teacherId = assigned ? assigned.teacher_id : (fallback ? fallback.id : null);
          insSlot.run(cls, section, d, p + 1, start, end, subject, teacherId, `Room ${200 + ci * 10 + si * 3 + p}`);
        });
      }
    });
  });

  // Attendance for the last 45 weekdays.
  const insAttendance = db.prepare(
    `INSERT OR REPLACE INTO attendance (student_id, date, status, marked_by_teacher_id, updated_at)
     VALUES (?,?,?,?,?)`
  );
  const attendanceMarkTeacher = byTeacherId['T-1001'].id;
  let dayOffset = 0;
  let weekdays = 0;
  while (weekdays < 45 && dayOffset > -120) {
    const date = day(-dayOffset);
    const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
    if (dow !== 0 && dow !== 6) {
      weekdays += 1;
      students.forEach((s, si) => {
        // Deterministic pseudo-random pattern keeps demo data stable.
        const seedVal = (si * 37 + weekdays * 17) % 100;
        let status = 'present';
        if (seedVal < 75) status = 'present';
        else if (seedVal < 88) status = 'absent';
        else if (seedVal < 94) status = 'late';
        else status = 'excused';
        insAttendance.run(s.id, date, status, attendanceMarkTeacher, now);
      });
    }
    dayOffset += 1;
  }

  // Grades — two exams per subject.
  const insGrade = db.prepare(
    `INSERT OR REPLACE INTO grades (student_id, subject, exam_name, marks, max_marks, term, teacher_id, updated_at)
     VALUES (?,?,?,?,?,?,?,?)`
  );
  students.forEach((s, si) => {
    const subjects = SUBJECTS_BY_DEPT[s.department];
    subjects.forEach((subject, subIdx) => {
      const teacher = teacherIds.find((t) => t.department === s.department) || teacherIds[0];
      [['Midterm', 100], ['Unit Test 2', 50]].forEach(([exam, max], examIdx) => {
        const base = 55 + ((si * 13 + subIdx * 7 + examIdx * 11) % 40);
        insGrade.run(s.id, subject, exam, Math.min(max, Math.round((base / 100) * max)), max, 'Term 2', teacher.id, now);
      });
    });
  });

  // Feedback
  const insFeedback = db.prepare(
    'INSERT INTO student_feedback (student_id, teacher_id, category, message, created_at) VALUES (?,?,?,?,?)'
  );
  const feedbackTemplate = [
    ['academic', 'Strong analytical work in class. Focus on showing intermediate steps in long-form problems.'],
    ['behaviour', 'Consistent participation and a positive influence during group activities.'],
    ['academic', 'Reading comprehension is improving. Additional practice with numerical questions is recommended.'],
  ];
  for (let i = 0; i < 12; i += 1) {
    const s = students[i * 3 % students.length];
    const tpl = feedbackTemplate[i % feedbackTemplate.length];
    const teacher = teacherIds[i % teacherIds.length];
    insFeedback.run(s.id, teacher.id, tpl[0], tpl[1], iso());
  }

  // Announcements
  const insAnn = db.prepare(
    `INSERT INTO announcements (title, body, priority, audience, target_class, status, published_at, scheduled_for, created_by, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?)`
  );
  const annSeed = [
    ['Midterm Examination Schedule Released', 'The Term 2 midterm examination timetable is now available. Examinations begin on the 18th. Please review your subject schedule in the timetable section and arrive 15 minutes early.', 'important', 'all', null, 'published', iso(), null],
    ['Robotics Regional Qualifier', 'Team briefing today at 4:00 PM in Innovation Hall. All registered participants must bring their project logbooks.', 'urgent', 'students', null, 'published', iso(), null],
    ['Parent–Teacher Conference', 'Parent–teacher conferences for Grade 11 will be held next Saturday from 9:00 AM to 1:00 PM. Slots can be booked through your class teacher.', 'normal', 'parents', null, 'published', iso(), null],
    ['Grade 12 Practical Assessments', 'Grade 12 science practical assessments will run across three sessions in Lab B2. Lab coats are mandatory.', 'important', 'class', 'Grade 12', 'published', iso(), null],
    ['Staff Curriculum Review', 'Department heads will meet on Friday to finalise the Term 3 curriculum map. Submit proposed changes by Thursday.', 'normal', 'teachers', null, 'published', iso(), null],
    ['Annual Sports Day', 'Annual Sports Day will be held at the north ground. House captains should submit participant lists to the sports office.', 'normal', 'all', null, 'published', iso(), null],
  ];
  annSeed.forEach(([title, body, priority, audience, targetClass, status, published, scheduled]) => {
    insAnn.run(title, body, priority, audience, targetClass, status, published, scheduled, 1, iso());
  });

  // Pending teacher signup requests so the admin approval queue is not empty.
  const insReq = db.prepare(
    `INSERT INTO teacher_signup_requests (teacher_id, teacher_ref, email, mobile, status, created_at)
     VALUES (?,?,?,?,?,?)`
  );
  ['T-1009', 'T-1010'].forEach((tid) => {
    const t = byTeacherId[tid];
    if (t) insReq.run(t.id, tid, TEACHER_SEED.find((x) => x[0] === tid)[2], t.mobile || '', 'pending', iso());
  });

  db.prepare(
    'INSERT INTO audit_logs (actor_role, actor_ref, action, entity, entity_id, detail, ip, created_at) VALUES (?,?,?,?,?,?,?,?)'
  ).run('system', 'seed', 'database.seeded', 'database', DB_FILE, 'Created demo dataset with 50 students', '127.0.0.1', now);
}

seed();

/* ------------------------------------------------- learning demo content */

/** Minimal valid single-page PDF so the reader and text extraction have a
 *  real file to work with in the demo dataset. */
function demoPdf(text) {
  const clean = String(text).replace(/[\\()]/g, '');
  const stream = `BT /F1 10 Tf 40 750 Td 13 TL (${clean.slice(0, 85)}) Tj T* (${clean.slice(85, 170)}) Tj T* (${clean.slice(170, 255)}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

const QUADRATIC_TEXT = 'A quadratic equation has the form ax squared plus bx plus c equals zero where a is not zero. '
  + 'The discriminant b squared minus four ac decides the nature of the roots: positive gives two distinct real roots, '
  + 'zero gives one repeated real root, and negative gives two complex roots. The roots can be found with the quadratic formula '
  + 'x equals minus b plus or minus the square root of the discriminant divided by two a. The sum of the roots is minus b over a '
  + 'and the product is c over a. Completing the square rewrites the equation in vertex form and reveals the turning point of the parabola. '
  + 'A quadratic always represents a parabola, opening upward when a is positive and downward when a is negative.';

function seedLearning() {
  const materialCount = Number(db.prepare('SELECT COUNT(*) AS c FROM study_materials').get().c || 0);
  if (materialCount > 0) return;
  const teacher = db.prepare("SELECT * FROM teachers WHERE teacher_id = 'T-1001'").get();
  const student = db.prepare("SELECT * FROM students WHERE registration_no = 'OAK-2026-0027'").get();
  if (!teacher || !student) return;

  const dir = path.join(DATA_DIR, 'uploads', 'materials');
  fs.mkdirSync(dir, { recursive: true });
  const now = iso();
  const inDays = (offset) => new Date(Date.now() + offset * 86400000).toISOString();

  db.prepare(
    `INSERT INTO assignments (teacher_id, title, subject, class, section, semester, unit_no, chapter,
       description, instructions, max_marks, due_at, allowed_types, max_files, allow_late, allow_resubmit,
       status, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
  ).run(
    teacher.id, 'Quadratic equations — practice set', 'Mathematics', 'Grade 9', 'A', 'Semester 2', 1, 'Chapter 1',
    'Solve the exercise questions and upload your worked solutions.',
    'Show every step. Photographs of handwritten work are accepted.',
    10, inDays(5), 'pdf,jpg,jpeg,png', 3, 0, 1, 'published', now, now
  );
  db.prepare(
    `INSERT INTO assignments (teacher_id, title, subject, class, section, semester, unit_no, chapter,
       description, instructions, max_marks, due_at, allowed_types, max_files, allow_late, allow_resubmit,
       status, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
  ).run(
    teacher.id, 'Linear graphs — lab record', 'Mathematics', 'Grade 9', 'A', 'Semester 2', 2, 'Chapter 2',
    'Plot the given equations on graph paper and explain the gradients.',
    'Upload a single PDF of your lab record.',
    20, inDays(12), 'pdf,jpg,jpeg,png', 2, 1, 1, 'published', now, now
  );

  const materials = [
    ['Quadratic equations — chapter notes', 'Mathematics', 1, 1, 'Quadratic equations', QUADRATIC_TEXT, 'Covers the quadratic formula, discriminant and root properties.'],
    ['Linear graphs — revision notes', 'Mathematics', 2, 2, 'Linear graphs', 'A linear equation gives a straight line graph of the form y equals mx plus c. The gradient m measures how steep the line is and c is the y intercept. Parallel lines share the same gradient while perpendicular gradients multiply to minus one.', 'Gradients, intercepts and parallel lines.'],
    ['Motion in one dimension — formula sheet', 'Physics', 1, 1, 'Motion', 'Speed is distance divided by time and velocity adds direction. Acceleration is the change in velocity divided by the time taken. The three equations of motion relate initial velocity, final velocity, acceleration, displacement and time for uniform acceleration.', 'Key motion formulae for revision.'],
  ];

  const materialIds = [];
  materials.forEach(([title, subject, unit, chapterNo, chapterName, text, description], i) => {
    const storedName = `materials/seed-${i + 1}.pdf`;
    const buffer = demoPdf(text);
    fs.writeFileSync(path.join(DATA_DIR, 'uploads', storedName), buffer, { mode: 0o600 });
    const result = db.prepare(
      `INSERT INTO study_materials (teacher_id, title, subject, class, section, department, semester,
         unit_no, chapter_no, chapter_name, description, original_name, stored_name, mime, size,
         status, downloads, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
    ).run(
      teacher.id, title, subject, 'Grade 9', 'A', teacher.department, 'Semester 2', unit, chapterNo, chapterName,
      description, `${chapterName.replace(/\s+/g, '-').toLowerCase()}.pdf`, storedName,
      'application/pdf', buffer.length, 'published', 0, now, now
    );
    const materialId = Number(result.lastInsertRowid);
    materialIds.push(materialId);
    db.prepare('INSERT OR REPLACE INTO material_content (material_id, content, status, extracted_at) VALUES (?,?,?,?)').run(
      materialId, text, 'extracted', now
    );
  });

  const quiz = db.prepare(
    `INSERT INTO quizzes (material_id, teacher_id, subject, class, section, chapter_no, chapter_name,
       title, total_questions, max_score, approval_status, status, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,'approved','published',?,?)`
  ).run(
    materialIds[0], teacher.id, 'Mathematics', 'Grade 9', 'A', 1, 'Quadratic equations',
    'Chapter 1 · Quadratic equations practice quiz', 10, 10, now, now
  );
  const quizId = Number(quiz.lastInsertRowid);

  const questions = [
    ['What is the standard form of a quadratic equation?', ['ax + b = 0', 'ax² + bx + c = 0, a ≠ 0', 'a/x + b = 0', 'ax³ + bx² + c = 0'], 'B'],
    ['Which expression is the discriminant?', ['b² − 4ac', '2a/b', '−b/a', 'c/a'], 'A'],
    ['If the discriminant is zero, the roots are…', ['two distinct real roots', 'two complex roots', 'one repeated real root', 'no roots exist'], 'C'],
    ['If the discriminant is negative, the roots are…', ['real and equal', 'complex', 'both zero', 'always positive'], 'B'],
    ['The sum of the roots of ax² + bx + c = 0 is…', ['−b/a', 'b/a', 'c/a', '−c/a'], 'A'],
    ['The product of the roots is…', ['−b/a', 'c/a', '−c/a', 'b/a'], 'B'],
    ['The graph of a quadratic is called a…', ['straight line', 'circle', 'parabola', 'hyperbola'], 'C'],
    ['When a > 0 the parabola opens…', ['upward', 'downward', 'left', 'right'], 'A'],
    ['Which method rewrites a quadratic in vertex form?', ['factorising', 'completing the square', 'long division', 'substitution'], 'B'],
    ['How many real roots does x² − 6x + 9 = 0 have?', ['two distinct', 'one repeated', 'none', 'three'], 'B'],
  ];
  const insertQuestion = db.prepare(
    `INSERT INTO quiz_questions (quiz_id, position, question, option_a, option_b, option_c, option_d,
       correct, explanation, difficulty) VALUES (?,?,?,?,?,?,?,?,?,?)`
  );
  questions.forEach(([question, options, correct], i) => {
    insertQuestion.run(
      quizId, i + 1, question, options[0], options[1], options[2], options[3], correct,
      correct === 'A' ? 'This is the standard result from the chapter.' : 'Review the chapter summary for this result.',
      i < 3 ? 'easy' : i < 7 ? 'medium' : 'hard'
    );
  });

  // Physics content for Grade 11 A so the default demo student (OAK-2026-0001)
  // also lands on a populated learning dashboard.
  const physicsTeacher = db.prepare("SELECT * FROM teachers WHERE teacher_id = 'T-1002'").get();
  if (physicsTeacher) {
    db.prepare(
      `INSERT INTO assignments (teacher_id, title, subject, class, section, semester, unit_no, chapter,
         description, instructions, max_marks, due_at, allowed_types, max_files, allow_late, allow_resubmit,
         status, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
    ).run(
      physicsTeacher.id, 'Motion graphs — worksheet', 'Physics', 'Grade 11', 'A', 'Semester 2', 1, 'Chapter 1 · Motion',
      'Interpret the given distance-time and velocity-time graphs.',
      'Answer on paper, photograph your work and upload a PDF.',
      15, inDays(4), 'pdf,jpg,jpeg,png', 3, 0, 1, 'published', now, now
    );

    const motionText = 'Motion in a straight line is described by displacement, velocity and acceleration. '
      + 'Speed is the distance travelled per unit time while velocity also includes direction. Acceleration is the rate of change of velocity. '
      + 'For uniform acceleration the equations of motion relate initial velocity u, final velocity v, acceleration a, displacement s and time t. '
      + 'On a distance-time graph the gradient is speed; on a velocity-time graph the gradient is acceleration and the area under the line is displacement. '
      + 'A body at rest stays at rest unless acted on by a resultant force, and distance and displacement differ because displacement is a vector.';
    const physicsStored = 'materials/seed-4.pdf';
    const physicsBuffer = demoPdf(motionText);
    fs.writeFileSync(path.join(DATA_DIR, 'uploads', physicsStored), physicsBuffer, { mode: 0o600 });
    const physicsMaterial = Number(db.prepare(
      `INSERT INTO study_materials (teacher_id, title, subject, class, section, department, semester,
         unit_no, chapter_no, chapter_name, description, original_name, stored_name, mime, size,
         status, downloads, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
    ).run(
      physicsTeacher.id, 'Motion in one dimension — chapter notes', 'Physics', 'Grade 11', 'A',
      physicsTeacher.department, 'Semester 2', 1, 1, 'Motion', 'Speed, velocity, acceleration and motion graphs.',
      'motion-notes.pdf', physicsStored, 'application/pdf', physicsBuffer.length, 'published', 0, now, now
    ).lastInsertRowid);
    db.prepare('INSERT OR REPLACE INTO material_content (material_id, content, status, extracted_at) VALUES (?,?,?,?)').run(
      physicsMaterial, motionText, 'extracted', now
    );

    const physicsQuiz = Number(db.prepare(
      `INSERT INTO quizzes (material_id, teacher_id, subject, class, section, chapter_no, chapter_name,
         title, total_questions, max_score, approval_status, status, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,'approved','published',?,?)`
    ).run(
      physicsMaterial, physicsTeacher.id, 'Physics', 'Grade 11', 'A', 1, 'Motion',
      'Chapter 1 · Motion practice quiz', 10, 10, now, now
    ).lastInsertRowid);

    const physicsQuestions = [
      ['What is the SI unit of acceleration?', ['m/s', 'm/s²', 'N', 'kg·m'], 'B'],
      ['On a distance-time graph, the gradient represents…', ['acceleration', 'speed', 'force', 'mass'], 'B'],
      ['The area under a velocity-time graph gives…', ['acceleration', 'displacement', 'force', 'speed'], 'B'],
      ['Which quantity is a vector?', ['speed', 'distance', 'displacement', 'mass'], 'C'],
      ['Acceleration is defined as…', ['distance ÷ time', 'change in velocity ÷ time', 'force × mass', 'velocity × time'], 'B'],
      ['A body moving with constant velocity has acceleration…', ['zero', 'equal to velocity', 'negative', 'increasing'], 'A'],
      ['Which equation of motion is correct for uniform acceleration?', ['v = u + at', 'v = u × at', 's = u + at', 'v = u − s'], 'A'],
      ['If a car speeds up from 0 to 20 m/s in 4 s, its acceleration is…', ['4 m/s²', '5 m/s²', '80 m/s²', '0.2 m/s²'], 'B'],
      ['Distance is best described as…', ['a vector with direction', 'the total path length travelled', 'always equal to displacement', 'measured in seconds'], 'B'],
      ['A horizontal velocity-time line means the object…', ['accelerates', 'decelerates', 'moves with constant velocity', 'is at rest'], 'C'],
    ];
    const insertPhysics = db.prepare(
      `INSERT INTO quiz_questions (quiz_id, position, question, option_a, option_b, option_c, option_d,
         correct, explanation, difficulty) VALUES (?,?,?,?,?,?,?,?,?,?)`
    );
    physicsQuestions.forEach(([question, options, correct], i) => {
      insertPhysics.run(
        physicsQuiz, i + 1, question, options[0], options[1], options[2], options[3], correct,
        'Refer to the motion chapter notes for this result.', i < 3 ? 'easy' : i < 8 ? 'medium' : 'hard'
      );
    });
  }

  db.prepare(
    'INSERT INTO audit_logs (actor_role, actor_ref, action, entity, entity_id, detail, ip, created_at) VALUES (?,?,?,?,?,?,?,?)'
  ).run('system', 'seed', 'database.seeded', 'learning', 'demo', 'Created demo assignments, chapter PDFs and practice quizzes', '127.0.0.1', now);

  void student;
}

seedLearning();

/* ------------------------------------------------- authorized administrator
   The single authorized admin signs in through the Teacher login page.
   Their identity is decided here, in the backend: the configured email
   (ADMIN_EMAIL) is matched to a teachers row flagged is_admin = 1, and a
   linked admins row gives that account the existing admin privileges.
   The password arrives only from the server environment and is stored
   solely as a bcrypt hash. Rotating ADMIN_PASSWORD in .env and restarting
   updates the stored hash on the next boot. */
function ensureSuperAdmin() {
  const email = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = String(process.env.ADMIN_PASSWORD || '');
  if (!email || !password) return null;

  const teacherId = String(process.env.ADMIN_TEACHER_ID || 'ADM-001').trim() || 'ADM-001';
  const name = String(process.env.ADMIN_NAME || 'Administrator').trim() || 'Administrator';
  const hash = hashPassword(password);
  const now = iso();

  let teacher = db.prepare('SELECT * FROM teachers WHERE email = ? COLLATE NOCASE').get(email)
    || db.prepare('SELECT * FROM teachers WHERE teacher_id = ? COLLATE NOCASE').get(teacherId);
  if (teacher) {
    db.prepare(
      `UPDATE teachers SET email = ?, name = ?, password_hash = ?, is_admin = 1,
         account_status = 'active', approval_status = 'approved',
         department = COALESCE(department, 'Administration'),
         designation = COALESCE(designation, 'Administrator')
       WHERE id = ?`
    ).run(email, name, hash, teacher.id);
  } else {
    const info = db.prepare(
      `INSERT INTO teachers (teacher_id, name, email, mobile, department, designation, password_hash,
         account_status, approval_status, is_admin, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`
    ).run(teacherId, name, email, null, 'Administration', 'Administrator', hash, 'active', 'approved', 1, now);
    teacher = db.prepare('SELECT * FROM teachers WHERE id = ?').get(Number(info.lastInsertRowid));
  }

  const admin = db.prepare('SELECT * FROM admins WHERE email = ? COLLATE NOCASE').get(email);
  if (admin) {
    db.prepare("UPDATE admins SET name = ?, password_hash = ?, permissions = 'all' WHERE id = ?")
      .run(name, hash, admin.id);
  } else {
    let adminId = teacherId;
    if (db.prepare('SELECT id FROM admins WHERE admin_id = ?').get(adminId)) adminId = `ADM-${teacher.id}`;
    db.prepare(
      'INSERT INTO admins (admin_id, name, email, password_hash, permissions, created_at) VALUES (?,?,?,?,?,?)'
    ).run(adminId, name, email, hash, 'all', now);
  }
  return teacher;
}

ensureSuperAdmin();

module.exports = { db, hashPassword, iso, nowMs, DB_FILE, ensureSuperAdmin };
