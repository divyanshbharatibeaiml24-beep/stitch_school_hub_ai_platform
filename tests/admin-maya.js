'use strict';

/**
 * Admin management + Maya checks, run by tests/run.js on the same throwaway
 * database after the learning suite.
 *
 *   node tests/admin-maya.js http://localhost:3101
 */

const BASE = process.argv[2] || 'http://localhost:3101';
let passed = 0;
let failed = 0;

function check(name, ok, extra) {
  if (ok) { passed += 1; console.log(`  ✓ ${name}`); }
  else { failed += 1; console.log(`  ✗ ${name}${extra ? ` — ${extra}` : ''}`); }
}
function section(title) { console.log(`\n${title}`); }

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

class Client {
  constructor() { this.cookies = new Map(); }
  store(res) {
    const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    list.forEach((raw) => {
      const pair = raw.split(';')[0];
      const idx = pair.indexOf('=');
      if (idx < 0) return;
      const key = pair.slice(0, idx).trim();
      const value = decodeURIComponent(pair.slice(idx + 1).trim());
      if (value) this.cookies.set(key, value);
      else this.cookies.delete(key);
    });
  }
  cookieHeader() { return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; '); }
  csrf() { return this.cookies.get('sh_csrf') || ''; }

  async raw(method, path, body, isForm = false) {
    const headers = { Accept: 'application/json' };
    if (this.cookies.size) headers.Cookie = this.cookieHeader();
    if (this.csrf()) headers['x-csrf-token'] = this.csrf();
    if (!isForm && body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${BASE}${path}`, {
      method, headers, redirect: 'manual',
      body: body === undefined ? undefined : (isForm ? body : JSON.stringify(body)),
    });
    this.store(res);
    let parsed = null;
    try { parsed = await res.json(); } catch (_) { /* html */ }
    return { status: res.status, body: parsed };
  }
  async ready() { await this.raw('GET', '/api/auth/csrf'); return this; }
  get(path) { return this.raw('GET', path); }
  post(path, body) { return this.raw('POST', path, body || {}); }
  patch(path, body) { return this.raw('PATCH', path, body || {}); }
  async login(role, identifier, password) {
    if (!this.csrf()) await this.ready();
    return this.post('/api/auth/login', { role, identifier, password });
  }
}

(async () => {
  const admin = new Client();
  const adminLogin = await admin.login('teacher', 'admin.test@oakridge.edu', 'TestAdmin@12345');
  check('authorized admin signs in through Teacher login', adminLogin.status === 200 && adminLogin.body.role === 'admin' && adminLogin.body.redirect === '/portal/admin/dashboard.html', JSON.stringify(adminLogin.body));

  section('Maya branding');
  const aiStatus = await admin.get('/api/ai/status');
  check('AI status is branded Maya', aiStatus.body && aiStatus.body.name === 'Maya');
  check('AI status hides the model name', aiStatus.body && !('model' in aiStatus.body) && !('provider' in aiStatus.body) && !('endpoint' in aiStatus.body));

  section('Admin adds and edits a student');
  const created = await admin.post('/api/admin/students', {
    registration_no: 'OAK-2026-9001', admission_no: 'ADM-2026-9001', name: 'Test Student',
    class: 'Grade 10', section: 'A', department: 'Science', mobile: '9899999001',
    email: 'test.student@oakridge.edu', course: 'Science', academic_year: 'Year 2', semester: 'Semester 1',
    parent_name: 'Test Parent', parent_mobile: '9799999001', parent_relationship: 'Guardian',
    emergency_contact_name: 'Test Parent', emergency_contact_mobile: '9799999001',
    password: 'TestStudent@123', account_status: 'active',
  });
  check('admin adds a student with an active account', created.status === 201 && created.body.student.account_status === 'active', JSON.stringify(created.body));
  const studentId = created.body.student && created.body.student.id;

  const studentClient = new Client();
  const studentLogin = await studentClient.login('student', 'OAK-2026-9001', 'TestStudent@123');
  check('new student can sign in', studentLogin.status === 200);

  const form = new FormData();
  form.append('file', new Blob([PNG], { type: 'image/png' }), 'avatar.png');
  const photo = await studentClient.raw('POST', `/api/admin/students/${studentId}/photo`, form, true);
  check('non-admin cannot upload a student photo', photo.status === 403);

  const adminForm = new FormData();
  adminForm.append('file', new Blob([PNG], { type: 'image/png' }), 'avatar.png');
  const adminPhoto = await admin.raw('POST', `/api/admin/students/${studentId}/photo`, adminForm, true);
  check('admin can upload a student profile photo', adminPhoto.status === 200 && adminPhoto.body.profile_photo_name === 'avatar.png', JSON.stringify(adminPhoto.body));

  const edited = await admin.patch(`/api/admin/students/${studentId}`, { name: 'Test Student Edited', semester: 'Semester 2', address: '1 Test Lane' });
  check('admin edits student details', edited.status === 200 && edited.body.student.name === 'Test Student Edited' && edited.body.student.semester === 'Semester 2');

  const searched = await admin.get('/api/admin/students?q=Test%20Student%20Edited&status=active&department=Science&semester=Semester%202&year=Year%202&class=Grade%2010&section=A');
  check('admin searches and filters students', searched.status === 200 && searched.body.students.some((s) => s.id === studentId));

  section('Suspension blocks login and invalidates the session');
  const suspended = await admin.post(`/api/admin/students/${studentId}/status`, { status: 'suspended' });
  check('admin suspends the student', suspended.status === 200 && suspended.body.student.account_status === 'suspended');
  const sessionAfterSuspend = await studentClient.get('/api/auth/session');
  check('existing student session is invalid after suspension', sessionAfterSuspend.body && sessionAfterSuspend.body.authenticated === false);
  const relogin = await new Client().login('student', 'OAK-2026-9001', 'TestStudent@123');
  check('suspended student cannot sign in', relogin.status === 403, `status ${relogin.status}`);

  const reactivated = await admin.post(`/api/admin/students/${studentId}/status`, { status: 'active' });
  check('admin reactivates the student', reactivated.status === 200 && reactivated.body.student.account_status === 'active');
  check('reactivated student can sign in again', (await new Client().login('student', 'OAK-2026-9001', 'TestStudent@123')).status === 200);

  const audit = await admin.get(`/api/admin/audit?entity=student&entity_id=${studentId}`);
  const auditText = JSON.stringify(audit.body.logs || []);
  check('audit history records create/edit/status changes with previous values', audit.status === 200
    && audit.body.logs.some((l) => l.action === 'student.created')
    && audit.body.logs.some((l) => l.action === 'student.updated' && auditText.includes('Semester 1'))
    && audit.body.logs.some((l) => l.action === 'student.status_changed' && auditText.includes('suspended')));

  section('Admin adds, edits and suspends a teacher');
  const createdTeacher = await admin.post('/api/admin/teachers', {
    teacher_id: 'T-9001', name: 'Test Teacher', email: 'test.teacher@oakridge.edu', mobile: '9899999002',
    department: 'Science', designation: 'Senior Teacher', qualification: 'MSc Physics', experience: '8 years',
    joining_date: '2020-01-15', password: 'TestTeacher@123', account_status: 'active', approval_status: 'approved',
  });
  check('admin adds a teacher/staff record', createdTeacher.status === 201 && createdTeacher.body.teacher.account_status === 'active', JSON.stringify(createdTeacher.body));
  const teacherId = createdTeacher.body.teacher && createdTeacher.body.teacher.id;

  const teacherClient = new Client();
  check('new teacher can sign in', (await teacherClient.login('teacher', 'T-9001', 'TestTeacher@123')).status === 200);

  const editedTeacher = await admin.patch(`/api/admin/teachers/${teacherId}`, { designation: 'Head of Department', department: 'Commerce' });
  check('admin edits teacher details', editedTeacher.status === 200 && editedTeacher.body.teacher.designation === 'Head of Department');

  const teacherFormData = new FormData();
  teacherFormData.append('file', new Blob([PNG], { type: 'image/png' }), 'teacher.png');
  check('admin uploads a teacher photo', (await admin.raw('POST', `/api/admin/teachers/${teacherId}/photo`, teacherFormData, true)).status === 200);

  const assigned = await admin.post(`/api/admin/teachers/${teacherId}/assign`, { class: 'Grade 10', section: 'A', subject: 'Physics' });
  check('admin assigns a subject/class/section', assigned.status === 200 && assigned.body.assignments.some((a) => a.subject === 'Physics'));

  const teacherSuspended = await admin.post(`/api/admin/teachers/${teacherId}/status`, { status: 'on_leave' });
  check('admin sets staff on leave', teacherSuspended.status === 200 && teacherSuspended.body.teacher.account_status === 'on_leave');
  check('on-leave teacher session is invalid', (await teacherClient.get('/api/auth/session')).body.authenticated === false);
  check('on-leave teacher cannot sign in', (await new Client().login('teacher', 'T-9001', 'TestTeacher@123')).status === 403);

  const teacherDetail = await admin.get(`/api/admin/teachers/${teacherId}`);
  check('teacher detail carries its audit history', teacherDetail.status === 200 && Array.isArray(teacherDetail.body.audit_history)
    && teacherDetail.body.audit_history.some((l) => l.action === 'teacher.updated'));

  const teacherSearched = await admin.get('/api/admin/teachers?q=Test%20Teacher&status=on_leave&department=Commerce');
  check('admin searches and filters staff', teacherSearched.status === 200 && teacherSearched.body.teachers.some((t) => t.id === teacherId));

  section('Maya chat reply carries no model details');
  const mayaChat = await admin.post('/api/ai/chat', { message: 'Explain photosynthesis in simple steps.' });
  check('Maya replies through the backend', mayaChat.status === 200 && Boolean(mayaChat.body.reply));
  check('chat response hides the model and provider', mayaChat.body && !('model' in mayaChat.body) && mayaChat.body.assistant === 'Maya');
  check('chat response contains no API key or model name', !JSON.stringify(mayaChat.body).includes('nemotron') && !JSON.stringify(mayaChat.body).includes('nvapi'));

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exitCode = 1;
})().catch((error) => { console.error(error); process.exitCode = 1; });
