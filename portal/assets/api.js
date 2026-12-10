/* Shree Sharada — shared portal client helpers. */
(function () {
  'use strict';

  const SH = (window.SH = window.SH || {});

  /* ------------------------------------------------------------ requests */

  function csrf() {
    const match = document.cookie.match(/(?:^|;\s*)sh_csrf=([^;]+)/);
    return match ? decodeURIComponent(match[1]) : '';
  }

  // The CSRF cookie is only issued by the API, so a brand-new visitor has none
  // yet. Fetch one before the first state-changing request instead of failing.
  let csrfRequest = null;
  async function ensureCsrf() {
    if (csrf()) return csrf();
    if (!csrfRequest) {
      csrfRequest = fetch('/api/auth/csrf', {
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      })
        .catch(() => null)
        .then(() => { csrfRequest = null; });
    }
    await csrfRequest;
    return csrf();
  }

  async function request(path, { method = 'GET', body, signal } = {}) {
    if (method !== 'GET' && method !== 'HEAD') await ensureCsrf();

    const headers = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const token = csrf();
    if (token) headers['x-csrf-token'] = token;

    const res = await fetch(path, {
      method,
      headers,
      credentials: 'same-origin',
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });

    let payload = null;
    const type = res.headers.get('content-type') || '';
    if (type.includes('application/json')) payload = await res.json().catch(() => null);

    if (!res.ok) {
      const error = new Error((payload && payload.error) || `Request failed (${res.status})`);
      error.status = res.status;
      error.payload = payload;
      throw error;
    }
    return payload;
  }

  /* -------------------------------------------------------------- uploads */

  // Multipart requests cannot go through the JSON helper: build the body and
  // send the CSRF header directly.
  async function upload(path, formData, method = 'POST') {
    await ensureCsrf();
    const headers = { Accept: 'application/json' };
    const token = csrf();
    if (token) headers['x-csrf-token'] = token;
    const res = await fetch(path, { method, headers, body: formData, credentials: 'same-origin' });
    let payload = null;
    const type = res.headers.get('content-type') || '';
    if (type.includes('application/json')) payload = await res.json().catch(() => null);
    if (!res.ok) {
      const error = new Error((payload && payload.error) || `Upload failed (${res.status})`);
      error.status = res.status;
      error.payload = payload;
      throw error;
    }
    return payload;
  }

  SH.api = request;
  SH.upload = upload;
  SH.ensureCsrf = ensureCsrf;
  SH.get = (path, opts) => request(path, opts);
  SH.post = (path, body) => request(path, { method: 'POST', body: body || {} });
  SH.put = (path, body) => request(path, { method: 'PUT', body: body || {} });
  SH.patch = (path, body) => request(path, { method: 'PATCH', body: body || {} });
  SH.del = (path) => request(path, { method: 'DELETE' });

  /* --------------------------------------------------------------- toast */

  function toastContainer() {
    let host = document.querySelector('.sh-toasts');
    if (!host) {
      host = document.createElement('div');
      host.className = 'sh-toasts';
      host.setAttribute('role', 'status');
      host.setAttribute('aria-live', 'polite');
      document.body.appendChild(host);
    }
    return host;
  }

  const ICONS = { success: 'check_circle', error: 'error', info: 'info' };

  SH.toast = function toast(message, type = 'info') {
    const host = toastContainer();
    const el = document.createElement('div');
    el.className = `sh-toast sh-toast--${type}`;
    el.innerHTML =
      `<span class="material-symbols-outlined" aria-hidden="true">${ICONS[type] || 'info'}</span>` +
      `<span>${SH.esc(message)}</span>`;
    host.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 200ms ease-out, transform 200ms ease-out';
      el.style.transform = 'translateY(8px)';
      setTimeout(() => el.remove(), 220);
    }, type === 'error' ? 5200 : 3600);
  };

  /* --------------------------------------------------------------- modal */

  SH.modal = function modal(id, open) {
    const el = typeof id === 'string' ? document.getElementById(id) : id;
    if (!el) return;
    el.dataset.open = open ? 'true' : 'false';
    if (open) {
      const focusable = el.querySelector('input, select, textarea, button');
      if (focusable) setTimeout(() => focusable.focus(), 180);
    }
  };

  SH.buildModal = function buildModal({ title, body, actions = '', wide = false }) {
    const wrapper = document.createElement('div');
    wrapper.className = 'sh-modal';
    wrapper.dataset.open = 'false';
    wrapper.innerHTML = `
      <div class="sh-modal__panel" style="${wide ? 'max-width:620px' : ''}" role="dialog" aria-modal="true">
        <div class="flex items-start justify-between gap-3 mb-1">
          <h2 class="font-title text-title-lg text-on-surface">${SH.esc(title)}</h2>
          <button type="button" class="sh-btn sh-btn--icon sh-btn--ghost" data-close aria-label="Close">
            <span class="material-symbols-outlined" aria-hidden="true">close</span>
          </button>
        </div>
        <div data-body>${body}</div>
        ${actions ? `<div class="flex flex-wrap justify-end gap-2 mt-6" data-actions>${actions}</div>` : ''}
      </div>`;
    document.body.appendChild(wrapper);
    wrapper.addEventListener('click', (event) => {
      if (event.target === wrapper || event.target.closest('[data-close]')) SH.modal(wrapper, false);
    });
    return wrapper;
  };

  SH.confirm = function confirm({ title, message, confirmLabel = 'Confirm', danger = false }) {
    return new Promise((resolve) => {
      const modal = SH.buildModal({
        title,
        body: `<p class="font-body text-body-md text-on-surface-variant leading-6">${SH.esc(message)}</p>`,
        actions:
          '<button type="button" class="sh-btn sh-btn--ghost" data-close>Cancel</button>' +
          `<button type="button" class="sh-btn ${danger ? 'sh-btn--danger' : 'sh-btn--primary'}" data-confirm>${SH.esc(confirmLabel)}</button>`,
      });
      SH.modal(modal, true);
      const finish = (value) => {
        SH.modal(modal, false);
        setTimeout(() => modal.remove(), 260);
        resolve(value);
      };
      modal.querySelector('[data-confirm]').addEventListener('click', () => finish(true));
      modal.querySelector('[data-close]').addEventListener('click', () => finish(false));
      modal.addEventListener('click', (event) => {
        if (event.target === modal) finish(false);
      });
    });
  };

  /* ------------------------------------------------------------- session */

  SH.session = () => request('/api/auth/session');

  SH.logout = async function logout() {
    try {
      await request('/api/auth/logout', { method: 'POST', body: {} });
    } catch (_) {
      /* ignore — still navigate away */
    }
    window.location.replace('/portal/login.html');
  };

  SH.requireRole = async function requireRole(role) {
    const session = await SH.session();
    if (!session.authenticated) {
      const next = encodeURIComponent(window.location.pathname + window.location.search);
      window.location.replace(`/portal/login.html?next=${next}`);
      return null;
    }
    if (role && session.role !== role) {
      window.location.replace(session.redirect || '/portal/login.html');
      return null;
    }
    return session;
  };

  /* --------------------------------------------------------- formatting */

  SH.esc = function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  };

  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  SH.fmtDate = function fmtDate(value, withYear = true) {
    if (!value) return '—';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '—';
    return `${d.getDate()} ${MONTHS[d.getMonth()]}${withYear ? ` ${d.getFullYear()}` : ''}`;
  };

  SH.fmtDateTime = function fmtDateTime(value) {
    if (!value) return '—';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '—';
    const h = d.getHours();
    const m = String(d.getMinutes()).padStart(2, '0');
    return `${SH.fmtDate(value)} · ${((h + 11) % 12) + 1}:${m} ${h < 12 ? 'AM' : 'PM'}`;
  };

  SH.fmtTime = function fmtTime(hhmm) {
    if (!hhmm) return '—';
    const [h, m] = String(hhmm).split(':').map(Number);
    return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
  };

  SH.dayName = (n) => DAYS[n] || '—';
  SH.MONTHS = MONTHS;

  SH.initials = function initials(name) {
    return String(name || '?')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0].toUpperCase())
      .join('');
  };

  SH.avatar = function avatar(name, size = 44) {
    return (
      `<span class="inline-flex items-center justify-center rounded-full bg-gradient-to-br from-primary-container to-secondary text-on-primary-container font-title" ` +
      `style="width:${size}px;height:${size}px;font-size:${Math.round(size * 0.36)}px;border:1px solid rgba(255,255,255,0.22)">${SH.esc(SH.initials(name))}</span>`
    );
  };

  SH.skeleton = function skeleton(lines = 3, height = 14) {
    return Array.from({ length: lines })
      .map((_, i) => `<div class="sh-skeleton" style="height:${height}px;width:${100 - i * 12}%;margin-bottom:8px"></div>`)
      .join('');
  };

  SH.empty = function empty(icon, message) {
    return `<div class="sh-empty"><span class="material-symbols-outlined" aria-hidden="true">${icon}</span><p>${SH.esc(message)}</p></div>`;
  };

  const ACTION_LABELS = {
    'auth.login': 'Signed in',
    'auth.logout': 'Signed out',
    'auth.login_failed': 'Failed sign-in attempt',
    'auth.otp_sent': 'Verification code sent',
    'auth.password_reset': 'Password reset with OTP',
    'student.account_activated': 'Student activated their account',
    'student.created': 'Student record created',
    'student.updated': 'Student record updated',
    'student.status_changed': 'Student account status changed',
    'teacher.created': 'Teacher record created',
    'teacher.updated': 'Teacher record updated',
    'teacher.otp_sent': 'Staff verification code sent',
    'teacher.signup_requested': 'Staff signup requested',
    'teacher.account_activated': 'Staff account activated',
    'teacher.request_approved': 'Staff request approved',
    'teacher.request_declined': 'Staff request declined',
    'teacher.status_changed': 'Staff status changed',
    'teacher.assignment_added': 'Class assignment added',
    'teacher.assignment_removed': 'Class assignment removed',
    'attendance.marked': 'Attendance marked',
    'grades.updated': 'Marks updated',
    'feedback.created': 'Feedback published',
    'announcement.created': 'Announcement created',
    'announcement.updated': 'Announcement updated',
    'announcement.deleted': 'Announcement deleted',
    'profile.updated': 'Profile updated',
    'profile.password_changed': 'Password changed',
    'assignment.created': 'Assignment created',
    'assignment.updated': 'Assignment updated',
    'assignment.submitted': 'Assignment submitted',
    'assignment.evaluated': 'Submission evaluated',
    'material.uploaded': 'Study material uploaded',
    'material.updated': 'Study material updated',
    'material.deleted': 'Study material removed',
    'quiz.generated': 'Quiz generated by Maya',
    'quiz.approved': 'Quiz approved',
    'quiz.published': 'Quiz published',
    'quiz.attempted': 'Quiz attempted',
    'ai.message': 'AI assistant question',
    'database.seeded': 'Demo data created',
  };

  SH.actionLabel = function actionLabel(action) {
    if (!action) return 'Activity';
    if (ACTION_LABELS[action]) return ACTION_LABELS[action];
    return String(action)
      .replace(/[._]/g, ' ')
      .replace(/^./, (c) => c.toUpperCase());
  };

  SH.attendanceChip = function attendanceChip(percent) {
    const tone = percent >= 85 ? 'success' : percent >= 75 ? 'info' : 'urgent';
    return `<span class="sh-chip sh-chip--${tone}">${percent}%</span>`;
  };

  SH.priorityChip = function priorityChip(priority) {
    const label = priority === 'urgent' ? 'Urgent' : priority === 'important' ? 'Important' : 'Normal';
    return `<span class="sh-chip sh-chip--${priority}">${label}</span>`;
  };

  const SUBMISSION_STATUS = {
    submitted: ['Submitted', 'info'],
    late: ['Late submission', 'important'],
    under_evaluation: ['Under evaluation', 'important'],
    evaluated: ['Evaluated', 'success'],
    resubmission_requested: ['Resubmission requested', 'urgent'],
  };

  SH.submissionChip = function submissionChip(status) {
    const [label, tone] = SUBMISSION_STATUS[status] || ['Not submitted', 'muted'];
    return `<span class="sh-chip sh-chip--${tone}">${label}</span>`;
  };

  SH.assignmentChip = function assignmentChip(bucket) {
    const map = {
      upcoming: ['Upcoming', 'muted'],
      pending: ['Due soon', 'important'],
      submitted: ['Submitted', 'info'],
      overdue: ['Overdue', 'urgent'],
      evaluated: ['Evaluated', 'success'],
    };
    const [label, tone] = map[bucket] || ['Assignment', 'muted'];
    return `<span class="sh-chip sh-chip--${tone}">${label}</span>`;
  };

  SH.bytes = function bytes(value) {
    const size = Number(value) || 0;
    if (size < 1024) return `${size} B`;
    if (size < 1024 * 1024) return `${Math.round(size / 102.4) / 10} KB`;
    return `${Math.round(size / (1024 * 1024) * 10) / 10} MB`;
  };

  SH.fileIcon = function fileIcon(mime) {
    return String(mime || '').includes('pdf') ? 'picture_as_pdf' : 'image';
  };

  SH.timeLeft = function timeLeft(dueAt) {
    const diff = new Date(dueAt).getTime() - Date.now();
    if (!Number.isFinite(diff)) return '—';
    if (diff < 0) return 'Deadline passed';
    const days = Math.floor(diff / 86400000);
    if (days >= 1) return `${days} day${days === 1 ? '' : 's'} left`;
    const hours = Math.max(1, Math.floor(diff / 3600000));
    return `${hours} hour${hours === 1 ? '' : 's'} left`;
  };
})();
