'use strict';

/**
 * Connectivity audit: proves every screen is reachable, every folder entry
 * resolves, and each role can load its own pages and APIs while being kept out
 * of the others'.
 *
 *   node tests/connectivity.js [baseUrl]
 */

const BASE = process.argv[2] || 'http://localhost:3000';
// Authorized admin signs in through Teacher login; credentials come from the
// environment (tests/run.js injects test-only values). Never hardcode real secrets.
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin.test@oakridge.edu';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'TestAdmin@12345';

class Client {
  constructor() { this.jar = new Map(); }
  get csrf() { return this.jar.get('sh_csrf') || ''; }
  store(res) {
    const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    list.forEach((raw) => {
      const pair = raw.split(';')[0];
      const i = pair.indexOf('=');
      if (i < 0) return;
      const k = pair.slice(0, i).trim();
      const v = decodeURIComponent(pair.slice(i + 1).trim());
      if (v) this.jar.set(k, v); else this.jar.delete(k);
    });
  }
  async req(method, url, body) {
    const headers = {};
    if (this.jar.size) headers.Cookie = [...this.jar].map(([k, v]) => `${k}=${v}`).join('; ');
    if (this.csrf) headers['x-csrf-token'] = this.csrf;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(BASE + url, {
      method, headers, redirect: 'manual',
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    this.store(res);
    return res;
  }
  async ready() { await this.req('GET', '/api/auth/csrf'); return this; }
  async login(role, identifier, password) {
    await this.ready();
    const res = await this.req('POST', '/api/auth/login', { role, identifier, password });
    return res.status;
  }
  async get(url) { return this.req('GET', url); }
}

const PAGES = [
  '/', '/index.html',
  '/portal/', '/portal/index.html', '/portal/login.html',
  '/portal/student-signup.html', '/portal/forgot-password.html',
  '/portal/teacher-signup.html', '/portal/announcements.html',
  '/portal/profile.html',
  '/portal/student/dashboard.html', '/portal/student/assignments.html',
  '/portal/student/materials.html', '/portal/student/quiz.html', '/portal/student/ai.html',
  '/portal/teacher/dashboard.html', '/portal/teacher/assignments.html', '/portal/teacher/materials.html',
  '/portal/admin/dashboard.html',
  '/portal/assets/portal.css', '/portal/assets/api.js',
  '/portal/assets/shell.js', '/portal/assets/theme.js', '/portal/assets/views.js',
  // Separate feature pages (one URL per navigation item, shared template)
  '/portal/student/chapters.html', '/portal/student/quizzes.html', '/portal/student/quiz-info.html',
  '/portal/student/results.html', '/portal/student/reader.html', '/portal/student/performance.html',
  '/portal/student/attendance.html', '/portal/student/timetable.html', '/portal/student/assignment.html',
  '/portal/student/submit.html',
  '/portal/teacher/classes.html', '/portal/teacher/class.html', '/portal/teacher/students.html',
  '/portal/teacher/student.html', '/portal/teacher/create-assignment.html', '/portal/teacher/assignment.html',
  '/portal/teacher/upload-material.html', '/portal/teacher/quizzes.html', '/portal/teacher/review-quiz.html',
  '/portal/teacher/attendance.html', '/portal/teacher/timetable.html',
  '/portal/admin/students.html', '/portal/admin/student.html', '/portal/admin/teachers.html',
  '/portal/admin/teacher.html', '/portal/admin/approvals.html',
  '/portal/admin/add-student.html', '/portal/admin/edit-student.html', '/portal/admin/add-teacher.html', '/portal/admin/edit-teacher.html',
  '/portal/student/ranking.html', '/portal/student/teachers.html', '/portal/student/teacher.html', '/portal/student/messages.html', '/portal/student/leave.html', '/portal/teacher/leave-applications.html',
  '/portal/teacher/student-messages.html',
  '/portal/admin/classes.html', '/portal/admin/subjects.html', '/portal/admin/assignments.html',
  '/portal/admin/materials.html', '/portal/admin/quizzes.html', '/portal/admin/attendance.html',
  '/portal/admin/announcements.html', '/portal/admin/reports.html', '/portal/admin/audit.html',
  '/portal/admin/settings.html',
  '/assets/loader.css', '/assets/loader.js', '/assets/404.html',
];

const PROTECTED_PREFIXES = ['/portal/student/', '/portal/teacher/', '/portal/admin/'];
const isProtected = (page) => PROTECTED_PREFIXES.some((prefix) => page.startsWith(prefix))
  || page === '/portal/profile.html' || page === '/portal/announcements.html';

const PUBLIC_PAGES = new Set([
  '/portal/', '/portal/index.html', '/portal/login.html',
  '/portal/student-signup.html', '/portal/forgot-password.html',
  '/portal/teacher-signup.html',
]);

let pass = 0;
let fail = 0;
const problems = [];
function check(name, ok, detail) {
  if (ok) { pass += 1; console.log(`  ✓ ${name}`); }
  else { fail += 1; problems.push(name); console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`); }
}

(async () => {
  console.log(`Connectivity audit against ${BASE}\n`);

  // Anonymous: public screens must load, dashboards must redirect to sign-in.
  const anon = await new Client().ready();
  console.log('Anonymous visitor');
  let anonBad = 0;
  for (const page of PAGES) {
    const res = await anon.get(page);
    if (isProtected(page)) {
      if (res.status !== 302) { anonBad += 1; console.log(`   ! ${page} -> ${res.status} (expected redirect)`); }
      continue;
    }
    if (res.status !== 200) { anonBad += 1; console.log(`   ! ${page} -> ${res.status}`); }
  }
  check(`all ${PAGES.length} screens reachable (public 200, protected redirect)`, anonBad === 0, `${anonBad} unexpected`);

  // Prepare the demo student on a fresh database.
  const bootstrap = await new Client().ready();
  const verify = await bootstrap.req('POST', '/api/auth/student/signup/verify', {
    identifier: 'OAK-2026-0001',
    mobile: '9800000001',
  });
  if (verify.status === 200) {
    const body = await verify.json();
    await bootstrap.req('POST', '/api/auth/student/signup/complete', { ticket: body.ticket, password: 'Student@12345' });
  }

  const roles = [
    ['student', 'OAK-2026-0001', 'Student@12345', '/portal/student/dashboard.html', ['/api/student/overview', '/api/announcements', '/api/me', '/api/timetable', '/api/notifications', '/api/assignments', '/api/materials', '/api/quizzes', '/api/academic/meta', '/api/ai/conversations', '/api/ai/status', '/api/student/ranking', '/api/student/teachers', '/api/chat/conversations', '/api/chat/unread', '/api/student/leave']],
    ['teacher', 'T-1001', 'Teacher@12345', '/portal/teacher/dashboard.html', ['/api/teacher/overview', '/api/teacher/roster', '/api/teacher/timetable', '/api/announcements', '/api/me', '/api/assignments', '/api/materials', '/api/quizzes', '/api/academic/meta', '/api/chat/conversations', '/api/chat/unread', '/api/teacher/leave']],
    ['admin', 'teacher', ADMIN_EMAIL, ADMIN_PASSWORD, '/portal/admin/dashboard.html', ['/api/admin/overview', '/api/admin/students', '/api/admin/teachers', '/api/admin/requests', '/api/admin/announcements', '/api/admin/attendance', '/api/admin/academics', '/api/admin/learning', '/api/admin/audit', '/api/admin/sessions', '/api/admin/meta', '/api/announcements', '/api/me', '/api/assignments', '/api/materials', '/api/quizzes']],
  ];

  const ROLE_PAGES = {
    student: ['/portal/student/ranking.html', '/portal/student/teachers.html', '/portal/student/teacher.html', '/portal/student/messages.html', '/portal/student/assignments.html', '/portal/student/materials.html', '/portal/student/quiz.html', '/portal/student/ai.html', '/portal/student/chapters.html', '/portal/student/quizzes.html', '/portal/student/quiz-info.html', '/portal/student/results.html', '/portal/student/reader.html', '/portal/student/performance.html', '/portal/student/attendance.html', '/portal/student/timetable.html', '/portal/student/assignment.html', '/portal/student/submit.html'],
    teacher: ['/portal/teacher/student-messages.html', '/portal/teacher/assignments.html', '/portal/teacher/materials.html', '/portal/teacher/classes.html', '/portal/teacher/class.html', '/portal/teacher/students.html', '/portal/teacher/student.html', '/portal/teacher/create-assignment.html', '/portal/teacher/assignment.html', '/portal/teacher/upload-material.html', '/portal/teacher/quizzes.html', '/portal/teacher/review-quiz.html', '/portal/teacher/attendance.html', '/portal/teacher/timetable.html'],
    admin: ['/portal/admin/dashboard.html', '/portal/admin/students.html', '/portal/admin/student.html', '/portal/admin/teachers.html', '/portal/admin/teacher.html', '/portal/admin/approvals.html', '/portal/admin/add-student.html', '/portal/admin/edit-student.html', '/portal/admin/add-teacher.html', '/portal/admin/edit-teacher.html', '/portal/admin/classes.html', '/portal/admin/subjects.html', '/portal/admin/assignments.html', '/portal/admin/materials.html', '/portal/admin/quizzes.html', '/portal/admin/attendance.html', '/portal/admin/announcements.html', '/portal/admin/reports.html', '/portal/admin/audit.html', '/portal/admin/settings.html'],
  };

  // Unknown feature URLs must 404 rather than silently serving a shell.
  const UNKNOWN_PAGES = {
    student: '/portal/student/not-a-real-page.html',
    teacher: '/portal/teacher/not-a-real-page.html',
    admin: '/portal/admin/not-a-real-page.html',
  };

  // Each role must be redirected away from *every* other role's feature pages.
  const crossChecks = { student: [], teacher: [], admin: [] };
  for (const [r, pages] of Object.entries(ROLE_PAGES)) {
    for (const p of pages) {
      for (const other of Object.keys(crossChecks)) if (other !== r) crossChecks[other].push(p);
    }
  }

  for (const row of roles) {
    // Rows are [label, identifier, password, dashboard, endpoints] for
    // student/teacher, and [label, loginRole, identifier, password, dashboard, endpoints] for admin.
    const isAdminRow = row[0] === 'admin';
    const role = row[0];
    const loginRole = isAdminRow ? row[1] : row[0];
    const identifier = isAdminRow ? row[2] : row[1];
    const password = isAdminRow ? row[3] : row[2];
    const dashboard = isAdminRow ? row[4] : row[3];
    const endpoints = isAdminRow ? row[5] : row[4];
    console.log(`\n${role}`);
    const client = new Client();
    const status = await client.login(loginRole, identifier, password);
    check(`${role} can sign in`, status === 200, `status ${status}`);
    if (role === 'admin') {
      const parentLogin = await new Client().login('parent', 'OAK-2026-0001', 'Student@12345');
      check('parent login category does not exist', parentLogin === 400, `status ${parentLogin}`);
      const parentPage = await client.get('/portal/parent/dashboard.html');
      check('parent dashboard returns 404', parentPage.status === 404, `status ${parentPage.status}`);
    }

    const home = await client.get(dashboard);
    check(`${role} dashboard loads`, home.status === 200, `status ${home.status}`);

    const shell = await home.text();
    const linksAssets = shell.includes('portal.css') && shell.includes('api.js') && shell.includes('shell.js');
    check(`${role} dashboard includes the shared shell assets`, linksAssets);

    let pageFailures = 0;
    for (const page of ROLE_PAGES[role]) {
      const res = await client.get(page);
      if (res.status !== 200) { pageFailures += 1; console.log(`   ! ${page} -> ${res.status}`); }
    }
    check(`${role} learning pages all load (${ROLE_PAGES[role].length})`, pageFailures === 0, `${pageFailures} failed`);

    let endpointFailures = 0;
    for (const endpoint of endpoints) {
      const res = await client.get(endpoint);
      if (res.status !== 200) { endpointFailures += 1; console.log(`   ! ${endpoint} -> ${res.status}`); }
    }
    check(`${role} data endpoints all respond 200 (${endpoints.length})`, endpointFailures === 0, `${endpointFailures} failed`);

    for (const other of ['student', 'teacher', 'admin'].filter((r) => r !== role)) {
      const res = await client.get(`/portal/${other}/dashboard.html`);
      check(`${role} is redirected away from the ${other} dashboard`, res.status === 302, `status ${res.status}`);
    }

    let crossFailures = 0;
    for (const page of crossChecks[role]) {
      const res = await client.get(page);
      if (res.status !== 302) { crossFailures += 1; console.log(`   ! ${page} -> ${res.status}`); }
    }
    check(`${role} is redirected away from all other roles' feature pages (${crossChecks[role].length})`, crossFailures === 0, `${crossFailures} leaked`);

    const unknown = await client.get(UNKNOWN_PAGES[role]);
    check(`${role} unknown feature URL returns 404`, unknown.status === 404, `status ${unknown.status}`);
  }

  console.log(`\n${'-'.repeat(52)}`);
  console.log(`${pass} passed, ${fail} failed`);
  if (fail) {
    console.log('Problems:');
    problems.forEach((p) => console.log(`  - ${p}`));
    process.exitCode = 1;
  }
})().catch((error) => {
  console.error('Audit crashed:', error);
  process.exitCode = 1;
});
