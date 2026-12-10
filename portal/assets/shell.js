/* Shree Sharada — persistent application shell.
   Desktop: fixed left sidebar with brand, grouped navigation and account card.
   Mobile: sticky top bar + hamburger drawer + bottom dock for quick access.
   Every page renders only its own content inside #sh-main. */
(function () {
  'use strict';

  const SH = window.SH;

  const ROLE_LABEL = {
    student: 'Student',
    teacher: 'Faculty',
    admin: 'Administrator',
  };

  const ROLE_TONE = {
    student: 'text-tertiary',
    teacher: 'text-primary',
    admin: 'text-secondary',
  };

  /* ------------------------------------------------------------ navigation */

  const NAV = {
    student: [
      { key: 'dashboard', label: 'Dashboard', icon: 'dashboard', href: '/portal/student/dashboard.html' },
      { key: 'ai', label: 'Maya', icon: 'auto_awesome', href: '/portal/student/ai.html' },
      { key: 'assignments', label: 'Assignments', icon: 'assignment', href: '/portal/student/assignments.html' },
      { key: 'materials', label: 'Study Materials', icon: 'menu_book', href: '/portal/student/materials.html' },
      { key: 'chapters', label: 'Chapter Materials', icon: 'auto_stories', href: '/portal/student/chapters.html' },
      { key: 'quizzes', label: 'Quizzes', icon: 'quiz', href: '/portal/student/quizzes.html' },
      { key: 'performance', label: 'Academic Performance', icon: 'analytics', href: '/portal/student/performance.html' },
      { key: 'ranking', label: 'My Ranking', icon: 'workspace_premium', href: '/portal/student/ranking.html' },
      { key: 'teachers', label: 'My Teachers', icon: 'co_present', href: '/portal/student/teachers.html' },
      { key: 'attendance', label: 'Attendance', icon: 'donut_large', href: '/portal/student/attendance.html' },
      { key: 'timetable', label: 'Timetable', icon: 'calendar_month', href: '/portal/student/timetable.html' },
      { key: 'messages', label: 'Messages', icon: 'chat', href: '/portal/student/messages.html' },
      { key: 'leave', label: 'Leave Application', icon: 'event_busy', href: '/portal/student/leave.html' },
      { key: 'announcements', label: 'Announcements', icon: 'campaign', href: '/portal/announcements.html' },
      { key: 'profile', label: 'My Profile', icon: 'account_circle', href: '/portal/profile.html' },
    ],
    teacher: [
      { key: 'dashboard', label: 'Dashboard', icon: 'dashboard', href: '/portal/teacher/dashboard.html' },
      { key: 'classes', label: 'My Classes', icon: 'class', href: '/portal/teacher/classes.html' },
      { key: 'students', label: 'Students', icon: 'groups', href: '/portal/teacher/students.html' },
      { key: 'assignments', label: 'Assignments', icon: 'assignment', href: '/portal/teacher/assignments.html' },
      { key: 'create-assignment', label: 'Create Assignment', icon: 'note_add', href: '/portal/teacher/create-assignment.html' },
      { key: 'materials', label: 'Study Materials', icon: 'menu_book', href: '/portal/teacher/materials.html' },
      { key: 'upload-material', label: 'Upload Material', icon: 'upload_file', href: '/portal/teacher/upload-material.html' },
      { key: 'quizzes', label: 'Quizzes', icon: 'quiz', href: '/portal/teacher/quizzes.html' },
      { key: 'attendance', label: 'Attendance', icon: 'fact_check', href: '/portal/teacher/attendance.html' },
      { key: 'marks', label: 'Marks', icon: 'grade', href: '/portal/teacher/marks.html' },
      { key: 'timetable', label: 'Timetable', icon: 'calendar_month', href: '/portal/teacher/timetable.html' },
      { key: 'student-messages', label: 'Student Messages', icon: 'chat', href: '/portal/teacher/student-messages.html' },
      { key: 'leave-applications', label: 'Leave Applications', icon: 'event_busy', href: '/portal/teacher/leave-applications.html' },
      { key: 'announcements', label: 'Announcements', icon: 'campaign', href: '/portal/announcements.html' },
      { key: 'profile', label: 'My Profile', icon: 'account_circle', href: '/portal/profile.html' },
    ],
    admin: [
      { key: 'dashboard', label: 'Dashboard', icon: 'dashboard', href: '/portal/admin/dashboard.html' },
      { key: 'students', label: 'Students', icon: 'groups', href: '/portal/admin/students.html' },
      { key: 'teachers', label: 'Teachers', icon: 'co_present', href: '/portal/admin/teachers.html' },
      { key: 'approvals', label: 'Approvals', icon: 'pending_actions', href: '/portal/admin/approvals.html' },
      { key: 'classes', label: 'Classes', icon: 'class', href: '/portal/admin/classes.html' },
      { key: 'subjects', label: 'Subjects', icon: 'school', href: '/portal/admin/subjects.html' },
      { key: 'assignments', label: 'Assignments', icon: 'assignment', href: '/portal/admin/assignments.html' },
      { key: 'materials', label: 'Study Materials', icon: 'menu_book', href: '/portal/admin/materials.html' },
      { key: 'quizzes', label: 'Quizzes', icon: 'quiz', href: '/portal/admin/quizzes.html' },
      { key: 'attendance', label: 'Attendance', icon: 'donut_large', href: '/portal/admin/attendance.html' },
      { key: 'announcements', label: 'Announcements', icon: 'campaign', href: '/portal/admin/announcements.html' },
      { key: 'reports', label: 'Reports', icon: 'insights', href: '/portal/admin/reports.html' },
      { key: 'audit', label: 'Audit & Sessions', icon: 'shield', href: '/portal/admin/audit.html' },
      { key: 'settings', label: 'Settings', icon: 'settings', href: '/portal/admin/settings.html' },
      { key: 'profile', label: 'My Profile', icon: 'account_circle', href: '/portal/profile.html' },
    ],
  };

  SH.NAV = NAV;

  const ACTIVE_ALIASES = {
    home: 'dashboard',
    work: 'assignments',
    assign: 'assignments',
    study: 'materials',
    roster: 'students',
    schedule: 'timetable',
    teacher: 'teachers',
    news: 'announcements',
  };

  function resolveActive(active, pathname) {
    if (active && ACTIVE_ALIASES[active]) active = ACTIVE_ALIASES[active];
    if (active) return active;
    const file = pathname.split('/').pop().replace('.html', '');
    if (pathname.includes('/portal/profile')) return 'profile';
    if (pathname.includes('/portal/announcements')) return 'announcements';
    return ACTIVE_ALIASES[file] || file;
  }

  function navItem(item, active, mobile) {
    const isActive = item.key === active;
    return `<a href="${item.href}" class="${mobile ? 'sh-drawer-link' : 'sh-side-link'}" ${isActive ? 'aria-current="page"' : ''} data-nav-key="${item.key}">
      <span class="material-symbols-outlined" ${isActive ? 'style="font-variation-settings:\'FILL\' 1"' : ''} aria-hidden="true">${item.icon}</span>
      <span>${SH.esc(item.label)}</span>
    </a>`;
  }

  function sidebarHTML(session, nav, active) {
    const profile = session.profile;
    const name = profile.name || ROLE_LABEL[session.role];
    return `
      <aside class="sh-sidebar" aria-label="Main navigation">
        <a href="${nav[0].href}" class="sh-brand">
          <span class="sh-brand__mark"><span class="material-symbols-outlined" aria-hidden="true">school</span></span>
          <span class="min-w-0">
            <span class="sh-brand__name">Shree Sharada</span>
            <span class="sh-brand__sub">${ROLE_LABEL[session.role]} workspace</span>
          </span>
        </a>
        <nav class="sh-side-nav">
          ${nav.map((item) => navItem(item, active, false)).join('')}
        </nav>
        <div class="sh-side-account">
          <a href="/portal/profile.html" class="flex items-center gap-3 min-w-0">
            ${profilePhotoHTML(session, 38)}
            <span class="min-w-0">
              <span class="block font-title text-[14px] text-on-surface truncate">${SH.esc(name)}</span>
              <span class="block font-label text-[11px] text-outline truncate">${SH.esc(profile.registration_no || profile.teacher_id || profile.admin_id || ROLE_LABEL[session.role])}</span>
            </span>
          </a>
          <button type="button" id="sh-logout" class="sh-side-logout" aria-label="Sign out">
            <span class="material-symbols-outlined" aria-hidden="true">logout</span>
            <span>Sign out</span>
          </button>
        </div>
      </aside>`;
  }

  function drawerHTML(session, nav, active) {
    return `
      <div class="sh-nav-drawer" id="sh-nav-drawer" data-open="false" aria-hidden="true">
        <div class="sh-nav-drawer__scrim" data-nav-close></div>
        <aside class="sh-nav-drawer__panel" role="dialog" aria-modal="true" aria-label="Navigation menu">
          <div class="flex items-center justify-between px-4 py-4 border-b border-glass-white/10">
            <div class="flex items-center gap-2">
              <span class="sh-brand__mark" style="width:34px;height:34px"><span class="material-symbols-outlined" style="font-size:18px" aria-hidden="true">school</span></span>
              <span class="font-title text-[15px] text-on-surface">Shree Sharada</span>
            </div>
            <button type="button" class="sh-btn sh-btn--icon sh-btn--ghost" data-nav-close aria-label="Close menu">
              <span class="material-symbols-outlined" aria-hidden="true">close</span>
            </button>
          </div>
          <div class="px-4 py-4 border-b border-glass-white/10 flex items-center gap-3">
            ${profilePhotoHTML(session, 42)}
            <div class="min-w-0">
              <p class="font-title text-[14px] text-on-surface truncate">${SH.esc(session.profile.name || ROLE_LABEL[session.role])}</p>
              <p class="font-label text-[11px] text-outline">${ROLE_LABEL[session.role]}</p>
            </div>
          </div>
          <nav class="sh-nav-drawer__links">
            ${nav.map((item) => navItem(item, active, true)).join('')}
          </nav>
          <div class="p-4 border-t border-glass-white/10">
            <button type="button" id="sh-drawer-logout" class="sh-btn sh-btn--danger sh-btn--block">
              <span class="material-symbols-outlined" aria-hidden="true">logout</span> Sign out
            </button>
          </div>
        </aside>
      </div>`;
  }

  function dockHTML(nav, active) {
    const keys = nav[0].key === 'dashboard'
      ? ['dashboard', 'assignments', 'materials', 'ai', 'profile']
      : nav.slice(0, 4).map((n) => n.key).concat('profile');
    const items = keys
      .map((key) => nav.find((n) => n.key === key))
      .filter(Boolean);
    return `
      <nav aria-label="Quick navigation" class="sh-bottom-dock" style="grid-template-columns:repeat(${items.length},minmax(0,1fr))">
        ${items.map((item) => {
          const isActive = item.key === active;
          return `<a href="${item.href}" class="sh-dock-item" ${isActive ? 'aria-current="page"' : ''}>
            <span class="material-symbols-outlined" ${isActive ? 'style="font-variation-settings:\'FILL\' 1"' : ''} aria-hidden="true">${item.icon}</span>
            <span>${SH.esc(item.label.split(' ')[0])}</span>
          </a>`;
        }).join('')}
      </nav>`;
  }


  function profilePhotoHTML(session, size) {
    const profile = session.profile || {};
    const name = profile.name || ROLE_LABEL[session.role];
    if (profile.has_photo || profile.profile_photo_name) {
      const kind = session.role === 'teacher' ? 'teachers' : 'students';
      return '<img src="/api/photos/' + kind + '/' + profile.id + '" alt="' + SH.esc(name) + '" class="sh-avatar-img" style="width:' + size + 'px;height:' + size + 'px" loading="lazy">';
    }
    return SH.avatar(name, size);
  }

  SH.mountShell = function mountShell({ container, session, active, greet, sub, title, quickAction, subtitle, headerProfile }) {
    const nav = NAV[session.role] || [];
    const resolved = resolveActive(active, window.location.pathname);
    const heading = title || greet || (nav.find((n) => n.key === resolved) || {}).label || ROLE_LABEL[session.role];
    const detail = subtitle || sub || `${ROLE_LABEL[session.role]}${session.profile.class ? ` · ${session.profile.class} ${session.profile.section}` : ''}`;

    container.innerHTML = `
      <div class="sh-shell">
        ${sidebarHTML(session, nav, resolved)}
        <div class="sh-shell__body">
          <header class="sh-mobilebar">
            <button type="button" id="sh-nav-open" class="sh-mobilebar__icon" aria-label="Open navigation menu">
              <span class="material-symbols-outlined" aria-hidden="true">menu</span>
            </button>
            <a href="/portal/profile.html" class="dash-profile min-w-0 flex-1" aria-label="Open profile">
                ${profilePhotoHTML(session, 36)}
                <span class="min-w-0"><span class="font-title text-[15px] text-on-surface truncate block">${SH.esc(session.profile.name || heading)}</span><span class="font-label text-[10px] text-outline truncate block">${SH.esc(detail)}</span></span>
              </a>
            <div class="flex items-center gap-1 shrink-0">
              <span class="hidden" aria-hidden="true">${quickAction || ''}</span>
              <a href="/portal/announcements.html" class="sh-mobilebar__icon relative" aria-label="Announcements">
                <span class="material-symbols-outlined" aria-hidden="true">notifications</span>
                <span id="sh-bell-dot" class="hidden absolute top-2 right-2.5 w-2 h-2 rounded-full bg-tertiary"></span>
              </a>
            </div>
          </header>

          <header class="sh-pagebar">
            <a href="/portal/profile.html" class="dash-profile" aria-label="Open profile">
                ${profilePhotoHTML(session, 44)}
                <span class="min-w-0"><span class="font-title text-title-md text-on-surface truncate block">${SH.esc(session.profile.name || heading)}</span><span class="font-label text-label-sm text-outline truncate block">${SH.esc(detail)}</span></span>
              </a>
            <div class="flex items-center gap-2 shrink-0">
              <a href="/portal/announcements.html" class="sh-mobilebar__icon relative" aria-label="Announcements">
                <span class="material-symbols-outlined" aria-hidden="true">notifications</span>
                <span id="sh-bell-dot-desktop" class="hidden absolute top-2 right-2.5 w-2 h-2 rounded-full bg-tertiary"></span>
              </a>
            </div>
          </header>

          <main id="sh-main" class="sh-content"></main>
          ${dockHTML(nav, resolved)}
        </div>
        ${drawerHTML(session, nav, resolved)}
      </div>`;

    const drawer = document.getElementById('sh-nav-drawer');
    const openDrawer = (open) => {
      drawer.dataset.open = open ? 'true' : 'false';
      drawer.setAttribute('aria-hidden', String(!open));
      document.body.style.overflow = open ? 'hidden' : '';
    };
    document.getElementById('sh-nav-open').addEventListener('click', () => openDrawer(true));
    drawer.addEventListener('click', (event) => {
      if (event.target.closest('[data-nav-close]')) openDrawer(false);
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') openDrawer(false);
    });

    const signOut = async () => {
      if (await SH.confirm({ title: 'Sign out?', message: 'Your session will be invalidated on the server.', confirmLabel: 'Sign out', danger: true })) {
        SH.logout();
      }
    };
    document.getElementById('sh-logout').addEventListener('click', signOut);
    document.getElementById('sh-drawer-logout').addEventListener('click', signOut);

    SH.get('/api/notifications')
      .then((result) => {
        if (result.unread > 0) {
          ['sh-bell-dot', 'sh-bell-dot-desktop'].forEach((id) => {
            const dot = document.getElementById(id);
            if (dot) dot.classList.remove('hidden');
          });
        }
      })
      .catch(() => {});

    return document.getElementById('sh-main');
  };

  SH.mountAuthPage = function mountAuthPage() {
    const container = document.getElementById('app');
    return SH.requireRole().then((session) => {
      if (session) container.dataset.ready = 'true';
      return session;
    });
  };

  /* Small shared building blocks */
  SH.statCard = function statCard({ label, value, hint, icon, tone = 'text-primary', href }) {
    const tag = href ? 'a' : 'div';
    return `<${tag} ${href ? `href="${href}"` : ''} class="sh-card sh-card--tight ${href ? 'sh-card--interactive' : ''} p-gutter-lg flex flex-col gap-2">
      <div class="flex items-center justify-between">
        <span class="font-label text-label-md text-on-surface-variant">${SH.esc(label)}</span>
        <span class="material-symbols-outlined ${tone} text-title-md" aria-hidden="true">${icon}</span>
      </div>
      <span class="font-headline text-headline-lg-mobile text-on-surface tabular-nums">${value}</span>
      ${hint ? `<span class="font-label text-label-sm text-on-surface-variant">${hint}</span>` : ''}
    </${tag}>`;
  };

  SH.sectionTitle = function sectionTitle(title, action) {
    return `<div class="flex items-center justify-between mt-gutter-sm gap-2">
      <h2 class="font-title text-title-md text-on-surface">${SH.esc(title)}</h2>
      ${action || ''}
    </div>`;
  };

  SH.announcementCard = function announcementCard(item, { onRead } = {}) {
    const audience = item.audience === 'class' ? `Class · ${item.target_class}` : item.audience;
    return `<article class="sh-card sh-card--tight ${item.read ? '' : 'ring-1 ring-primary/30'} p-gutter-lg flex flex-col gap-2" data-announcement="${item.id}">
      <div class="flex items-start justify-between gap-2">
        <div class="flex items-center gap-2 flex-wrap">
          ${SH.priorityChip(item.priority)}
          <span class="font-label text-label-sm text-on-surface-variant capitalize">${SH.esc(audience)}</span>
        </div>
        <span class="font-label text-label-sm text-outline whitespace-nowrap">${SH.fmtDate(item.published_at || item.created_at, false)}</span>
      </div>
      <h3 class="font-title text-title-md text-on-surface">${SH.esc(item.title)}</h3>
      <p class="font-body text-body-md text-on-surface-variant leading-5">${SH.esc(item.body)}</p>
      <div class="flex items-center justify-between pt-1">
        <span class="font-label text-label-sm ${item.read ? 'text-outline' : 'text-primary'}">${item.read ? 'Read' : 'New'}</span>
        ${!item.read && onRead ? `<button type="button" class="sh-btn sh-btn--sm sh-btn--ghost" data-mark-read="${item.id}">Mark as read</button>` : ''}
      </div>
    </article>`;
  };
})();
