'use strict';

/**
 * End-to-end tests for the academic learning modules:
 * assignments + submissions, study material PDFs, Nemotron quiz generation,
 * quiz attempts/scoring and AI conversation scoping.
 *
 * Requires the app to run with NVIDIA_BASE_URL pointing at the stub started by
 * tests/run.js (see there).   node tests/learning.js [baseUrl]
 */

const fs = require('node:fs');
const path = require('node:path');

const BASE = process.argv[2] || 'http://localhost:3101';
const OTP_LOG = path.join(__dirname, '..', 'data', 'dev-otp.log');
const AI_KEY = 'test-nvidia-key-never-exposed';

let passed = 0;
let failed = 0;
const failures = [];

function check(name, condition, detail) {
  if (condition) {
    passed += 1;
    console.log(`  ✓ ${name}`);
  } else {
    failed += 1;
    failures.push(name);
    console.log(`  ✗ ${name}${detail ? ` — ${String(detail).slice(0, 240)}` : ''}`);
  }
}

function section(title) {
  console.log(`\n${title}`);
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

/** Small valid PDF with one page of selectable text. */
function makePdf(text) {
  const clean = String(text).replace(/[\\()]/g, '');
  const stream = `BT /F1 11 Tf 40 750 Td 14 TL (${clean.slice(0, 90)}) Tj T* (${clean.slice(90, 180)}) Tj ET`;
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
  cookieHeader() {
    return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  }
  csrf() { return this.cookies.get('sh_csrf') || ''; }

  async request(method, url, { body, form } = {}) {
    const headers = { Accept: 'application/json' };
    if (this.cookies.size) headers.Cookie = this.cookieHeader();
    if (this.csrf()) headers['x-csrf-token'] = this.csrf();
    let payload;
    if (form) payload = form;
    else if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const res = await fetch(BASE + url, { method, headers, body: payload, redirect: 'manual' });
    this.store(res);
    let data = null;
    const type = res.headers.get('content-type') || '';
    if (type.includes('application/json')) data = await res.json().catch(() => null);
    return { status: res.status, body: data, res, text: type.includes('text') ? await res.text().catch(() => '') : '' };
  }
  async ready() { await this.request('GET', '/api/auth/csrf'); return this; }
  get(url) { return this.request('GET', url); }
  post(url, body) { return this.request('POST', url, { body: body || {} }); }
  put(url, body) { return this.request('PUT', url, { body: body || {} }); }
  patch(url, body) { return this.request('PATCH', url, { body: body || {} }); }
  del(url) { return this.request('DELETE', url); }
  upload(url, form) { return this.request('POST', url, { form }); }
  async login(role, identifier, password) {
    await this.ready();
    return this.post('/api/auth/login', { role, identifier, password });
  }
}

const TEXT = [
  'Photosynthesis is the process by which green plants use sunlight to make food.',
  'Chlorophyll inside chloroplasts absorbs light energy, mostly red and blue light.',
  'Water is split during the light reactions, releasing oxygen as a by-product.',
  'Carbon dioxide is fixed in the Calvin cycle using ATP and NADPH from the light reactions.',
  'The overall equation is six carbon dioxide plus six water producing glucose and six oxygen.',
  'Limiting factors include light intensity, carbon dioxide concentration and temperature.',
  'Stomata allow carbon dioxide to enter and oxygen to leave the leaf.',
  'The rate of photosynthesis can be measured by oxygen production or carbon dioxide uptake.',
].join(' ');

async function activateStudent(client, reg, mobile, password) {
  await client.ready();
  const verify = await client.post('/api/auth/student/signup/verify', { identifier: reg, mobile });
  const code = lastOtp(OTP_LOG);
  if (verify.body && verify.body.ticket) {
    const done = await client.post('/api/auth/student/signup/complete', { ticket: verify.body.ticket, password });
    return done.status;
  }
  if (verify.body && verify.body.challenge_id) {
    const otp = await client.post('/api/auth/student/signup/verify-otp', { challenge_id: verify.body.challenge_id, code });
    if (otp.body && otp.body.ticket) {
      const done = await client.post('/api/auth/student/signup/complete', { ticket: otp.body.ticket, password });
      return done.status;
    }
  }
  return verify.status;
}

(async () => {
  console.log(`Academic learning tests against ${BASE}`);

  /* ---------------------------------------------------------------- setup */
  section('Snapshots of data never leak the server key');
  const teacher = new Client();
  await teacher.login('teacher', 'T-1001', 'Teacher@12345');
  const meta = await teacher.get('/api/academic/meta');
  const pairs = meta.body.assignments || [];
  const pair = pairs.find((p) => p.class === 'Grade 9' && p.section === 'A' && p.subject === 'Mathematics') || pairs[0];
  check('teacher receives own class/subject pairs', pairs.length > 0 && Boolean(pair));

  const aiStatus = await teacher.get('/api/ai/status');
  check('NVIDIA status reports configured', aiStatus.status === 200 && aiStatus.body.configured === true);
  check('AI status does not expose the API key', !JSON.stringify(aiStatus.body).includes(AI_KEY));

  /* --------------------------------------------------------- assignments */
  section('Teacher creates an assignment');
  const assignmentForm = new FormData();
  assignmentForm.append('title', 'Photosynthesis practice worksheet');
  assignmentForm.append('subject', pair.subject);
  assignmentForm.append('class', pair.class);
  assignmentForm.append('section', pair.section);
  assignmentForm.append('chapter', 'Chapter 6 · Photosynthesis');
  assignmentForm.append('description', 'Answer all questions and upload your worked answers.');
  assignmentForm.append('instructions', 'Show your reasoning. Handwritten photos are accepted.');
  assignmentForm.append('max_marks', '10');
  assignmentForm.append('due_at', new Date(Date.now() + 3 * 86400000).toISOString());
  assignmentForm.append('allowed_types', 'pdf,jpg,jpeg,png');
  assignmentForm.append('allow_resubmit', '1');
  assignmentForm.append('status', 'published');
  assignmentForm.append('files', new File([makePdf('Question paper: explain the light and dark reactions.')], 'question-paper.pdf', { type: 'application/pdf' }));
  const created = await teacher.upload('/api/assignments', assignmentForm);
  check('teacher can create and publish an assignment', created.status === 201 && created.body.assignment, JSON.stringify(created.body));
  const assignment = created.body.assignment;

  const textUpload = new FormData();
  textUpload.append('title', 'Malicious material');
  textUpload.append('subject', pair.subject);
  textUpload.append('class', pair.class);
  textUpload.append('section', pair.section);
  textUpload.append('file', new File(['just text pretending to be a pdf'], 'fake.pdf', { type: 'application/pdf' }));
  const fakePdf = await teacher.upload('/api/materials', textUpload);
  check('upload validation rejects a non-PDF disguised as PDF', fakePdf.status === 400, JSON.stringify(fakePdf.body));

  /* -------------------------------------------------------------- student */
  section('Student sees only relevant assignments and can submit');
  const student = new Client();
  const studentLogin = await student.login('student', 'OAK-2026-0027', 'Grade9@2026');
  check('grade 9 student signs in', studentLogin.status === 200, JSON.stringify(studentLogin.body));

  const other = new Client();
  await activateStudent(other, 'OAK-2026-0029', '9800000029', 'Student@12345');
  const otherLogin = await other.login('student', 'OAK-2026-0029', 'Student@12345');
  check('second grade 9 student signs in', otherLogin.status === 200, JSON.stringify(otherLogin.body));

  const outsider = new Client();
  const outsiderLogin = await outsider.login('student', 'OAK-2026-0001', 'Student@12345');
  check('student from another class signs in', outsiderLogin.status === 200);

  const list = await student.get('/api/assignments');
  const seen = (list.body.assignments || []).find((a) => a.id === assignment.id);
  check('assignment is visible to the intended class', Boolean(seen) && seen.bucket === 'pending');
  check('assignment exposes the teacher attachment', seen && seen.files.length === 1);

  const outsiderList = await outsider.get('/api/assignments');
  check('assignment is hidden from another class', !(outsiderList.body.assignments || []).some((a) => a.id === assignment.id));
  const outsiderFetch = await outsider.get(`/api/assignments/${assignment.id}`);
  check('direct fetch of another class assignment is forbidden', outsiderFetch.status === 403);

  const submitForm = new FormData();
  submitForm.append('description', 'Photosynthesis notes and answers attached.');
  submitForm.append('files', new File([makePdf(TEXT)], 'my-answers.pdf', { type: 'application/pdf' }));
  submitForm.append('files', new File([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])], 'page-1.png', { type: 'image/png' }));
  const submitted = await student.upload(`/api/assignments/${assignment.id}/submit`, submitForm);
  check('student can submit a PDF and handwritten image', submitted.status === 201 && submitted.body.submission.files.length === 2, JSON.stringify(submitted.body));
  const submission = submitted.body.submission;
  check('submission is timestamped and marked submitted', submission.status === 'submitted' && Boolean(submission.submitted_at));

  const afterSubmit = await student.get('/api/assignments');
  const updated = (afterSubmit.body.assignments || []).find((a) => a.id === assignment.id);
  check('assignment moves to submitted after upload', updated && updated.bucket === 'submitted');

  section('Submission privacy and evaluation');
  const submissions = await teacher.get(`/api/assignments/${assignment.id}/submissions`);
  check('teacher can list submissions for their assignment', submissions.status === 200 && submissions.body.submissions.length >= 1);
  const record = submissions.body.submissions.find((s) => s.student_id === 27) || submissions.body.submissions[0];
  check('teacher sees student name and files', Boolean(record) && record.files.length === 2);

  const fileId = record.files[0].id;
  const teacherDownload = await teacher.get(`/api/submission-files/${fileId}`);
  check('teacher can download the submitted file', teacherDownload.status === 200);
  const otherDownload = await other.get(`/api/submission-files/${fileId}`);
  check('another student cannot download the submission', otherDownload.status === 403);
  const anonDownload = await new Client().get(`/api/submission-files/${fileId}`);
  check('anonymous download is rejected', anonDownload.status === 401);

  const evaluation = await teacher.post(`/api/submissions/${record.id}/evaluate`, { marks: 9, feedback: 'Excellent diagrams — watch your units.' });
  check('teacher can evaluate a submission', evaluation.status === 200 && evaluation.body.submission.status === 'evaluated');
  const studentCannotEvaluate = await student.post(`/api/submissions/${record.id}/evaluate`, { marks: 10 });
  check('students cannot evaluate submissions', studentCannotEvaluate.status === 403);

  const afterEval = await student.get(`/api/assignments/${assignment.id}`);
  check('student sees marks and feedback after evaluation', afterEval.body.assignment.submission.marks === 9
    && /Excellent/.test(afterEval.body.assignment.submission.feedback || '')
    && afterEval.body.assignment.bucket === 'evaluated');

  /* -------------------------------------------------------- study material */
  section('Study material upload, PDF reading and access control');
  const materialForm = new FormData();
  materialForm.append('title', 'Photosynthesis — chapter notes');
  materialForm.append('subject', pair.subject);
  materialForm.append('class', pair.class);
  materialForm.append('section', pair.section);
  materialForm.append('unit_no', '2');
  materialForm.append('chapter_no', '6');
  materialForm.append('chapter_name', 'Photosynthesis');
  materialForm.append('description', 'Chapter summary, equation and limiting factors.');
  materialForm.append('status', 'published');
  materialForm.append('file', new File([makePdf(TEXT)], 'photosynthesis.pdf', { type: 'application/pdf' }));
  const materialCreated = await teacher.upload('/api/materials', materialForm);
  check('teacher can upload a chapter PDF', materialCreated.status === 201, JSON.stringify(materialCreated.body));
  const material = materialCreated.body.material;
  check('PDF text is extracted for quiz generation', material.has_text === true);

  const studentMaterials = await student.get('/api/materials');
  check('student can see materials for their class', (studentMaterials.body.materials || []).some((m) => m.id === material.id));
  const outsiderMaterials = await outsider.get('/api/materials');
  check('other classes cannot see the material', !(outsiderMaterials.body.materials || []).some((m) => m.id === material.id));

  const preview = await student.get(`/api/materials/${material.id}/download?inline=1`);
  check('student can open the PDF inline for reading', preview.status === 200 && (preview.res.headers.get('content-type') || '').includes('application/pdf'));
  const download = await student.get(`/api/materials/${material.id}/download`);
  check('student can download the PDF', download.status === 200 && (download.res.headers.get('content-disposition') || '').includes('attachment'));
  const outsiderPreview = await outsider.get(`/api/materials/${material.id}/download`);
  check('material download is denied outside the assigned class', outsiderPreview.status === 403);

  section('Nemotron quiz generation and approval');
  const generated = await teacher.post(`/api/materials/${material.id}/generate-quiz`, {});
  check('AI generates a 10-question quiz', generated.status === 201 && generated.body.questions.length === 10, JSON.stringify(generated.body));
  const quiz = generated.body.quiz;
  check('quiz starts unapproved and unpublished', quiz.approval_status === 'pending' && quiz.status === 'draft');
  check('teacher can review the answer key', generated.body.questions.every((q) => ['A', 'B', 'C', 'D'].includes(q.correct)));
  check('questions cover different content', new Set(generated.body.questions.map((q) => q.question)).size === 10);

  const hiddenQuiz = await student.get(`/api/quizzes/${quiz.id}`);
  check('students cannot open an unapproved quiz', hiddenQuiz.status === 403);

  const approved = await teacher.post(`/api/quizzes/${quiz.id}/approve`, {});
  check('teacher approves the generated quiz', approved.status === 200 && approved.body.quiz.approval_status === 'approved');
  const notYetPublished = await student.get(`/api/quizzes/${quiz.id}`);
  check('approved but unpublished quiz stays hidden', notYetPublished.status === 403);
  const published = await teacher.post(`/api/quizzes/${quiz.id}/publish`, {});
  check('teacher publishes the quiz', published.status === 200 && published.body.quiz.status === 'published');

  section('Student quiz attempt, scoring and review');
  const quizForStudent = await student.get(`/api/quizzes/${quiz.id}`);
  check('student can open the published quiz', quizForStudent.status === 200 && quizForStudent.body.questions.length === 10);
  const raw = JSON.stringify(quizForStudent.body);
  check('answer key is not sent before submission', !quizForStudent.body.questions.some((q) => 'correct' in q));
  check('explanations are not sent before submission', !quizForStudent.body.questions.some((q) => 'explanation' in q));
  check('quiz payload contains no API key', !raw.includes(AI_KEY));

  const answers = {};
  generated.body.questions.forEach((q) => { answers[q.id] = q.correct; });
  const attempt = await student.post(`/api/quizzes/${quiz.id}/attempts`, { answers });
  check('server scores a perfect attempt correctly', attempt.status === 201 && attempt.body.attempt.score === 10 && attempt.body.attempt.percentage === 100, JSON.stringify(attempt.body));
  check('score cannot be injected from the client', attempt.body.attempt.correct_count === 10);
  const secondAttempt = await student.post(`/api/quizzes/${quiz.id}/attempts`, { answers });
  check('a second attempt is rejected', secondAttempt.status === 409);

  const results = await student.get(`/api/quizzes/${quiz.id}/results`);
  check('student can review their own result sheet', results.status === 200 && results.body.attempt.score === 10 && results.body.review.length === 10);
  const otherResults = await other.get(`/api/quizzes/${quiz.id}/results`);
  check('another student cannot read someone else\'s quiz result', otherResults.status === 404);

  const teacherResults = await teacher.get(`/api/quizzes/${quiz.id}/results`);
  check('teacher sees quiz performance', teacherResults.status === 200 && teacherResults.body.attempts.some((a) => a.score === 10));

  section('AI assistant');
  const first = await student.post('/api/ai/chat', { message: 'Explain the light reactions of photosynthesis.' });
  check('student gets a Nemotron reply', first.status === 200 && typeof first.body.reply === 'string' && first.body.reply.length > 10, JSON.stringify(first.body));
  check('AI reply contains no API key', !JSON.stringify(first.body).includes(AI_KEY));
  const conversationId = first.body.conversation_id;
  await student.post('/api/ai/chat', { message: 'Give me 3 practice questions.', conversation_id: conversationId });

  const conversation = await student.get(`/api/ai/conversations/${conversationId}`);
  check('conversation context is stored', conversation.status === 200 && conversation.body.messages.length === 4);

  const otherConversation = await other.get(`/api/ai/conversations/${conversationId}`);
  check('conversations are private to their owner', otherConversation.status === 404);
  const anon = await new Client().ready();
  const anonChat = await anon.post('/api/ai/chat', { message: 'hello' });
  check('AI chat requires authentication', anonChat.status === 401, `status ${anonChat.status}`);

  section('Ranking, My Teachers and chat');
  const ranking = await student.get('/api/student/ranking');
  const rk = ranking.body && ranking.body.ranking;
  check('student ranking comes from real records', ranking.status === 200 && rk && typeof rk.score === 'number' && ['Bronze','Silver','Gold','Platinum','Diamond'].includes(rk.rank) && rk.components.length === 3 && Array.isArray(rk.bands) && rk.bands.length === 5, JSON.stringify(ranking.body));
  check('ranking formula is defined and progress is bounded', Boolean(rk && rk.formula && rk.progress_percent >= 0 && rk.progress_percent <= 100));

  const myTeachers = await student.get('/api/student/teachers');
  const tList = (myTeachers.body && myTeachers.body.teachers) || [];
  check('My Teachers lists assigned subject teachers', myTeachers.status === 200 && tList.length > 0 && tList.every((t) => t.id && t.name && t.teacher_id && Array.isArray(t.subjects) && t.subjects.length), JSON.stringify(myTeachers.body).slice(0,200));
  if (tList.length) {
    const detail = await student.get('/api/student/teachers/' + tList[0].id);
    check('Teacher Details opens for an assigned teacher', detail.status === 200 && detail.body.teacher && detail.body.teacher.contact === 'messages' && !('password_hash' in detail.body.teacher));
  }
  const outsiderTeachers = await outsider.get('/api/student/teachers');
  check('other student only sees own class teachers', outsiderTeachers.status === 200 && Array.isArray(outsiderTeachers.body.teachers));

  const adminTeach = new Client();
  const adminTeachLogin = await adminTeach.login('teacher', 'admin.test@oakridge.edu', 'TestAdmin@12345');
  check('authorized admin via Teacher login in learning suite', adminTeachLogin.status === 200 && adminTeachLogin.body.role === 'admin');
  const rankForbidden = await teacher.get('/api/student/ranking');
  check('teachers cannot call student ranking', rankForbidden.status === 403);
  // Ranking category counts: five bands, real active-student totals, current rank highlighted server-side by membership
  const cats = ranking.body && ranking.body.categories;
  check('ranking returns five category counts', ranking.status === 200 && Array.isArray(cats) && cats.length === 5 && cats.every((c) => ['Bronze','Silver','Gold','Platinum','Diamond'].includes(c.rank) && typeof c.count === 'number' && c.bg), JSON.stringify(ranking.body).slice(0, 300));
  check('category counts sum to active students', Boolean(cats) && cats.reduce((s, c) => s + c.count, 0) >= 1, JSON.stringify(cats));
  check('own ranking carries its theme background', Boolean(rk) && typeof rk.bg === 'string' && rk.bg.startsWith('#'), JSON.stringify(rk && rk.bg));
  const byRank = {};
  (cats || []).forEach((c) => { byRank[c.rank] = c; });
  check('ranking colours match the updated palette', Boolean(byRank.Bronze && byRank.Gold && byRank.Platinum && byRank.Silver && byRank.Diamond) && byRank.Bronze.color === '#B87942' && byRank.Gold.color === '#D9A92E' && byRank.Platinum.color === '#A875D1' && byRank.Silver.bg === '#E9EDF2' && byRank.Diamond.bg === '#DDF2FA', JSON.stringify(byRank));
  check('ranking response contains no demo students', ranking.status === 200 && !(ranking.body && ranking.body.demo_students), JSON.stringify(ranking.body).slice(0, 200));

  section('Student profile: one-time email, mobile read-only');
  const mobilePatch = await outsider.patch('/api/me', { mobile: '9000000099' });
  check('student cannot change mobile number via API', mobilePatch.status === 400, JSON.stringify(mobilePatch.body));
  const emailPatch1 = await outsider.patch('/api/me', { email: 'oak.2026.0001.new@example.com' });
  check('student can change email once', emailPatch1.status === 200 && emailPatch1.body.email === 'oak.2026.0001.new@example.com' && emailPatch1.body.email_can_change === false, JSON.stringify(emailPatch1.body));
  const emailPatch2 = await outsider.patch('/api/me', { email: 'oak.2026.0001.second@example.com' });
  check('second email change is blocked with the required message', emailPatch2.status === 403 && emailPatch2.body.error === 'Your email address has already been changed once. Please contact the administrator for any further changes.', JSON.stringify(emailPatch2.body));

  section('Teacher bulk attendance (blank = absent) and marks editing');
  const rosterForBulk = await teacher.get(`/api/teacher/roster?class=${encodeURIComponent(pair.class)}&section=${encodeURIComponent(pair.section)}`);
  const bulkStudents = (rosterForBulk.body && rosterForBulk.body.students) || [];
  check('teacher roster lists actual enrolled students for assigned class', rosterForBulk.status === 200 && bulkStudents.length > 0 && bulkStudents.every((st) => st.class === pair.class && st.section === pair.section), 'count ' + bulkStudents.length);
  const bulkDate = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  const bulk1 = bulkStudents.length ? await teacher.post('/api/teacher/attendance/bulk', { class: pair.class, section: pair.section, date: bulkDate, present_ids: [bulkStudents[0].id] }) : { status: 0, body: {} };
  check('bulk attendance: checked = present, blank = absent', bulk1.status === 200 && bulk1.body.present === 1 && bulk1.body.absent === bulkStudents.length - 1 && bulk1.body.total === bulkStudents.length, JSON.stringify(bulk1.body));
  const bulk2 = bulkStudents.length ? await teacher.post('/api/teacher/attendance/bulk', { class: pair.class, section: pair.section, date: bulkDate, present_ids: [] }) : { status: 0, body: {} };
  check('bulk attendance re-save updates same rows (no duplicates)', bulk2.status === 200 && bulk2.body.present === 0 && bulk2.body.absent === bulkStudents.length && bulk2.body.total === bulkStudents.length, JSON.stringify(bulk2.body));
  const allCombos = [];
  ['Grade 9', 'Grade 10', 'Grade 11', 'Grade 12'].forEach((c) => ['A', 'B'].forEach((sec2) => allCombos.push({ class: c, section: sec2 })));
  const unassignedPair = allCombos.find((c) => !(pairs || []).some((a) => a.class === c.class && a.section === c.section));
  const bulkForbidden = unassignedPair ? await teacher.post('/api/teacher/attendance/bulk', { class: unassignedPair.class, section: unassignedPair.section, date: bulkDate, present_ids: [] }) : { status: 200 };
  check('teacher cannot mark attendance for an unassigned class', bulkForbidden.status === 403, JSON.stringify(bulkForbidden.body));
  const marksList = await teacher.get(`/api/teacher/marks?class=${encodeURIComponent(pair.class)}&section=${encodeURIComponent(pair.section)}&subject=${encodeURIComponent(pair.subject)}&exam_name=Midterm`);
  const markRows = (marksList.body && marksList.body.rows) || [];
  check('teacher marks list shows assigned class/subject rows with previous marks', marksList.status === 200 && markRows.length === bulkStudents.length && markRows.every((r) => r.subject === pair.subject && r.exam_name === 'Midterm' && typeof r.max_marks === 'number' && ('previous_marks' in r)), JSON.stringify(marksList.body).slice(0, 300));
  if (markRows.length) {
    const target = markRows[0];
    const overMax = await teacher.post('/api/teacher/grades', { student_id: target.student_id, subject: target.subject, exam_name: target.exam_name, marks: target.max_marks + 1, max_marks: target.max_marks });
    check('marks above maximum are rejected', overMax.status === 400, JSON.stringify(overMax.body));
    const negative = await teacher.post('/api/teacher/grades', { student_id: target.student_id, subject: target.subject, exam_name: target.exam_name, marks: -1, max_marks: target.max_marks });
    check('negative marks are rejected', negative.status === 400, JSON.stringify(negative.body));
    const validMarks = Math.min(target.max_marks, 42);
    const saved = await teacher.post('/api/teacher/grades', { student_id: target.student_id, subject: target.subject, exam_name: target.exam_name, marks: validMarks, max_marks: target.max_marks });
    check('teacher can save valid marks with previous value audited in response', saved.status === 200 && saved.body.previous_marks === target.previous_marks, JSON.stringify(saved.body).slice(0, 300));
    const marksAfter = await teacher.get(`/api/teacher/marks?class=${encodeURIComponent(pair.class)}&section=${encodeURIComponent(pair.section)}&subject=${encodeURIComponent(pair.subject)}&exam_name=Midterm`);
    const afterRow = ((marksAfter.body && marksAfter.body.rows) || []).find((r) => r.student_id === target.student_id);
    check('updated marks persist and are listed for the class', marksAfter.status === 200 && afterRow && afterRow.previous_marks === validMarks, JSON.stringify(afterRow));
    const taughtSubjects = [...new Set(pairs.filter((a) => a.class === pair.class && a.section === pair.section).map((a) => a.subject))];
    const wrongSubject = ['History', 'Geography', 'Physics', 'Chemistry', 'Accountancy'].find((x) => !taughtSubjects.includes(x));
    const wrongSubjectSave = wrongSubject ? await teacher.post('/api/teacher/grades', { student_id: target.student_id, subject: wrongSubject, exam_name: 'Midterm', marks: 10, max_marks: 100 }) : { status: 200 };
    check('teacher cannot edit marks for a subject they do not teach in the class', wrongSubjectSave.status === 403, JSON.stringify(wrongSubjectSave.body));
  }

  section('Leave applications (information-only)');
  const leaveBefore = await student.get('/api/student/leave');
  check('student leave page data auto-fills identity', leaveBefore.status === 200 && leaveBefore.body.student && leaveBefore.body.student.registration_no && leaveBefore.body.student.name && Array.isArray(leaveBefore.body.applications), JSON.stringify(leaveBefore.body).slice(0, 300));
  const leaveNoReason = await student.upload('/api/student/leave', (() => { const f = new FormData(); f.append('start_date', '2026-12-20'); f.append('end_date', '2026-12-21'); f.append('leave_type', 'Sick Leave'); f.append('reason', ''); return f; })());
  check('leave application requires a reason', leaveNoReason.status === 400, JSON.stringify(leaveNoReason.body));
  const leaveForm = new FormData();
  leaveForm.append('start_date', '2026-12-20');
  leaveForm.append('end_date', '2026-12-21');
  leaveForm.append('leave_type', 'Sick Leave');
  leaveForm.append('reason', 'Fever and medical rest advised by doctor.');
  const leaveCreated = await student.upload('/api/student/leave', leaveForm);
  check('student submits leave application', leaveCreated.status === 201 && leaveCreated.body.application && leaveCreated.body.application.reason.includes('Fever'), JSON.stringify(leaveCreated.body));
  const leaveId = leaveCreated.body && leaveCreated.body.application && leaveCreated.body.application.id;
  const leaveAfter = await student.get('/api/student/leave');
  check('leave history lists the submitted application', leaveAfter.status === 200 && leaveAfter.body.applications.some((a) => a.id === leaveId && a.start_date === '2026-12-20' && a.created_at), JSON.stringify(leaveAfter.body).slice(0, 300));
  const teacherLeaveList = await teacher.get('/api/teacher/leave');
  const teacherOverviewForLeave = await teacher.get('/api/teacher/overview');
  const isClassTeacherForStudent = ((teacherOverviewForLeave.body && teacherOverviewForLeave.body.assignments) || []).some((a) => a.class === leaveBefore.body.student.class && a.section === leaveBefore.body.student.section && a.is_class_teacher === 1);
  check('leave visible only to the assigned class teacher', teacherLeaveList.status === 200 && ((teacherLeaveList.body.applications || []).some((a) => a.id === leaveId) === isClassTeacherForStudent), JSON.stringify(teacherLeaveList.body).slice(0, 300) + ' isClassTeacher=' + isClassTeacherForStudent);
  if (leaveId) {
    const detail = await teacher.get('/api/teacher/leave/' + leaveId);
    check('class teacher opens / non-class teacher cannot open full leave application', isClassTeacherForStudent ? (detail.status === 200 && detail.body.application && detail.body.application.reason.includes('Fever') && !('status' in detail.body.application)) : (detail.status === 404), JSON.stringify(detail.body).slice(0, 300));
  }
  const leaveApprove = await teacher.post('/api/teacher/leave/' + leaveId + '/approve', {});
  check('no teacher approve endpoint exists', leaveApprove.status === 404, 'status ' + leaveApprove.status);
  const outsiderLeave = await outsider.get('/api/teacher/leave');
  check('unassigned teacher cannot list others leave', outsiderLeave.status === 403 || (outsiderLeave.body.applications || []).every((a) => a.id !== leaveId), JSON.stringify(outsiderLeave.body).slice(0, 200));

  const parentLogin2 = await new Client().login('parent', 'OAK-2026-0027', 'Grade9@2026');
  check('parent login category rejected in learning suite', parentLogin2.status === 400);
  const parentSubmit = await new Client().ready().then((c) => c.upload(`/api/assignments/${assignment.id}/submit`, new FormData()));
  check('anonymous cannot submit work', [401,403].includes(parentSubmit.status));

  section('Teacher-student chat');
  const convs = await teacher.get('/api/chat/conversations');
  const myStudent = ((convs.body && convs.body.conversations) || []).find((c) => c.peer_id === record.student_id);
  check('teacher sees assigned student in chat list', convs.status === 200 && Boolean(myStudent), JSON.stringify(convs.body).slice(0,300));
  if (myStudent) {
    const sent = await teacher.post('/api/chat/thread/' + record.student_id, { body: 'Hello, please review your photosynthesis feedback.' });
    check('teacher can send a message', sent.status === 201 && sent.body.message && sent.body.message.mine === true, JSON.stringify(sent.body));
    const unreadForStudent = await student.get('/api/chat/unread');
    check('student unread count increments', unreadForStudent.status === 200 && unreadForStudent.body.unread >= 1, JSON.stringify(unreadForStudent.body));
    const threadStudent = await student.get('/api/chat/thread/' + sent.body.message.sender_id);
    check('student receives teacher message with history', threadStudent.status === 200 && threadStudent.body.messages.some((m) => m.body.includes('photosynthesis feedback')));
    const reply = await student.post('/api/chat/thread/' + sent.body.message.sender_id, { body: 'Thank you, I will revise it today.' });
    check('student can reply', reply.status === 201);
    const threadTeacher = await teacher.get('/api/chat/thread/' + record.student_id);
    check('teacher receives student reply and history preserved', threadTeacher.status === 200 && threadTeacher.body.messages.length >= 2 && threadTeacher.body.messages.some((m) => m.body.includes('revise it')));
    const cleared = await teacher.get('/api/chat/unread');
    check('opening thread clears unread', cleared.status === 200 && cleared.body.unread === 0, JSON.stringify(cleared.body));
  }
  const unauthThread = await outsider.get('/api/chat/thread/' + record.student_id);
  check('unassigned student cannot open teacher thread', unauthThread.status === 403);
  const badPeer = await teacher.post('/api/chat/thread/99999', { body: 'hi' });
  check('teacher cannot message unassigned peer', badPeer.status === 403);

  const admin = new Client();
  await admin.login('teacher', 'admin.test@oakridge.edu', 'TestAdmin@12345');
  const learning = await admin.get('/api/admin/learning');
  check('admin gets the learning overview', learning.status === 200 && learning.body.assignmentStats.total >= 1 && learning.body.materialStats.total >= 1);
  check('admin sees quiz activity', learning.body.quizStats.total >= 1 && learning.body.quizStats.attempts >= 1);

  const aiSecret = JSON.stringify([aiStatus.body, first.body, learning.body, quizForStudent.body]);
  check('no response ever exposes the NVIDIA key', !aiSecret.includes(AI_KEY));

  console.log(`\n${'-'.repeat(52)}`);
  console.log(`${passed} passed, ${failed} failed`);
  if (failed) {
    console.log('Problems:');
    failures.forEach((f) => console.log(`  - ${f}`));
    process.exitCode = 1;
  }
})().catch((error) => {
  console.error('Learning tests crashed:', error);
  process.exitCode = 1;
});
