'use strict';

/**
 * End-to-end verification of the 17 mandatory test cases.
 *
 *   node tests/e2e.js [baseUrl]
 *
 * The server must be running (default http://localhost:3100). Start it with a
 * throwaway database so the run is repeatable:
 *
 *   DB_FILE=data/test.db PORT=3100 node server.js
 */

const fs = require('node:fs');
const path = require('node:path');

const BASE = process.argv[2] || 'http://localhost:3100';
const OTP_LOG = path.join(__dirname, '..', 'data', 'dev-otp.log');
const MAIL_LOG = path.join(__dirname, '..', 'data', 'dev-mail.log');

let passed = 0;
let failed = 0;
const failures = [];
let ipCounter = 0;

function check(name, condition, detail) {
  if (condition) {
    passed += 1;
    console.log(`  ✓ ${name}`);
  } else {
    failed += 1;
    failures.push(name);
    console.log(`  ✗ ${name}${detail ? ` — ${String(detail).slice(0, 200)}` : ''}`);
  }
}

function section(title) {
  console.log(`\n${title}`);
}

/* ------------------------------------------------------------ http client */

class Client {
  constructor() {
    this.cookies = new Map();
  }

  cookieHeader() {
    return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  }

  csrf() {
    return this.cookies.get('sh_csrf') || '';
  }

  store(res) {
    const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    list.forEach((raw) => {
      const [pair] = raw.split(';');
      const idx = pair.indexOf('=');
      if (idx > 0) {
        const key = pair.slice(0, idx).trim();
        const value = decodeURIComponent(pair.slice(idx + 1).trim());
        if (value === '') this.cookies.delete(key);
        else this.cookies.set(key, value);
      }
    });
  }

  async request(method, url, body, { ip } = {}) {
    const headers = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (this.cookies.has('sh_csrf')) headers['x-csrf-token'] = this.csrf();
    if (this.cookies.size) headers.Cookie = this.cookieHeader();
    headers['x-forwarded-for'] = ip || `10.1.${Math.floor(ipCounter / 250)}.${(ipCounter++ % 250) + 1}`;

    const res = await fetch(BASE + url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'manual',
    });
    this.store(res);
    const type = res.headers.get('content-type') || '';
    const payload = type.includes('application/json') ? await res.json().catch(() => ({})) : null;
    return { status: res.status, body: payload, location: res.headers.get('location') };
  }

  async csrfToken() {
    await this.request('GET', '/api/auth/csrf');
    return this.csrf();
  }

  get(url, opts) { return this.request('GET', url, undefined, opts); }
  post(url, body, opts) { return this.request('POST', url, body || {}, opts); }
  patch(url, body) { return this.request('PATCH', url, body || {}); }
  del(url) { return this.request('DELETE', url); }

  async login(role, identifier, password) {
    await this.csrfToken();
    return this.post('/api/auth/login', { role, identifier, password });
  }
}

function lastOtp(file) {
  if (!fs.existsSync(file)) return null;
  const lines = fs.readFileSync(file, 'utf8').trim().split('\n');
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const match = lines[i].match(/\b(\d{6})\b/);
    if (match) return match[1];
  }
  return null;
}

async function main() {
  console.log(`School Hub AI — mandatory test cases against ${BASE}`);

  /* 1. valid registration number allows registration */
  section('Student registration');
  const s1 = new Client();
  await s1.csrfToken();
  const validVerify = await s1.post('/api/auth/student/signup/verify', {
    identifier: 'OAK-2026-0001',
    mobile: '9800000001',
  });
  check('valid registration number is verified', validVerify.status === 200 && validVerify.body.ok, JSON.stringify(validVerify.body));

  /* 2. invalid registration number rejected */
  const invalidVerify = await s1.post('/api/auth/student/signup/verify', {
    identifier: 'OAK-9999-0001',
    mobile: '9800000001',
  });
  check('invalid registration number is rejected', invalidVerify.status === 404 && /Invalid Registration/.test(invalidVerify.body.error));

  const wrongMobile = await s1.post('/api/auth/student/signup/verify', {
    identifier: 'OAK-2026-0001',
    mobile: '9000000000',
  });
  check('mismatched registered mobile is rejected', wrongMobile.status === 403);

  /* create the account */
  const created = await s1.post('/api/auth/student/signup/complete', {
    ticket: validVerify.body.ticket,
    password: 'Student@12345',
  });
  check('verified student can set a password and is activated', created.status === 200 && created.body.ok);

  const sessionAfterSignup = await s1.get('/api/auth/session');
  check('registration returns a student session', sessionAfterSignup.body.role === 'student');

  /* 3. duplicate registration blocked */
  const dup = await s1.post('/api/auth/student/signup/verify', {
    identifier: 'ADM-2026-0001',
    mobile: '9800000001',
  });
  check('duplicate registration is blocked', dup.status === 409);

  /* 4. login lands only on the student dashboard */
  section('Authentication and role isolation');
  const student = new Client();
  const studentLogin = await student.login('student', 'OAK-2026-0001', 'Student@12345');
  check('student login succeeds', studentLogin.status === 200);
  check('student login redirects to the student dashboard', studentLogin.body.redirect === '/portal/student/dashboard.html');

  const studentTeacherApi = await student.get('/api/teacher/overview');
  check('student cannot call teacher APIs', studentTeacherApi.status === 403);
  const studentAdminApi = await student.get('/api/admin/overview');
  check('student cannot call admin APIs', studentAdminApi.status === 403);
  const pageRedirect = await student.get('/portal/admin/dashboard.html');
  check('student is redirected away from the admin page', pageRedirect.status === 302 && pageRedirect.location === '/portal/student/dashboard.html');

  /* 5. wrong password rejected */
  const badLogin = new Client();
  const wrongPw = await badLogin.login('student', 'OAK-2026-0001', 'definitely-wrong');
  check('incorrect password is rejected', wrongPw.status === 401);

  /* 6. recovery requires the registered mobile */
  section('Password recovery');
  const r1 = new Client();
  await r1.csrfToken();
  const recoverWrongMobile = await r1.post('/api/auth/recover/start', {
    identifier: 'OAK-2026-0002',
    mobile: '9000000000',
  });
  check('recovery rejects an arbitrary mobile number', recoverWrongMobile.status === 403);

  const recoverOk = await r1.post('/api/auth/recover/start', {
    identifier: 'OAK-2026-0002',
    mobile: '9800000002',
  });
  check('recovery sends a code to the registered mobile', recoverOk.status === 200 && Boolean(recoverOk.body.challenge_id));
  check('registered mobile is masked in the response', /^••+/.test(recoverOk.body.masked_mobile || ''));

  const code = lastOtp(OTP_LOG);
  check('an OTP was generated for delivery', Boolean(code));

  const otpWrong = await r1.post('/api/auth/recover/verify', { challenge_id: recoverOk.body.challenge_id, code: '000000' });
  check('an incorrect OTP is rejected', otpWrong.status === 400);

  const otpOk = await r1.post('/api/auth/recover/verify', { challenge_id: recoverOk.body.challenge_id, code });
  check('the delivered OTP verifies', otpOk.status === 200 && Boolean(otpOk.body.ticket));

  const otpReuse = await r1.post('/api/auth/recover/verify', { challenge_id: recoverOk.body.challenge_id, code });
  check('a used OTP cannot be replayed', otpReuse.status === 400);

  const resetDone = await r1.post('/api/auth/recover/complete', { ticket: otpOk.body.ticket, password: 'Reset@2026' });
  check('password reset completes with a verified ticket', resetDone.status === 200);

  const newPwLogin = new Client();
  const relogin = await newPwLogin.login('student', 'OAK-2026-0002', 'Reset@2026');
  check('the new password works for sign-in', relogin.status === 200);

  /* 7 & 8. teacher id / email checks */
  section('Teacher verification and approval');
  const t1 = new Client();
  await t1.csrfToken();
  const badTid = await t1.post('/api/auth/teacher/signup/start', { teacher_id: 'T-9999', email: 'nobody@oakridge.edu' });
  check('invalid Teacher ID is rejected', badTid.status === 404 && /Invalid Teacher ID/.test(badTid.body.error));

  const badEmail = await t1.post('/api/auth/teacher/signup/start', { teacher_id: 'T-1009', email: 'wrong@oakridge.edu' });
  check('incorrect registered email is rejected', badEmail.status === 404);

  const goodStart = await t1.post('/api/auth/teacher/signup/start', { teacher_id: 'T-1009', email: 'ritu.chopra@oakridge.edu' });
  check('valid staff identity receives an email code', goodStart.status === 200);

  const mailCode = lastOtp(MAIL_LOG);
  const signupVerify = await t1.post('/api/auth/teacher/signup/verify', { challenge_id: goodStart.body.challenge_id, code: mailCode });
  check('staff email code verifies', signupVerify.status === 200);
  check('signup stays pending before approval', signupVerify.body.stage === 'pending');

  /* 9. pending request cannot log in */
  const pendingLogin = new Client();
  const blocked = await pendingLogin.login('teacher', 'T-1009', 'Whatever@123');
  check('pending teacher cannot log in', blocked.status === 403);

  /* 11. admin approves, teacher activates */
  const admin = new Client();
  const adminLogin = await admin.login('teacher', 'admin.test@oakridge.edu', 'TestAdmin@12345');
  check('authorized admin signs in through the Teacher login', adminLogin.status === 200 && adminLogin.body.role === 'admin' && adminLogin.body.redirect === '/portal/admin/dashboard.html', JSON.stringify(adminLogin.body));
  const standaloneAdmin = await new Client().login('admin', 'admin.test@oakridge.edu', 'TestAdmin@12345');
  check('there is no standalone admin login category', standaloneAdmin.status === 400);

  const queue = await admin.get('/api/admin/requests?status=pending');
  const pendingRequest = queue.body.requests.find((r) => r.teacher_ref === 'T-1009');
  check('pending request appears in the admin queue', Boolean(pendingRequest));

  const approved = await admin.post(`/api/admin/requests/${pendingRequest.id}/approve`, {});
  check('admin can approve a request', approved.status === 200);

  const activateStart = await t1.post('/api/auth/teacher/signup/start', { teacher_id: 'T-1009', email: 'ritu.chopra@oakridge.edu' });
  const activateCode = lastOtp(MAIL_LOG);
  const activateVerify = await t1.post('/api/auth/teacher/signup/verify', { challenge_id: activateStart.body.challenge_id, code: activateCode });
  check('approved teacher receives an activation ticket', activateVerify.body.stage === 'activation' && Boolean(activateVerify.body.ticket));

  const activated = await t1.post('/api/auth/teacher/activate', { ticket: activateVerify.body.ticket, password: 'Teacher@12345' });
  check('approved teacher can set a password', activated.status === 200);

  const teacherLogin = await new Client().login('teacher', 'T-1009', 'Teacher@12345');
  check('activated teacher can sign in', teacherLogin.status === 200);

  /* 10. declined teacher gets no access */
  const t2 = new Client();
  await t2.csrfToken();
  const secondStart = await t2.post('/api/auth/teacher/signup/start', { teacher_id: 'T-1010', email: 'victor.silva@oakridge.edu' });
  const secondCode = lastOtp(MAIL_LOG);
  await t2.post('/api/auth/teacher/signup/verify', { challenge_id: secondStart.body.challenge_id, code: secondCode });
  const queue2 = await admin.get('/api/admin/requests?status=pending');
  const rejectTarget = queue2.body.requests.find((r) => r.teacher_ref === 'T-1010');
  const declined = await admin.post(`/api/admin/requests/${rejectTarget.id}/decline`, { reason: 'Documentation incomplete' });
  check('admin can decline a request', declined.status === 200);

  const declinedStart = await t2.post('/api/auth/teacher/signup/start', { teacher_id: 'T-1010', email: 'victor.silva@oakridge.edu' });
  check('declined teacher cannot restart signup', declinedStart.status === 403);
  const declinedLogin = await new Client().login('teacher', 'T-1010', 'Teacher@12345');
  check('declined teacher cannot sign in', declinedLogin.status === 403);
  const declinedPassword = await t2.post('/api/auth/teacher/activate', { ticket: 'forged.ticket', password: 'Teacher@12345' });
  check('declined teacher cannot activate with a forged ticket', declinedPassword.status === 410);

  /* 12. parent access is removed completely */
  section('Parent access removed');
  const parentClient = new Client();
  const parentLogin = await parentClient.login('parent', 'OAK-2026-0001', 'Student@12345');
  check('parent login category no longer exists', parentLogin.status === 400, `status ${parentLogin.status}`);
  const parentPage = await parentClient.get('/portal/parent/dashboard.html');
  check('parent dashboard page is gone', parentPage.status === 404, `status ${parentPage.status}`);
  const parentOverview = await parentClient.get('/api/student/overview');
  check('no session means no student record', parentOverview.status === 401);
  const parentEdit = await parentClient.patch('/api/admin/students/1', { name: 'Hacked' });
  check('unauthenticated edit through admin endpoints is rejected', parentEdit.status === 401);
  const parentAttendance = await parentClient.post('/api/teacher/attendance', { student_id: 1, status: 'absent' });
  check('unauthenticated attendance write is rejected', parentAttendance.status === 401);

  /* 13. teacher restricted to assigned classes */
  section('Teacher authorization');
  const teacher = new Client();
  await teacher.login('teacher', 'T-1001', 'Teacher@12345');
  const tOverview = await teacher.get('/api/teacher/overview');
  check('teacher dashboard loads', tOverview.status === 200);
  const assignments = tOverview.body.assignments || [];
  check('teacher has assigned classes', assignments.length > 0);

  const assignedPair = { class: assignments[0].class, section: assignments[0].section };
  const roster = await teacher.get(`/api/teacher/roster?class=${encodeURIComponent(assignedPair.class)}&section=${assignedPair.section}`);
  check('teacher can read an assigned class roster', roster.status === 200 && roster.body.students.length > 0);

  const unassignedPair = ['Grade 9', 'Grade 10', 'Grade 11', 'Grade 12']
    .flatMap((c) => ['A', 'B'].map((s) => ({ class: c, section: s })))
    .find((p) => !assignments.some((a) => a.class === p.class && a.section === p.section));
  if (unassignedPair) {
    const unassignedRoster = await teacher.get(`/api/teacher/roster?class=${encodeURIComponent(unassignedPair.class)}&section=${unassignedPair.section}`);
    check('teacher cannot read an unassigned class roster', unassignedRoster.status === 403);
  } else {
    check('teacher cannot read an unassigned class roster', false, 'seed assigns every class to this teacher');
  }

  const outsideId = roster.body.students[0].id;
  const allowed = await teacher.get(`/api/teacher/students/${outsideId}`);
  check('teacher can open a student in an assigned class', allowed.status === 200);

  const forbiddenStudent = await teacher.get('/api/teacher/students/99999');
  check('teacher cannot open a non-existent/other student', forbiddenStudent.status === 403 || forbiddenStudent.status === 404);

  const gradeWrite = await teacher.post('/api/teacher/grades', {
    student_id: outsideId,
    subject: 'Underwater Basket Weaving',
    exam_name: 'Unit Test 2',
    marks: 40,
    max_marks: 50,
  });
  check('teacher cannot grade a subject they do not teach', gradeWrite.status === 403);

  const attendanceWrite = await teacher.post('/api/teacher/attendance', {
    student_id: outsideId,
    status: 'present',
    date: new Date().toISOString().slice(0, 10),
  });
  check('teacher can mark attendance in an assigned class', attendanceWrite.status === 200);

  const adminAsTeacher = await teacher.get('/api/admin/overview');
  check('teacher cannot access admin APIs', adminAsTeacher.status === 403);

  /* 14. admin has full management access */
  section('Admin management');
  const adminOverview = await admin.get('/api/admin/overview');
  check('admin overview loads', adminOverview.status === 200 && adminOverview.body.stats.totalStudents >= 50);
  const allStudents = await admin.get('/api/admin/students');
  check('admin lists all students', allStudents.status === 200 && allStudents.body.students.length >= 50);
  const allTeachers = await admin.get('/api/admin/teachers');
  check('admin lists teachers', allTeachers.status === 200 && allTeachers.body.teachers.length >= 10);

  const createdStudent = await admin.post('/api/admin/students', {
    registration_no: 'OAK-2026-0099',
    admission_no: 'ADM-2026-0099',
    name: 'Test Student',
    class: 'Grade 9',
    section: 'A',
    department: 'Science',
    mobile: '9812345678',
    parent_mobile: '9712345678',
    parent_name: 'Test Guardian',
  });
  check('admin can create a student record', createdStudent.status === 201);

  const newId = createdStudent.body.student.id;
  const edited = await admin.patch(`/api/admin/students/${newId}`, { mobile: '9899999999' });
  check('admin can edit a student record', edited.status === 200 && edited.body.student.mobile === '9899999999');

  const statusChange = await admin.post(`/api/admin/students/${newId}/status`, { status: 'disabled' });
  check('admin can deactivate a student account', statusChange.status === 200);

  const teacherStatus = await admin.post(`/api/admin/teachers/${pendingRequest.teacher_id}/status`, { status: 'inactive' });
  check('admin can change staff account status', teacherStatus.status === 200);

  /* 15. announcements respect audience */
  section('Announcement targeting');
  const annCreated = await admin.post('/api/admin/announcements', {
    title: 'Targeted test announcement',
    body: 'Only Grade 9 students should see this.',
    audience: 'class',
    target_class: 'Grade 9',
    priority: 'important',
    status: 'published',
  });
  check('admin can publish a targeted announcement', annCreated.status === 201);

  const grade9Student = new Client();
  await grade9Student.csrfToken();
  const g9Verify = await grade9Student.post('/api/auth/student/signup/verify', { identifier: 'OAK-2026-0027', mobile: '9800000027' });
  const g9Create = await grade9Student.post('/api/auth/student/signup/complete', { ticket: g9Verify.body.ticket, password: 'Grade9@2026' });
  check('grade 9 student signs in for targeting test', g9Create.status === 200);

  const studentAnn = await grade9Student.get('/api/announcements');
  const seesTargeted = studentAnn.body.announcements.some((a) => a.title === 'Targeted test announcement');
  check('targeted announcement reaches the intended class', seesTargeted);

  const outsiderAnn = await student.get('/api/announcements').catch(() => ({ body: {} }));
  void outsiderAnn;
  const mismatched = new Client();
  await mismatched.csrfToken();
  const mismatchedVerify = await mismatched.post('/api/auth/student/signup/verify', { identifier: 'OAK-2026-0003', mobile: '9800000003' });
  if (mismatchedVerify.body.ticket) await mismatched.post('/api/auth/student/signup/complete', { ticket: mismatchedVerify.body.ticket, password: 'Student@12345' });
  const otherClassAnn = await mismatched.get('/api/announcements');
  check('class announcement is limited to its class', !(otherClassAnn.body.announcements || []).some((a) => a.title === 'Targeted test announcement'));

  const teacherAnn = await teacher.get('/api/announcements');
  const teacherSeesStudentOnly = teacherAnn.body.announcements.some((a) => a.audience === 'students');
  check('teachers do not receive student-only announcements', !teacherSeesStudentOnly);

  /* 16. logout invalidates the session */
  section('Session lifecycle');
  const beforeLogout = await student.get('/api/me');
  check('session is valid before logout', beforeLogout.status === 200);
  const logout = await student.post('/api/auth/logout', {});
  check('logout succeeds', logout.status === 200);
  const afterLogout = await student.get('/api/me');
  check('session is invalid after logout', afterLogout.status === 401);
  const pageAfterLogout = await student.get('/portal/student/dashboard.html');
  check('protected page redirects after logout', pageAfterLogout.status === 302);

  /* 17. direct API requests cannot bypass role checks */
  section('Direct API enforcement');
  const anon = new Client();
  await anon.csrfToken();
  const anonAdmin = await anon.get('/api/admin/overview');
  check('unauthenticated admin API call is rejected', anonAdmin.status === 401);
  const anonStudents = await anon.get('/api/admin/students/1');
  check('unauthenticated student record is rejected', anonStudents.status === 401);
  const noCsrf = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'teacher', identifier: 'admin.test@oakridge.edu', password: 'TestAdmin@12345' }),
  });
  check('POST without a CSRF token is rejected', noCsrf.status === 403);

  const forgedCookie = await fetch(`${BASE}/api/me`, {
    headers: { Cookie: 'sh_session=forged-token-value' },
  });
  check('a forged session cookie is rejected', forgedCookie.status === 401);

  /* rate limiting */
  section('Rate limiting');
  const flood = new Client();
  await flood.csrfToken();
  let blockedCount = 0;
  for (let i = 0; i < 20; i += 1) {
    const attempt = await flood.post('/api/auth/login', { role: 'student', identifier: 'OAK-2026-0003', password: `wrong-${i}` }, { ip: '203.0.113.9' });
    if (attempt.status === 429) blockedCount += 1;
  }
  check('repeated failed logins are rate limited', blockedCount > 0);

  /* summary */
  console.log(`\n${'-'.repeat(52)}`);
  console.log(`${passed} passed, ${failed} failed`);
  if (failed) {
    console.log('Failed checks:');
    failures.forEach((name) => console.log(`  - ${name}`));
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error('\nTest run crashed:', error);
  process.exitCode = 1;
});
