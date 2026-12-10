'use strict';

/**
 * Renders each authenticated dashboard in a DOM harness with a stubbed API and
 * asserts that the shared shell + page script produce real content without
 * throwing. Catches template/selector regressions that a syntax check misses.
 *
 *   node tests/ui-smoke.js
 */

const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');

const ANNOUNCEMENT = {
  id: 1,
  title: 'Midterm Examination Schedule Released',
  body: 'The Term 2 midterm timetable is available.',
  priority: 'important',
  audience: 'all',
  target_class: null,
  status: 'published',
  published_at: new Date().toISOString(),
  created_at: new Date().toISOString(),
  read: false,
};

const STUDENT = {
  id: 1,
  name: 'Alex Rivera',
  registration_no: 'OAK-2026-0001',
  admission_no: 'ADM-2026-0001',
  class: 'Grade 11',
  section: 'A',
  department: 'Science',
  email: 'alex@oakridge.edu',
  mobile: '9800000001',
  parent_name: 'Miguel Rivera',
  parent_mobile: '9700000001',
  parent_relationship: 'Mother',
  account_status: 'active',
  dob: '2006-01-01',
  created_at: new Date().toISOString(),
};

const OVERVIEW = {
  student: STUDENT,
  attendance: {
    present: 40, absent: 3, late: 1, excused: 1, total: 45, attended: 42, percent: 93.3,
    warning: false, recentAbsences: [{ date: '2026-12-01', status: 'absent' }],
  },
  grades: {
    subjects: [{ subject: 'Mathematics', percent: 88, grade: 'A', remark: 'Excellent', exams: [{ exam_name: 'Midterm', marks: 88, max_marks: 100, percent: 88 }] }],
    overallPercent: 88,
    overallGrade: 'A',
  },
  feedback: [{ id: 1, message: 'Strong analytical work.', category: 'academic', teacher_name: 'Dr. Elena Vance', created_at: new Date().toISOString() }],
  announcements: [ANNOUNCEMENT],
  timetable: [{ id: 1, class: 'Grade 11', section: 'A', day_of_week: 1, period: 1, start_time: '08:30', end_time: '09:20', subject: 'Mathematics', teacher_name: 'Dr. Elena Vance', room: 'Room 304' }],
  guardian: null,
  read_only: false,
};

const TEACHER = {
  id: 1, teacher_id: 'T-1001', name: 'Dr. Elena Vance', email: 'elena.vance@oakridge.edu',
  mobile: '9811100001', department: 'Mathematics', account_status: 'active', approval_status: 'approved',
  created_at: new Date().toISOString(),
  assignments: [{ id: 1, teacher_id: 1, class: 'Grade 11', section: 'A', subject: 'Mathematics' }],
  classes: ['Grade 11 A'], subjects: ['Mathematics'],
};

const ADMIN = { id: 1, admin_id: 'ADM-001', name: 'Dr. Naomi Whitfield', email: 'admin@oakridge.edu', permissions: 'all', created_at: new Date().toISOString() };

function routesFor(role) {
  const routes = {
    '/api/auth/session': {
      authenticated: true,
      role,
      profile: role === 'student' ? STUDENT
          : role === 'teacher' ? TEACHER : ADMIN,
      redirect: `/portal/${role}/dashboard.html`,
    },
    '/api/notifications': { notifications: [], unread: 0 },
    '/api/announcements': { announcements: [ANNOUNCEMENT], unread: 1 },
    '/api/me': { role, profile: STUDENT },
    '/api/student/overview': OVERVIEW,
    '/api/teacher/overview': {
      teacher: TEACHER,
      assignments: TEACHER.assignments,
      classes: ['Grade 11 · A'],
      classAverages: [{ label: 'Grade 11 · A', attendance: 93.3 }],
      studentCount: 7,
      todayClasses: [{ subject: 'Mathematics', class: 'Grade 11', section: 'A', start_time: '08:30', room: 'Room 304' }],
      upcomingClasses: [],
      announcements: [ANNOUNCEMENT],
      unreadAnnouncements: 1,
      studentsWithoutFeedback: 2,
    },
    '/api/teacher/timetable': { slots: [{ day_of_week: 1, period: 1, start_time: '08:30', end_time: '09:20', subject: 'Mathematics', class: 'Grade 11', section: 'A', room: 'Room 304' }] },
    '/api/teacher/roster': { students: [{ ...STUDENT, attendance: 93.3, absences: 3, average: 88, grade: 'A' }] },
    '/api/admin/overview': {
      stats: { totalStudents: 50, activeStudents: 12, inactiveStudents: 38, totalTeachers: 10, activeStaff: 2, pendingApprovals: 2, totalClasses: 8, attendancePercent: 87, presentMarks: 1688, absentMarks: 293 },
      byClass: [{ class: 'Grade 11', section: 'A', students: 7, attendance: 87 }],
      recentActivity: [{ id: 1, actor_role: 'admin', action: 'student.created', detail: 'Test student', created_at: new Date().toISOString() }],
      notifications: [{ id: 1, title: 'Teacher signup request', body: 'Awaiting approval', created_at: new Date().toISOString() }],
      announcements: [ANNOUNCEMENT],
    },
    '/api/admin/meta': { classes: ['Grade 9', 'Grade 10', 'Grade 11', 'Grade 12'], sections: ['A', 'B'], departments: ['Science', 'Commerce', 'Humanities'], subjects: ['Mathematics'] },
    '/api/admin/students': { students: [{ ...STUDENT, has_password: true, attendance: 93.3 }] },
    '/api/admin/teachers': { teachers: [TEACHER] },
    '/api/admin/requests': { requests: [], history: [], pending: 0 },
    '/api/admin/announcements': { announcements: [{ ...ANNOUNCEMENT, id: 1 }] },
    '/api/admin/attendance': { byClass: [{ class: 'Grade 11', section: 'A', marks: 45, present: 40, absent: 3 }], low: [], absences: [] },
    '/api/admin/academics': { subjects: [{ subject: 'Mathematics', students: 10, average: 81 }], byClass: [{ class: 'Grade 11', average: 81 }], exams: [{ exam_name: 'Midterm', entries: 10, average: 81 }] },
    '/api/admin/audit': { logs: [] },
    '/api/admin/sessions': { sessions: [] },
    '/api/assignments': { assignments: [] },
    '/api/materials': { materials: [], quizzes: [] },
    '/api/quizzes': { quizzes: [] },
    '/api/academic/meta': { assignments: [] },
    '/api/ai/status': { configured: false, provider: 'NVIDIA Nemotron', model: 'test' },
    '/api/admin/learning': { assignmentStats: { total: 0, published: 0, submissions: 0, evaluated: 0 }, assignments: [], materialStats: { total: 0, published: 0, downloads: 0 }, materials: [], quizStats: { total: 0, pending: 0, published: 0, average: 0, attempts: 0 }, quizzes: [] },
    '/api/student/ranking': { categories: [{ rank: 'Bronze', min: 0, icon: 'military_tech', color: '#B87942', bg: '#EBD7BC', count: 12 }, { rank: 'Silver', min: 50, icon: 'military_tech', color: '#7C8798', bg: '#E9EDF2', count: 9 }, { rank: 'Gold', min: 65, icon: 'workspace_premium', color: '#D9A92E', bg: '#F1DFA3', count: 14 }, { rank: 'Platinum', min: 75, icon: 'diamond', color: '#A875D1', bg: '#EDDFF8', count: 7 }, { rank: 'Diamond', min: 85, icon: 'diamond', color: '#4A90C2', bg: '#DDF2FA', count: 3 }], ranking: { score: 82, rank: 'Platinum', icon: 'diamond', color: '#A875D1', bg: '#EDDFF8', next_rank: 'Diamond', next_min: 85, points_to_next: 3, progress_percent: 70, previous_rank: 'Gold', previous_score: 74, improvement: 8, trend: 'improving', has_history: true, components: [{ key: 'exams', label: 'Internal examinations', weight: 60, percent: 88, records: 2 }, { key: 'assignments', label: 'Assignments', weight: 25, percent: 90, records: 1 }, { key: 'quizzes', label: 'Quizzes', weight: 15, percent: 100, records: 1 }], bands: [{ rank: 'Bronze', min: 0, icon: 'military_tech', color: '#B87942' }, { rank: 'Silver', min: 50, icon: 'military_tech', color: '#7C8798' }, { rank: 'Gold', min: 65, icon: 'workspace_premium', color: '#D9A92E' }, { rank: 'Platinum', min: 75, icon: 'diamond', color: '#A875D1' }, { rank: 'Diamond', min: 85, icon: 'diamond', color: '#4A90C2' }], history: [{ snapshot_date: '2026-12-01', score: 74, rank: 'Gold', change: null }, { snapshot_date: '2026-12-02', score: 82, rank: 'Platinum', change: 8 }], formula: 'Examinations 60% - Assignments 25% - Quizzes 15%' } },
    '/api/student/teachers': { teachers: [{ id: 1, teacher_id: 'T-1001', name: 'Dr. Elena Vance', department: 'Mathematics', designation: 'Senior Teacher', email: 'elena.vance@oakridge.edu', has_photo: false, subjects: [{ subject: 'Mathematics', class: 'Grade 11', section: 'A' }] }], class: 'Grade 11', section: 'A' },
    '/api/student/teachers/1': { teacher: { id: 1, teacher_id: 'T-1001', name: 'Dr. Elena Vance', department: 'Mathematics', designation: 'Senior Teacher', qualification: 'MSc', experience: '10 years', email: 'elena.vance@oakridge.edu', has_photo: false, contact: 'messages', subjects: [{ subject: 'Mathematics', class: 'Grade 11', section: 'A' }] } },
    '/api/student/leave': { student: { id: 1, name: 'Alex Rivera', registration_no: 'OAK-2026-0001', class: 'Grade 11', section: 'A', department: 'Science' }, types: ['Sick Leave', 'Casual Leave', 'Personal Leave', 'Family Function', 'Other'], applications: [{ id: 5, student_id: 1, student_name: 'Alex Rivera', registration_no: 'OAK-2026-0001', class: 'Grade 11', section: 'A', department: 'Science', start_date: '2026-12-10', end_date: '2026-12-11', leave_type: 'Sick Leave', reason: 'Fever', has_attachment: false, attachment_name: null, created_at: new Date().toISOString() }] },
    '/api/teacher/leave': { applications: [{ id: 5, student_id: 1, student_name: 'Alex Rivera', registration_no: 'OAK-2026-0001', class: 'Grade 11', section: 'A', department: 'Science', start_date: '2026-12-10', end_date: '2026-12-11', leave_type: 'Sick Leave', reason: 'Fever and rest', has_attachment: false, attachment_name: null, created_at: new Date().toISOString() }] },
    '/api/teacher/leave/5': { application: { id: 5, student_id: 1, student_name: 'Alex Rivera', registration_no: 'OAK-2026-0001', class: 'Grade 11', section: 'A', department: 'Science', start_date: '2026-12-10', end_date: '2026-12-11', leave_type: 'Sick Leave', reason: 'Fever and rest', has_attachment: false, attachment_name: null, created_at: new Date().toISOString() } },
    '/api/chat/unread': { unread: 0 },
    '/api/chat/conversations': { conversations: [], unread: 0 },
  };
  return routes;
}

function pageScript(html) {
  const blocks = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  return blocks.filter((code) => code.includes('SH.') && code.includes('function')).pop();
}

async function render(relativePath, role, urlPath) {
  const file = path.join(ROOT, relativePath);
  const html = fs.readFileSync(file, 'utf8');
  const script = pageScript(html);
  if (!script) throw new Error(`no page script found in ${relativePath}`);

  const dom = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, ''), {
    url: `http://localhost:3000${urlPath || `/${relativePath.replace(/\\/g, '/')}`}`,
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  });

  const { window } = dom;
  const routes = routesFor(role);
  const errors = [];
  window.addEventListener('error', (event) => errors.push(event.message));

  window.fetch = async (url) => {
    const target = String(url).split('?')[0];
    const data = routes[target] || { error: `no stub for ${target}` };
    return {
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      json: async () => data,
    };
  };
  window.document.cookie = 'sh_csrf=test-token';

  window.eval(fs.readFileSync(path.join(ROOT, 'portal/assets/api.js'), 'utf8'));
  window.eval(fs.readFileSync(path.join(ROOT, 'portal/assets/shell.js'), 'utf8'));
  if (html.includes('views.js')) window.eval(fs.readFileSync(path.join(ROOT, 'portal/assets/views.js'), 'utf8'));
  window.eval(script);

  // Let fetch chains and DOM writes settle.
  for (let i = 0; i < 12; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
  return { window, errors, text: window.document.body.textContent.replace(/\s+/g, ' ') };
}

const CASES = [
  ['portal/student/dashboard.html', 'student', ['Alex Rivera', 'Attendance', 'Maya', 'Assignments', 'Sign out']],
  ['portal/teacher/dashboard.html', 'teacher', ['Dr. Elena Vance', 'Students', 'My classes', "Today's schedule"]],
  ['portal/admin/dashboard.html', 'admin', ['Students', 'Pending approvals', 'Recent activity', 'Announcements']],
  ['portal/profile.html', 'student', ['My profile', 'Registration number', 'Change password']],
  ['portal/announcements.html', 'student', ['Midterm Examination Schedule Released', 'Mark all read']],
  // Separate feature pages (section.html renders exactly one view per URL)
  ['portal/section.html', 'student', ['Alex Rivera', 'Subject performance', 'Teacher feedback'], '/portal/student/performance.html'],
  ['portal/section.html', 'student', ['Attendance record'], '/portal/student/attendance.html'],
  ['portal/section.html', 'student', ['Platinum', 'Students by ranking', 'Your ranking category', 'Your category'], '/portal/student/ranking.html'],
  ['portal/section.html', 'student', ['Your subject teachers', 'Dr. Elena Vance', 'Mathematics', 'Chat with'], '/portal/student/teachers.html'],
  ['portal/section.html', 'student', ['Dr. Elena Vance', 'Subjects handled', 'My Teachers'], '/portal/student/teacher.html?id=1'],
  ['portal/section.html', 'teacher', ['My classes', 'Grade 11'], '/portal/teacher/classes.html'],
  ['portal/section.html', 'admin', ['Student Management', 'Alex Rivera'], '/portal/admin/students.html'],
  ['portal/section.html', 'student', ['Apply for leave', 'Reason for leave', 'Submit Application', 'My leave history'], '/portal/student/leave.html'],
  ['portal/section.html', 'teacher', ['Student leave applications', 'Alex Rivera', 'OAK-2026-0001'], '/portal/teacher/leave-applications.html'],
  ['portal/section.html', 'student', ['Dr. Elena Vance', 'Chat with'], '/portal/student/teachers.html'],
];

(async () => {
  let failed = 0;
  for (const [file, role, expectations, urlPath] of CASES) {
    try {
      const { window, errors, text } = await render(file, role, urlPath);
      const missing = expectations.filter((needle) => !text.includes(needle));
      const dock = window.document.querySelectorAll('.sh-dock-item').length;
      const ok = missing.length === 0 && errors.length === 0 && dock > 0;
      if (ok) {
        console.log(`  ✓ ${file} (${role}) — ${dock} dock items, ${text.length} chars rendered`);
      } else {
        failed += 1;
        console.log(`  ✗ ${file} (${role}) — missing: ${missing.join(', ') || 'none'} | dock: ${dock} | errors: ${errors.join('; ') || 'none'}`);
      }
    } catch (error) {
      failed += 1;
      console.log(`  ✗ ${file} — crashed: ${error.message}`);
    }
  }
  console.log(failed ? `\n${failed} UI smoke checks failed` : '\nAll UI smoke checks passed');
  if (failed) process.exitCode = 1;
})();
