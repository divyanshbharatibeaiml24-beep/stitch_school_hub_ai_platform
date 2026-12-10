'use strict';

// Load local secrets (NVIDIA_API_KEY, SMTP/Twilio credentials) from .env.
// The file is git-ignored and never shipped to the browser.
try {
  process.loadEnvFile(require('node:path').join(__dirname, '.env'));
} catch (_) {
  /* no .env file — rely on the real process environment */
}

const express = require('express');
const path = require('node:path');
const { db } = require('./db');
const sec = require('./lib/security');

const authRoutes = require('./routes/auth');
const meRoutes = require('./routes/me');
const teacherRoutes = require('./routes/teacher');
const adminRoutes = require('./routes/admin');
const aiRoutes = require('./routes/ai');
const academicRoutes = require('./routes/academics');
const chatRoutes = require('./routes/chat');
const studentExtraRoutes = require('./routes/student');
const leaveRoutes = require('./routes/leave');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const ROOT = __dirname;

app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=()');
  next();
});

app.use(express.json({ limit: '256kb' }));
app.use(express.urlencoded({ extended: false, limit: '64kb' }));
app.use(sec.attachAuth);

/* ------------------------------------------------------------------- api */

app.use('/api/auth', sec.csrfGuard, authRoutes);
app.use('/api/ai', sec.csrfGuard, aiRoutes);
app.use('/api/teacher', sec.csrfGuard, teacherRoutes);
app.use('/api/admin', sec.csrfGuard, adminRoutes);
app.use('/api', sec.csrfGuard, academicRoutes);
app.use('/api', sec.csrfGuard, meRoutes);
app.use('/api', sec.csrfGuard, studentExtraRoutes);
app.use('/api', sec.csrfGuard, leaveRoutes);
app.use('/api/chat', sec.csrfGuard, chatRoutes);

app.use('/api', (req, res) => res.status(404).json({ error: 'Endpoint not found.' }));

/* ------------------------------------------------- protected portal pages */

const DASHBOARDS = {
  student: '/portal/student/dashboard.html',
  teacher: '/portal/teacher/dashboard.html',
  admin: '/portal/admin/dashboard.html',
};

app.use(['/portal/profile.html', '/portal/announcements.html'], (req, res, next) => {
  if (!req.auth) {
    return res.redirect(`/portal/login.html?next=${encodeURIComponent(req.originalUrl)}`);
  }
  return next();
});

app.use('/portal/student', gate('student'));
app.use('/portal/teacher', gate('teacher'));
app.use('/portal/admin', gate('admin'));

function gate(role) {
  return (req, res, next) => {
    if (!req.auth) {
      return res.redirect(`/portal/login.html?next=${encodeURIComponent(req.originalUrl)}`);
    }
    if (req.auth.role !== role) {
      return res.redirect(DASHBOARDS[req.auth.role] || '/portal/login.html');
    }
    return next();
  };
}

/* ------------------------------------------------------ feature page routes */

// Each navigation item is its own URL. These feature pages share one template
// but render only the requested section, and are served only for known views.
const SECTION_PAGES = {
  student: ['assignment', 'submit', 'chapters', 'quizzes', 'quiz-info', 'results', 'reader', 'performance', 'ranking', 'teachers', 'teacher', 'messages', 'attendance', 'timetable', 'leave'],
  teacher: ['classes', 'class', 'students', 'student', 'create-assignment', 'assignment', 'upload-material', 'quizzes', 'review-quiz', 'attendance', 'marks', 'timetable', 'student-messages', 'leave-applications'],
  admin: ['students', 'student', 'add-student', 'edit-student', 'teachers', 'teacher', 'add-teacher', 'edit-teacher', 'approvals', 'classes', 'subjects', 'assignments', 'materials', 'quizzes', 'attendance', 'announcements', 'reports', 'audit', 'settings'],
};

app.get('/portal/:role/:page', (req, res, next) => {
  const { role, page } = req.params;
  if (!page.endsWith('.html')) return next();
  const view = page.slice(0, -5);
  const allowed = SECTION_PAGES[role];
  if (!allowed || !allowed.includes(view)) return next();
  return res.sendFile(path.join(ROOT, 'portal', 'section.html'));
});

/* --------------------------------------------------------------- static */

app.get('/', (req, res) => res.sendFile(path.join(ROOT, 'index.html')));

// Uploaded documents live outside the public web root and must never be
// reachable by direct URL — only through the authorized download routes.
app.use(['/data', '/data/uploads'], (req, res) => res.status(404).type('text/plain').send('Not found.'));

app.use(
  express.static(ROOT, {
    index: ['index.html'],
    setHeaders(res) {
      res.setHeader('Cache-Control', 'no-cache');
    },
  })
);

app.use((req, res) => {
  if (req.path.startsWith('/api')) return res.status(404).json({ error: 'Not found.' });
  res.status(404).sendFile(path.join(ROOT, 'assets', '404.html'), (err) => {
    if (err) res.status(404).type('text/plain').send('404 — page not found.');
  });
});

app.use((err, req, res, _next) => {
  console.error('[server]', err);
  const status = err.status || 500;
  if (req.path.startsWith('/api')) {
    return res.status(status).json({ error: status === 500 ? 'Something went wrong on our side.' : err.message });
  }
  res.status(status).type('text/plain').send('Request failed.');
});

function lanAddresses() {
  const out = [];
  for (const addrs of Object.values(require('node:os').networkInterfaces())) {
    for (const a of addrs || []) {
      if (a.family === 'IPv4' && !a.internal && !out.includes(a.address)) out.push(a.address);
    }
  }
  return out;
}

app.listen(PORT, () => {
  console.log(`Shree Sharada running at http://localhost:${PORT}`);
  for (const ip of lanAddresses()) {
    console.log(`  on this network (phone / tablet): http://${ip}:${PORT}`);
  }
  console.log(`Database: ${require('./db').DB_FILE}`);
  console.log(`Sessions in DB: ${db.prepare('SELECT COUNT(*) AS c FROM login_sessions').get().c}`);
});
