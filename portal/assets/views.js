/* Shree Sharada — feature page renderers.
   Each navigation item has its own URL; portal/section.html renders exactly one
   of these views at a time so no page stacks unrelated sections. */
(function () {
  'use strict';

  const SH = window.SH;
  const esc = SH.esc;

  SH.SECTION_META = {
    student: {
      assignment: { title: 'Assignment Details' },
      submit: { title: 'Submit Assignment' },
      chapters: { title: 'Chapter-wise Materials' },
      quizzes: { title: 'Quizzes' },
      'quiz-info': { title: 'Quiz Instructions' },
      results: { title: 'Quiz Results' },
      reader: { title: 'PDF Reader' },
      performance: { title: 'Academic Performance' },
      ranking: { title: 'My Ranking' },
      teachers: { title: 'My Teachers' },
      teacher: { title: 'Teacher Details' },
      messages: { title: 'Messages' },
      leave: { title: 'Leave Application' },
      attendance: { title: 'Attendance' },
      timetable: { title: 'Timetable' },
    },
    teacher: {
      classes: { title: 'My Classes' },
      class: { title: 'Class Details' },
      students: { title: 'Students' },
      student: { title: 'Student Details' },
      'create-assignment': { title: 'Create Assignment' },
      assignment: { title: 'Assignment Details' },
      'upload-material': { title: 'Upload Study Material' },
      quizzes: { title: 'Quiz Management' },
      'review-quiz': { title: 'Review & Publish Quiz' },
      attendance: { title: 'Attendance Management' },
      marks: { title: 'Marks Management' },
      timetable: { title: 'Timetable' },
      'student-messages': { title: 'Student Messages' },
      'leave-applications': { title: 'Leave Applications' },
    },
    admin: {
      students: { title: 'Student Management' },
      student: { title: 'Student Details' },
      'add-student': { title: 'Add Student' },
      'edit-student': { title: 'Edit Student' },
      teachers: { title: 'Teacher Management' },
      teacher: { title: 'Teacher Details' },
      'add-teacher': { title: 'Add Teacher/Staff' },
      'edit-teacher': { title: 'Edit Teacher/Staff' },
      approvals: { title: 'Teacher Approval Requests' },
      classes: { title: 'Classes Management' },
      subjects: { title: 'Subjects Management' },
      assignments: { title: 'Assignment Management' },
      materials: { title: 'Study Materials Management' },
      quizzes: { title: 'Quiz Management' },
      attendance: { title: 'Attendance Management' },
      announcements: { title: 'Announcements Management' },
      reports: { title: 'Reports & Analytics' },
      audit: { title: 'Audit Logs & Sessions' },
      settings: { title: 'System Settings' },
    },
  };

  const views = { student: {}, teacher: {}, admin: {} };
  let teacherLeaveView = null;
  SH.sectionViews = views;

  /* ---------------------------------------------------------------- bits */

  function table(headers, rows) {
    return `<div class="sh-table-wrap"><table class="sh-table sh-table--compact">
      <thead><tr>${headers.map((h) => `<th>${h}</th>`).join('')}</tr></thead>
      <tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody>
    </table></div>`;
  }

  function back(href, label) {
    return `<a href="${href}" class="inline-flex items-center gap-1 font-label text-label-md text-primary hover:underline w-fit">
      <span class="material-symbols-outlined text-base" aria-hidden="true">arrow_back</span> ${esc(label)}
    </a>`;
  }

  function statusChip(status) {
    const map = {
      active: 'success', inactive: 'muted', disabled: 'urgent',
      suspended: 'urgent', graduated: 'info', transferred: 'muted',
      on_leave: 'important', resigned: 'muted',
      approved: 'success', pending: 'important', declined: 'urgent',
      published: 'success', draft: 'muted', closed: 'urgent',
      present: 'success', absent: 'urgent', late: 'important', excused: 'info',
    };
    return `<span class="sh-chip sh-chip--${map[status] || 'normal'}">${esc(status)}</span>`;
  }

  function materialReadLink(id) {
    return `./reader.html?id=${id}`;
  }

  /* -------------------------------------------------------------- student */

  const student = views.student;

  student.attendance = async (main) => {
    const { attendance: a } = await SH.get('/api/student/overview');
    main.innerHTML = `
      <section class="grid grid-cols-2 md:grid-cols-4 gap-gutter-sm">
        ${SH.statCard({ label: 'Present', value: a.present, hint: 'classes attended', icon: 'check_circle', tone: 'text-success' })}
        ${SH.statCard({ label: 'Absent', value: a.absent, hint: 'classes missed', icon: 'cancel', tone: 'text-error' })}
        ${SH.statCard({ label: 'Late', value: a.late, hint: 'arrivals', icon: 'schedule', tone: 'text-warning' })}
        ${SH.statCard({ label: 'Excused', value: a.excused, hint: 'approved', icon: 'verified', tone: 'text-primary' })}
      </section>
      <section class="sh-card p-gutter-lg flex flex-col gap-gutter-md">
        ${SH.sectionTitle('Attendance record')}
        <div class="flex items-end justify-between">
          <span class="font-headline text-headline-lg text-on-surface tabular-nums">${a.percent}%</span>
          <span class="sh-chip ${a.warning ? 'sh-chip--urgent' : 'sh-chip--success'}">${a.warning ? 'below 75%' : 'on track'}</span>
        </div>
        <div class="sh-progress ${a.warning ? 'sh-progress--warn' : ''}"><span style="width:${Math.min(100, a.percent)}%"></span></div>
        <p class="font-label text-label-sm text-outline">${a.attended} of ${a.total} sessions attended.</p>
        ${a.warning ? '<p class="font-body text-body-md text-error">Attendance is below the 75% requirement. Please speak with your class teacher.</p>' : ''}
        <div class="sh-divider"></div>
        <p class="font-label text-label-sm text-outline">Recent absences</p>
        <div class="flex flex-wrap gap-2">
          ${a.recentAbsences.length ? a.recentAbsences.map((x) => `<span class="sh-chip sh-chip--urgent">${SH.fmtDate(x.date, false)} · ${esc(x.status)}</span>`).join('') : '<span class="font-body text-body-md text-on-surface-variant">No recent absences — nice work.</span>'}
        </div>
      </section>`;
  };

  student.performance = async (main) => {
    const { grades, feedback, student: profile } = await SH.get('/api/student/overview');
    main.innerHTML = `
      <section class="grid grid-cols-2 gap-gutter-md">
        ${SH.statCard({ label: 'Overall grade', value: grades.overallGrade, hint: `${grades.overallPercent}% average`, icon: 'workspace_premium', tone: 'text-warning' })}
        ${SH.statCard({ label: 'Subjects tracked', value: grades.subjects.length, hint: `${profile.class} ${profile.section}`, icon: 'school', tone: 'text-primary' })}
      </section>
      <section class="sh-card p-gutter-lg flex flex-col gap-gutter-md">
        ${SH.sectionTitle('Subject performance')}
        ${grades.subjects.length ? grades.subjects.map((s) => `
          <div class="flex flex-col gap-2">
            <div class="flex items-center justify-between">
              <span class="font-body text-body-md text-on-surface">${esc(s.subject)}</span>
              <span class="flex items-center gap-2"><span class="font-mono text-mono-md text-on-surface-variant">${s.percent}%</span><span class="sh-chip ${s.percent >= 80 ? 'sh-chip--success' : s.percent >= 60 ? 'sh-chip--info' : 'sh-chip--urgent'}">${s.grade}</span></span>
            </div>
            <div class="sh-progress"><span style="width:${Math.min(100, s.percent)}%"></span></div>
            <p class="font-label text-label-sm text-outline">${s.exams.map((e) => `${esc(e.exam_name)} ${e.marks}/${e.max_marks}`).join(' • ')}</p>
          </div>`).join('<div class="sh-divider"></div>') : SH.empty('school', 'No grades published yet.')}
      </section>
      <section class="sh-card p-gutter-lg flex flex-col gap-gutter-md">
        ${SH.sectionTitle('Teacher feedback')}
        ${feedback.length ? feedback.slice(0, 6).map((f) => `
          <div class="flex gap-gutter-md">
            <span class="material-symbols-outlined text-primary mt-0.5" aria-hidden="true">rate_review</span>
            <div><p class="font-body text-body-md text-on-surface-variant leading-5">${esc(f.message)}</p>
            <p class="font-label text-label-sm text-outline mt-1">${esc(f.teacher_name || 'Faculty')} · ${SH.fmtDate(f.created_at)}</p></div>
          </div>`).join('<div class="sh-divider"></div>') : SH.empty('rate_review', 'No feedback yet.')}
      </section>`;
  };

  async function timetableView(main) {
    const { slots } = await SH.get('/api/timetable');
    main.innerHTML = `<section class="sh-card p-gutter-lg flex flex-col gap-gutter-md">
      ${SH.sectionTitle('Weekly timetable')}
      ${timetableGridHTML(slots)}
      <p class="font-label text-label-sm text-outline">Monday to Saturday · time slots across the top · scroll sideways on small screens.</p>
    </section>`;
  }
  student.timetable = timetableView;

  student.chapters = async (main) => {
    const { materials, quizzes } = await SH.get('/api/materials');
    const quizByMaterial = new Map(quizzes.filter((q) => q.material_id).map((q) => [q.material_id, q]));
    const groups = {};
    materials.forEach((m) => {
      groups[m.subject] = groups[m.subject] || {};
      const unit = m.unit_no ? `Unit ${m.unit_no}` : 'General';
      groups[m.subject][unit] = groups[m.subject][unit] || [];
      groups[m.subject][unit].push(m);
    });
    main.innerHTML = Object.keys(groups).length ? Object.keys(groups).map((subject) => `
      <section class="sh-card p-gutter-lg flex flex-col gap-gutter-md">
        ${SH.sectionTitle(subject, `<span class="sh-chip sh-chip--muted">${Object.values(groups[subject]).flat().length} chapters</span>`)}
        ${Object.keys(groups[subject]).map((unit) => `
          <div class="flex flex-col gap-2">
            <p class="font-label text-label-sm text-tertiary">${esc(unit)}</p>
            ${groups[subject][unit].map((m) => `
              <div class="flex items-center justify-between gap-2 py-1 border-b border-glass-white/10 last:border-0">
                <div class="min-w-0">
                  <p class="font-body text-body-md text-on-surface truncate">${m.chapter_name ? `Ch ${m.chapter_no || ''} · ${esc(m.chapter_name)}` : esc(m.title)}</p>
                  <p class="font-label text-label-sm text-outline">${esc(m.title)} · ${SH.bytes(m.size)}</p>
                </div>
                <div class="flex gap-1 shrink-0">
                  <a class="sh-btn sh-btn--sm sh-btn--primary" href="${materialReadLink(m.id)}">Read</a>
                  ${quizByMaterial.has(m.id) ? `<a class="sh-btn sh-btn--sm sh-btn--success" href="./quiz-info.html?id=${quizByMaterial.get(m.id).id}">Quiz</a>` : ''}
                  ${quizByMaterial.has(m.id) ? '' : ''}<a class="sh-btn sh-btn--sm sh-btn--ghost" href="/api/materials/${m.id}/download" download aria-label="Download PDF"><span class="material-symbols-outlined" aria-hidden="true">download</span></a>
                </div>
              </div>`).join('')}
          </div>`).join('<div class="sh-divider"></div>')}
      </section>`).join('') : `<div class="sh-card p-gutter-lg">${SH.empty('auto_stories', 'No chapter materials published for your class yet.')}</div>`;
  };

  student.quizzes = async (main) => {
    const { quizzes } = await SH.get('/api/quizzes');
    main.innerHTML = `
      <section class="sh-card p-gutter-lg flex flex-col gap-gutter-md">
        ${SH.sectionTitle('Available quizzes', `<span class="sh-chip sh-chip--info">${quizzes.length} published</span>`)}
        ${quizzes.length ? quizzes.map((q) => `
          <a href="${q.attempted ? `./results.html?id=${q.id}` : `./quiz-info.html?id=${q.id}`}" class="flex items-center gap-3 py-2 border-b border-glass-white/10 last:border-0">
            <span class="w-10 h-10 rounded-xl bg-success/15 border border-success/30 flex items-center justify-center text-success shrink-0"><span class="material-symbols-outlined" aria-hidden="true">quiz</span></span>
            <span class="flex-1 min-w-0">
              <span class="block font-title text-title-md text-on-surface truncate">${esc(q.title)}</span>
              <span class="block font-label text-label-sm text-outline">${esc(q.subject)}${q.chapter_name ? ` · ${esc(q.chapter_name)}` : ''} · ${q.total_questions} questions</span>
            </span>
            ${q.attempted ? `<span class="sh-chip sh-chip--success">${q.attempt_score}/${q.total_questions} · ${q.attempt_percentage}%</span>` : '<span class="sh-chip sh-chip--info">Start</span>'}
          </a>`).join('') : SH.empty('quiz', 'No quizzes are available yet.')}
      </section>`;
  };

  student['quiz-info'] = async (main, session, params) => {
    const id = Number(params.get('id'));
    if (!id) { main.innerHTML = `<div class="sh-card p-gutter-lg">${SH.empty('error', 'No quiz selected.')}</div>`; return; }
    const data = await SH.get(`/api/quizzes/${id}`);
    const q = data.quiz;
    if (data.attempt) {
      main.innerHTML = `<section class="sh-card p-gutter-lg flex flex-col gap-3">
        <p class="font-title text-title-lg text-on-surface">You have already attempted this quiz.</p>
        <p class="font-label text-label-md text-on-surface-variant">Score: ${data.attempt.score}/${q.total_questions} · ${data.attempt.percentage}%</p>
        <a class="sh-btn sh-btn--primary w-fit" href="./results.html?id=${q.id}">View results</a>
      </section>`;
      return;
    }
    main.innerHTML = `
      ${back('./quizzes.html', 'All quizzes')}
      <section class="sh-card p-gutter-lg flex flex-col gap-3">
        <span class="sh-chip sh-chip--muted w-fit">${esc(q.subject)}${q.chapter_name ? ` · ${esc(q.chapter_name)}` : ''}</span>
        <h2 class="font-title text-title-lg text-on-surface">${esc(q.title)}</h2>
        <p class="font-label text-label-md text-on-surface-variant">${esc(q.teacher_name || 'Faculty')} · ${q.total_questions} questions · ${q.max_score} marks</p>
        <div class="sh-divider"></div>
        <ul class="font-body text-body-md text-on-surface-variant leading-6 list-disc pl-5">
          <li>You have one attempt. The quiz cannot be retaken.</li>
          <li>Each correct answer scores one mark; unanswered questions score zero.</li>
          <li>You can move between questions before submitting.</li>
          <li>Correct answers and explanations are shown after you submit.</li>
        </ul>
        <a class="sh-btn sh-btn--primary w-fit mt-2" href="./quiz.html?id=${q.id}">
          <span class="material-symbols-outlined" aria-hidden="true">play_arrow</span> Start quiz
        </a>
      </section>`;
  };

  student.results = async (main, session, params) => {
    const id = Number(params.get('id'));
    if (!id) { main.innerHTML = `<div class="sh-card p-gutter-lg">${SH.empty('error', 'No quiz selected.')}</div>`; return; }
    const data = await SH.get(`/api/quizzes/${id}/results`);
    const a = data.attempt;
    main.innerHTML = `
      ${back('./quizzes.html', 'All quizzes')}
      <section class="sh-card p-gutter-lg flex flex-col items-center gap-2">
        <span class="font-label text-label-md text-outline">${esc(data.quiz.title)}</span>
        <span class="font-headline text-headline-lg text-on-surface tabular-nums">${a.score}/${data.review.length}</span>
        <span class="sh-chip ${a.percentage >= 80 ? 'sh-chip--success' : a.percentage >= 50 ? 'sh-chip--important' : 'sh-chip--urgent'}">${a.percentage}%</span>
        <div class="grid grid-cols-3 gap-2 w-full mt-3 text-center">
          <div><p class="font-headline text-title-lg text-success tabular-nums">${a.correct_count}</p><p class="font-label text-label-sm text-outline">Correct</p></div>
          <div><p class="font-headline text-title-lg text-error tabular-nums">${a.incorrect_count}</p><p class="font-label text-label-sm text-outline">Incorrect</p></div>
          <div><p class="font-headline text-title-lg text-warning tabular-nums">${a.unanswered_count}</p><p class="font-label text-label-sm text-outline">Skipped</p></div>
        </div>
      </section>
      <section class="sh-card p-gutter-lg flex flex-col gap-3">
        ${SH.sectionTitle('Answer review')}
        ${data.review.map((q) => `<div class="flex flex-col gap-2 pb-3 border-b border-glass-white/10 last:border-0">
          <p class="font-body text-body-md text-on-surface">${q.position}. ${esc(q.question)}</p>
          <div class="flex flex-col gap-1">
            ${q.options.map((o) => {
              const cls = o.key === q.correct ? 'sh-option sh-option--correct' : o.key === q.selected ? 'sh-option sh-option--wrong' : 'sh-option';
              return `<div class="${cls}"><span class="sh-option__key">${o.key}</span><span>${esc(o.text)}</span></div>`;
            }).join('')}
          </div>
          ${q.explanation ? `<p class="font-label text-label-md text-on-surface-variant">${esc(q.explanation)}</p>` : ''}
        </div>`).join('')}
      </section>`;
  };

  student.reader = async (main, session, params) => {
    const id = Number(params.get('id'));
    if (!id) { main.innerHTML = `<div class="sh-card p-gutter-lg">${SH.empty('error', 'No material selected.')}</div>`; return; }
    const { materials } = await SH.get('/api/materials');
    const m = materials.find((x) => x.id === id);
    if (!m) { main.innerHTML = `<div class="sh-card p-gutter-lg">${SH.empty('error', 'This material is not available for your class.')}</div>`; return; }
    main.innerHTML = `
      ${back('./materials.html', 'Study materials')}
      <section class="sh-card sh-card--tight p-gutter-md flex items-center justify-between gap-2">
        <div class="min-w-0">
          <p class="font-title text-title-md text-on-surface truncate">${esc(m.title)}</p>
          <p class="font-label text-label-sm text-outline truncate">${esc(m.subject)}${m.chapter_name ? ` · ${esc(m.chapter_name)}` : ''} · ${SH.bytes(m.size)}</p>
        </div>
        <div class="flex gap-1 shrink-0">
          <a class="sh-btn sh-btn--icon sh-btn--ghost" href="/api/materials/${m.id}/download" aria-label="Download PDF"><span class="material-symbols-outlined" aria-hidden="true">download</span></a>
          <a class="sh-btn sh-btn--icon sh-btn--ghost" href="/api/materials/${m.id}/download?inline=1" target="_blank" rel="noopener" aria-label="Open in new tab"><span class="material-symbols-outlined" aria-hidden="true">open_in_new</span></a>
        </div>
      </section>
      <section class="sh-card overflow-hidden" style="height:calc(100vh - 250px);min-height:420px">
        <iframe title="PDF reader" style="width:100%;height:100%;border:none;background:#525861" src="/api/materials/${m.id}/download?inline=1#view=FitH"></iframe>
      </section>`;
  };

  student.assignment = async (main, session, params) => {
    const id = Number(params.get('id'));
    if (!id) { main.innerHTML = `<div class="sh-card p-gutter-lg">${SH.empty('error', 'No assignment selected.')}</div>`; return; }
    const { assignment: a } = await SH.get(`/api/assignments/${id}`);
    const s = a.submission;
    const canSubmit = a.status === 'published' && (!s || a.allow_resubmit);
    main.innerHTML = `
      ${back('./assignments.html', 'All assignments')}
      <section class="sh-card p-gutter-lg flex flex-col gap-2">
        <div class="flex items-center gap-2 flex-wrap">
          ${s ? SH.submissionChip(s.status) : SH.assignmentChip(a.bucket)}
          <span class="sh-chip sh-chip--muted">${esc(a.subject)}</span>
          <span class="sh-chip sh-chip--muted">${esc(a.class)} ${esc(a.section)}</span>
        </div>
        <h2 class="font-title text-title-lg text-on-surface">${esc(a.title)}</h2>
        <p class="font-label text-label-md text-on-surface-variant">${esc(a.teacher_name || 'Faculty')} · Due ${SH.fmtDateTime(a.due_at)} · ${a.max_marks} marks</p>
        ${a.chapter ? `<p class="font-label text-label-sm text-outline">${esc(a.semester)}${a.unit_no ? ` · Unit ${a.unit_no}` : ''} · ${esc(a.chapter)}</p>` : ''}
        ${a.description ? `<p class="font-body text-body-md text-on-surface-variant leading-6 mt-2">${esc(a.description)}</p>` : ''}
        ${a.instructions ? `<div class="sh-card sh-card--soft p-3 mt-2"><p class="font-label text-label-sm text-outline mb-1">Instructions</p><p class="font-body text-body-md text-on-surface leading-6 whitespace-pre-line">${esc(a.instructions)}</p></div>` : ''}
        <div class="flex flex-wrap gap-2 mt-3">
          ${canSubmit ? `<a class="sh-btn sh-btn--primary" href="./submit.html?id=${a.id}"><span class="material-symbols-outlined" aria-hidden="true">upload_file</span> ${s ? 'Submit revised work' : 'Submit assignment'}</a>` : ''}
          ${a.files.map((f) => `<a class="sh-btn sh-btn--ghost" href="/api/assignment-files/${f.id}" download><span class="material-symbols-outlined" aria-hidden="true">${SH.fileIcon(f.mime)}</span> ${esc(f.original_name)}</a>`).join('')}
        </div>
      </section>
      ${s ? `<section class="sh-card p-gutter-lg flex flex-col gap-2">
        <p class="font-label text-label-sm text-outline">Your submission · ${SH.fmtDateTime(s.submitted_at)}</p>
        ${s.description ? `<p class="font-body text-body-md text-on-surface-variant">${esc(s.description)}</p>` : ''}
        <div class="flex flex-col gap-2">${s.files.map((f) => `<a class="sh-file" href="/api/submission-files/${f.id}" download>
          <span class="material-symbols-outlined ${String(f.mime).includes('pdf') ? 'text-error' : 'text-primary'}" aria-hidden="true">${SH.fileIcon(f.mime)}</span>
          <span class="min-w-0 flex-1"><span class="sh-file__name block">${esc(f.original_name)}</span><span class="font-label text-label-sm text-outline">${SH.bytes(f.size)}</span></span>
          <span class="material-symbols-outlined text-outline" aria-hidden="true">download</span>
        </a>`).join('')}</div>
        ${s.status === 'evaluated' ? `<div class="flex items-center justify-between mt-2 pt-2 border-t border-glass-white/10"><span class="font-label text-label-sm text-outline">Marks</span><span class="font-headline text-title-lg text-success tabular-nums">${s.marks}/${a.max_marks}</span></div>` : ''}
        ${s.feedback ? `<p class="font-body text-body-md text-on-surface-variant leading-5">${esc(s.feedback)}</p>` : ''}
      </section>` : ''}`;
  };

  student.submit = async (main, session, params) => {
    const id = Number(params.get('id'));
    if (!id) { main.innerHTML = `<div class="sh-card p-gutter-lg">${SH.empty('error', 'No assignment selected.')}</div>`; return; }
    const { assignment: a } = await SH.get(`/api/assignments/${id}`);
    const s = a.submission;
    if (a.status !== 'published' || (s && !a.allow_resubmit)) {
      main.innerHTML = `<div class="sh-card p-gutter-lg">${SH.empty('lock', 'This assignment is not accepting submissions.')}</div>`;
      return;
    }
    main.innerHTML = `
      ${back(`./assignment.html?id=${a.id}`, 'Assignment details')}
      <section class="sh-card p-gutter-lg flex flex-col gap-3">
        <h2 class="font-title text-title-lg text-on-surface">${esc(a.title)}</h2>
        <p class="font-label text-label-md text-on-surface-variant">Upload ${a.allowed_types.split(',').map((t) => t.toUpperCase()).join(', ')} · up to ${a.max_files} files · ${a.max_marks} marks</p>
        <form id="submit-form" class="flex flex-col gap-3">
          <label class="sh-drop" id="drop" tabindex="0">
            <span class="material-symbols-outlined text-primary text-title-lg" aria-hidden="true">upload_file</span>
            <span class="font-body text-body-md text-on-surface">Tap to choose files, or drag them here</span>
            <span class="font-label text-label-sm text-outline">PDF or photos of handwritten work</span>
            <input type="file" id="files" class="sr-only" multiple accept=".pdf,.jpg,.jpeg,.png">
          </label>
          <div id="picked" class="flex flex-col gap-2"></div>
          <label><span class="sh-label">Note for your teacher (optional)</span>
            <textarea class="sh-textarea" id="description" maxlength="2000" placeholder="Anything your teacher should know…"></textarea>
          </label>
          <button type="submit" class="sh-btn sh-btn--primary w-fit" id="submit-btn">
            <span class="material-symbols-outlined" aria-hidden="true">send</span> ${s ? 'Submit revised work' : 'Submit assignment'}
          </button>
        </form>
      </section>`;

    const selected = [];
    const input = main.querySelector('#files');
    const picked = main.querySelector('#picked');
    const drop = main.querySelector('#drop');
    const allowed = a.allowed_types.split(',').map((t) => t.trim());

    const renderPicked = () => {
      picked.innerHTML = selected.map((file, i) => `<div class="sh-file">
        <span class="material-symbols-outlined ${/\.pdf$/i.test(file.name) ? 'text-error' : 'text-primary'}" aria-hidden="true">${/\.pdf$/i.test(file.name) ? 'picture_as_pdf' : 'image'}</span>
        <span class="min-w-0 flex-1"><span class="sh-file__name block">${esc(file.name)}</span><span class="font-label text-label-sm text-outline">${SH.bytes(file.size)}</span></span>
        <button type="button" class="sh-btn sh-btn--icon sh-btn--ghost" data-remove="${i}" aria-label="Remove"><span class="material-symbols-outlined" aria-hidden="true">close</span></button>
      </div>`).join('');
      picked.querySelectorAll('[data-remove]').forEach((b) => b.addEventListener('click', () => {
        selected.splice(Number(b.dataset.remove), 1);
        renderPicked();
      }));
    };

    const add = (files) => {
      Array.from(files).forEach((file) => {
        const ext = (file.name.split('.').pop() || '').toLowerCase();
        if (!allowed.includes(ext) || !['pdf', 'jpg', 'jpeg', 'png'].includes(ext)) { SH.toast(`${file.name}: unsupported file type.`, 'error'); return; }
        if (file.size > 12 * 1024 * 1024) { SH.toast(`${file.name} is larger than 12 MB.`, 'error'); return; }
        if (selected.length >= a.max_files) { SH.toast(`Up to ${a.max_files} files.`, 'error'); return; }
        selected.push(file);
      });
      renderPicked();
    };
    input.addEventListener('change', () => add(input.files));
    ['dragenter', 'dragover'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.dataset.over = 'true'; }));
    ['dragleave', 'drop'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.dataset.over = 'false'; }));
    drop.addEventListener('drop', (e) => add(e.dataTransfer.files));

    main.querySelector('#submit-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!selected.length) { SH.toast('Attach at least one file.', 'error'); return; }
      const btn = main.querySelector('#submit-btn');
      btn.disabled = true;
      btn.innerHTML = '<span class="sh-typing"><span></span><span></span><span></span></span> Uploading…';
      const form = new FormData();
      selected.forEach((file) => form.append('files', file));
      form.append('description', main.querySelector('#description').value);
      try {
        await SH.upload(`/api/assignments/${a.id}/submit`, form);
        SH.toast('Assignment submitted.', 'success');
        window.location.href = `./assignment.html?id=${a.id}`;
      } catch (error) {
        SH.toast(error.message, 'error');
        btn.disabled = false;
        btn.innerHTML = '<span class="material-symbols-outlined" aria-hidden="true">send</span> Submit assignment';
      }
    });
  };

  /* ------------------------------------------------- ranking / teachers / chat */

  const SUBJECT_PALETTE = [
    ['#0ea5e9', 'rgba(14,165,233,.16)'], ['#f59e0b', 'rgba(245,158,11,.16)'],
    ['#10b981', 'rgba(16,185,129,.16)'], ['#8b5cf6', 'rgba(139,92,246,.16)'],
    ['#ef4444', 'rgba(239,68,68,.16)'], ['#ec4899', 'rgba(236,72,153,.16)'],
    ['#06b6d4', 'rgba(6,182,212,.16)'], ['#84cc16', 'rgba(132,204,22,.16)'],
  ];

  function subjectColor(subject) {
    let h = 0;
    String(subject || '').split('').forEach((c) => { h = (h * 31 + c.charCodeAt(0)) >>> 0; });
    return SUBJECT_PALETTE[h % SUBJECT_PALETTE.length];
  }

  function timetableGridHTML(slots, opts) {
    const teacherView = opts && opts.teacherView;
    if (!slots || !slots.length) return SH.empty('calendar_month', 'No timetable published yet.');
    const DAY_NAMES = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const DAY_SHORT = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const cols = [];
    const seen = new Set();
    slots.forEach((sl) => {
      const k = sl.start_time + '|' + sl.end_time;
      if (!seen.has(k)) { seen.add(k); cols.push({ start: sl.start_time, end: sl.end_time }); }
    });
    cols.sort((a, b) => String(a.start).localeCompare(String(b.start)));
    const byCell = new Map();
    slots.forEach((sl) => byCell.set(sl.day_of_week + '|' + sl.start_time, sl));
    const now = new Date();
    const todayDow = now.getDay();
    const nowMins = now.getHours() * 60 + now.getMinutes();
    const toMins = (x) => { const q = String(x || '').split(':').map(Number); return (q[0] || 0) * 60 + (q[1] || 0); };
    const hasBreak = cols.length > 2;
    const breakAfter = Math.floor(cols.length / 2) - 1;
    const totalCols = cols.length + (hasBreak ? 1 : 0);
    let html = '<div class="tt-scroll tt-scroll--wide"><div class="tt-grid tt-grid--days" role="table" aria-label="Weekly timetable grid" style="--tt-cols:' + totalCols + '">';
    html += '<div class="tt-head tt-corner">Day</div>';
    cols.forEach((col, ci) => {
      const isNowCol = nowMins >= toMins(col.start) && nowMins < toMins(col.end);
      html += '<div class="tt-head tt-head--time' + (isNowCol ? ' tt-head--now-slot' : '') + '"><span>' + SH.fmtTime(col.start) + ' \u2013 ' + SH.fmtTime(col.end) + '</span>' + (isNowCol ? '<span class="tt-today-tag">Now</span>' : '') + '</div>';
      if (hasBreak && ci === breakAfter) {
        html += '<div class="tt-head tt-head--break"><span class="material-symbols-outlined" aria-hidden="true">free_breakfast</span><span>Break</span></div>';
      }
    });
    for (let d = 1; d <= 6; d += 1) {
      const isToday = d === todayDow;
      html += '<div class="tt-day' + (isToday ? ' tt-day--today' : '') + '"><span class="tt-day__full">' + DAY_NAMES[d] + '</span><span class="tt-day__short">' + DAY_SHORT[d] + '</span>' + (isToday ? ' <span class="tt-today-tag">Today</span>' : '') + '</div>';
      cols.forEach((col, ci) => {
        if (hasBreak && ci === breakAfter + 1) {
          html += '<div class="tt-break-cell"><span class="material-symbols-outlined" aria-hidden="true">free_breakfast</span><span>Break</span></div>';
        }
        const sl = byCell.get(d + '|' + col.start);
        const isNowCol = nowMins >= toMins(col.start) && nowMins < toMins(col.end);
        if (!sl) {
          html += '<div class="tt-cell tt-cell--empty' + (isToday ? ' tt-cell--today' : '') + '">\u2014</div>';
        } else {
          const cc = subjectColor(sl.subject);
          const meta = teacherView
            ? esc(sl.class || '') + ' ' + esc(sl.section || '') + (sl.room ? ' \u00b7 ' + esc(sl.room) : '')
            : esc(sl.teacher_name || '') + (sl.room ? ' \u00b7 ' + esc(sl.room) : '');
          html += '<div class="tt-cell' + (isToday ? ' tt-cell--today' : '') + (isNowCol && isToday ? ' tt-cell--now' : '') + '" style="--tt-fg:' + cc[0] + ';--tt-bg:' + cc[1] + '">'
            + '<span class="tt-subject">' + esc(sl.subject) + '</span>'
            + (meta ? '<span class="tt-meta">' + meta + '</span>' : '')
            + (isNowCol && isToday ? '<span class="tt-now-tag">Now</span>' : '')
            + '</div>';
        }
      });
    }
    html += '</div></div>';
    return html;
  }

  function rankBadgeHTML(r) {
    return '<span class="rank-badge" style="--rank-color:' + esc(r.color || '#D9A92E') + '">'
      + '<span class="material-symbols-outlined" aria-hidden="true">' + esc(r.icon || 'military_tech') + '</span>'
      + '<span>' + esc(r.rank) + '</span></span>';
  }

  function teacherPhotoHTML(t, size) {
    if (t && t.has_photo) {
      return '<img src="/api/photos/teachers/' + t.id + '" alt="' + esc(t.name || 'Teacher') + '" class="sh-avatar-img" style="width:' + size + 'px;height:' + size + 'px" loading="lazy">';
    }
    return SH.avatar(t && t.name ? t.name : 'Teacher', size);
  }

  const RANK_THEMES = {
    Bronze: '#EBD7BC', Silver: '#E9EDF2', Gold: '#F1DFA3', Platinum: '#EDDFF8', Diamond: '#DDF2FA',
  };

  student.ranking = async (main) => {
    const data = await SH.get('/api/student/ranking');
    const r = data.ranking;
    const cats = (data.categories || []).map((b) => ({ ...b, bg: b.bg || RANK_THEMES[b.rank] || '#F1F3F6' }));
    main.innerHTML = `
      <section class="sh-card p-gutter-lg flex flex-col gap-gutter-md rank-hero" style="--rank-bg:${esc(r.bg || RANK_THEMES[r.rank] || '#F1F3F6')}">
        <div class="flex items-center gap-gutter-md flex-wrap">
          ${rankBadgeHTML(r)}
          <div class="min-w-0">
            <p class="font-headline text-headline-lg text-on-surface">Your ranking category</p>
            <p class="font-label text-label-md text-on-surface-variant">Your current ranking category is <strong>${esc(r.rank)}</strong>.</p>
          </div>
        </div>
      </section>

      <section class="flex flex-col gap-gutter-sm">
        ${SH.sectionTitle('Students by ranking')}
        <p class="font-label text-label-sm text-outline">How many active students currently belong to each rank category \u2014 counted live from academic records. Your category is highlighted.</p>
        <div class="rank-count-grid">
          ${cats.map((b) => `
          <div class="rank-count-card${b.rank === r.rank ? ' rank-count-card--current' : ''}" style="--rank-bg:${esc(b.bg)};--rank-color:${esc(b.color)}">
            ${b.rank === r.rank ? '<span class="rank-count-card__you">Your category</span>' : ''}
            <span class="material-symbols-outlined rank-count-card__icon" aria-hidden="true">${esc(b.icon)}</span>
            <p class="font-title text-title-md text-on-surface">${esc(b.rank)}</p>
            <p class="rank-count-card__num">${b.count == null ? '\u2014' : b.count}</p>
            <p class="font-label text-label-sm text-on-surface-variant">${b.count === 1 ? 'student' : 'students'}</p>
          </div>`).join('')}
        </div>
      </section>`;
  };

  student.teachers = async (main) => {
    const data = await SH.get('/api/student/teachers');
    const teachers = data.teachers || [];
    main.innerHTML = teachers.length ? `
      <section class="flex flex-col gap-gutter-sm">
        ${SH.sectionTitle('Your subject teachers', '<span class="sh-chip sh-chip--info">' + esc(data.class || '') + ' ' + esc(data.section || '') + '</span>')}
        <p class="font-label text-label-sm text-outline">Tap a teacher card to see their full details, or use Chat to message that teacher directly.</p>
        <div class="teacher-card-grid">
          ${teachers.map((t) => {
            const first = esc(String(t.name || '').split(' ')[0]);
            const subjects = (t.subjects || []).map((x) => x.subject).filter(Boolean);
            const subjectText = subjects.length ? subjects.join(' \u00b7 ') : '\u2014';
            return `<article class="teacher-card">
              <a href="./teacher.html?id=${t.id}" class="teacher-card__main" aria-label="View ${esc(t.name)} details">
                ${teacherPhotoHTML(t, 72)}
                <h3 class="font-title text-title-md text-on-surface teacher-card__name">${esc(t.name)}</h3>
                <p class="teacher-card__line"><span class="material-symbols-outlined" aria-hidden="true">badge</span> ${esc(t.teacher_id || '\u2014')}</p>
                <p class="teacher-card__line teacher-card__subject"><span class="material-symbols-outlined" aria-hidden="true">menu_book</span> ${esc(subjectText)}</p>
                <p class="teacher-card__line"><span class="material-symbols-outlined" aria-hidden="true">account_balance</span> ${esc(t.department || '\u2014')}</p>
                <span class="teacher-card__view">View details <span class="material-symbols-outlined" aria-hidden="true">chevron_right</span></span>
              </a>
              <a class="sh-btn sh-btn--primary teacher-card__chat" href="./messages.html?peer=${t.id}" aria-label="Chat with ${esc(t.name)}"><span class="material-symbols-outlined" aria-hidden="true">chat</span> Chat with ${first}</a>
            </article>`;
          }).join('')}
        </div>
      </section>` : '<div class="sh-card p-gutter-lg">' + SH.empty('co_present', 'No teachers are assigned to your class yet.') + '</div>';
  };

  student.teacher = async (main, session, params) => {
    const id = Number(params.get('id'));
    if (!id) { main.innerHTML = '<div class="sh-card p-gutter-lg">' + SH.empty('error', 'No teacher selected.') + '</div>'; return; }
    const data = await SH.get('/api/student/teachers/' + id);
    const t = data.teacher;
    const fields = [
      ['Teacher ID', t.teacher_id], ['Department', t.department], ['Designation', t.designation],
      ['Qualification', t.qualification], ['Experience', t.experience], ['Official email', t.email],
    ].filter((pair) => pair[1]);
    main.innerHTML = `
      ${back('./teachers.html', 'My Teachers')}
      <section class="sh-card p-gutter-lg flex flex-col gap-gutter-sm">
        <div class="flex items-center gap-gutter-md">
          ${teacherPhotoHTML(t, 64)}
          <div class="min-w-0">
            <h2 class="font-title text-title-lg text-on-surface break-words">${esc(t.name)}</h2>
            <p class="font-label text-label-md text-on-surface-variant">${esc(t.department || '')}${t.designation ? ' \u00b7 ' + esc(t.designation) : ''}</p>
          </div>
        </div>
        <div class="sh-divider"></div>
        ${fields.map((pair) => '<div class="flex items-start justify-between gap-3 py-1"><span class="font-label text-label-sm text-outline">' + esc(pair[0]) + '</span><span class="font-body text-body-md text-on-surface text-right break-words">' + esc(pair[1]) + '</span></div>').join('')}
      </section>
      <section class="sh-card p-gutter-lg flex flex-col gap-gutter-md">
        ${SH.sectionTitle('Subjects handled')}
        ${(t.subjects || []).map((x) => '<div class="flex items-center justify-between gap-2 py-1 border-b border-glass-white/10 last:border-0"><span class="font-body text-body-md text-on-surface">' + esc(x.subject) + '</span><span class="font-label text-label-sm text-outline">' + esc(x.class) + ' ' + esc(x.section) + '</span></div>').join('') || SH.empty('school', 'No subjects listed.')}
      </section>
      <div class="flex flex-wrap gap-2">
        <a class="sh-btn sh-btn--primary" href="./messages.html?peer=${t.id}"><span class="material-symbols-outlined" aria-hidden="true">chat</span> Message ${esc(String(t.name).split(' ')[0])}</a>
        ${t.email ? '<a class="sh-btn sh-btn--ghost" href="mailto:' + esc(t.email) + '"><span class="material-symbols-outlined" aria-hidden="true">mail</span> Official email</a>' : ''}
      </div>`;
  };

  /* ------------------------------------------------- leave applications (students) */

  student.leave = async (main, session) => {
    const data = await SH.get('/api/student/leave');
    const s = data.student || (session && session.profile) || {};
    const apps = data.applications || [];
    const types = data.types && data.types.length ? data.types : ['Sick Leave', 'Casual Leave', 'Personal Leave', 'Family Function', 'Other'];
    const today = new Date().toISOString().slice(0, 10);
    const infoRow = (label, value) => '<div><p class="font-label text-label-sm text-outline">' + esc(label) + '</p><p class="font-body text-body-md text-on-surface">' + esc(value || '\u2014') + '</p></div>';
    main.innerHTML = `
      <section class="sh-card p-gutter-lg flex flex-col gap-gutter-md">
        ${SH.sectionTitle('Apply for leave')}
        <p class="font-label text-label-sm text-outline">Your application is sent only to your class teacher, who can view it. Please add a clear reason.</p>
        <form id="leave-form" class="flex flex-col gap-gutter-md" novalidate>
          <div class="grid grid-cols-1 md:grid-cols-3 gap-gutter-md">
            ${infoRow('Student name', s.name)}
            ${infoRow('Registration number', s.registration_no)}
            ${infoRow('Department & section', (s.department || '') + ((s.class || s.section) ? ' \u00b7 ' + (s.class || '') + ' ' + (s.section || '') : ''))}
          </div>
          <div class="grid grid-cols-1 md:grid-cols-2 gap-gutter-md">
            <div><label class="sh-label" for="leave-start">Leave start date</label><input class="sh-input" type="date" id="leave-start" name="start_date" value="${today}" required></div>
            <div><label class="sh-label" for="leave-end">Leave end date</label><input class="sh-input" type="date" id="leave-end" name="end_date" value="${today}" required></div>
          </div>
          <div>
            <label class="sh-label" for="leave-type">Leave type</label>
            <select class="sh-select" id="leave-type" name="leave_type">${types.map((x) => '<option' + (x === 'Sick Leave' ? ' selected' : '') + '>' + esc(x) + '</option>').join('')}</select>
          </div>
          <div>
            <label class="sh-label" for="leave-reason">Reason for leave *</label>
            <textarea class="sh-input" id="leave-reason" name="reason" rows="4" maxlength="1000" placeholder="Please describe why you need leave\u2026" required></textarea>
            <p class="font-label text-label-sm text-outline mt-1">A reason is required before you can submit.</p>
          </div>
          <div>
            <label class="sh-label" for="leave-file">Supporting document (optional)</label>
            <input class="sh-input" type="file" id="leave-file" name="file" accept=".pdf,.jpg,.jpeg,.png">
            <p class="font-label text-label-sm text-outline mt-1">PDF, JPG or PNG \u2014 for example a medical certificate.</p>
          </div>
          <p id="leave-error" class="font-label text-label-md text-error hidden" role="alert"></p>
          <div class="flex flex-wrap gap-2">
            <button type="submit" class="sh-btn sh-btn--primary" id="leave-submit"><span class="material-symbols-outlined" aria-hidden="true">send</span> Submit Application</button>
            <a href="./dashboard.html" class="sh-btn sh-btn--ghost">Cancel</a>
          </div>
        </form>
      </section>
      <section class="sh-card p-gutter-lg flex flex-col gap-gutter-md">
        ${SH.sectionTitle('My leave history')}
        ${apps.length ? apps.map((a) => `
          <article class="leave-item">
            <div class="flex items-start justify-between gap-2 flex-wrap">
              <div class="min-w-0">
                <p class="font-title text-title-md text-on-surface">${esc(a.leave_type)}</p>
                <p class="font-label text-label-sm text-outline">${SH.fmtDate(a.start_date)} \u2013 ${SH.fmtDate(a.end_date)} \u00b7 submitted ${SH.fmtDateTime(a.created_at)}</p>
              </div>
              ${a.has_attachment ? '<a class="sh-btn sh-btn--ghost" href="/api/student/leave/' + a.id + '/attachment" target="_blank" rel="noopener"><span class="material-symbols-outlined" aria-hidden="true">attach_file</span> ' + esc(a.attachment_name || 'Attachment') + '</a>' : ''}
            </div>
            <p class="font-body text-body-md text-on-surface-variant mt-2">${esc(a.reason)}</p>
          </article>`).join('<div class="sh-divider"></div>') : SH.empty('event_busy', 'You have not submitted any leave applications yet.')}
      </section>`;
    const form = main.querySelector('#leave-form');
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const errEl = main.querySelector('#leave-error');
      const reason = main.querySelector('#leave-reason').value.trim();
      const start = main.querySelector('#leave-start').value;
      const end = main.querySelector('#leave-end').value;
      const fail = (msg) => { errEl.textContent = msg; errEl.classList.remove('hidden'); };
      if (!start || !end) return fail('Choose both a leave start date and an end date.');
      if (end < start) return fail('Leave end date must be on or after the start date.');
      if (!reason) return fail('Please give a reason for your leave \u2014 it is required.');
      errEl.classList.add('hidden');
      const btn = main.querySelector('#leave-submit');
      btn.disabled = true;
      try {
        const fd = new FormData(form);
        await SH.upload('/api/student/leave', fd);
        SH.toast('Leave application submitted. Your class teacher has been notified.', 'success');
        await student.leave(main, session);
      } catch (error) {
        btn.disabled = false;
        fail(error.message || 'Could not submit your application. Please try again.');
      }
    });
  };

  /* ------------------------------------------- leave information (teachers, read-only) */

  teacherLeaveView = async (main) => {
    const data = await SH.get('/api/teacher/leave');
    const apps = data.applications || [];
    main.innerHTML = `
      <section class="sh-card p-gutter-lg flex flex-col gap-gutter-md">
        ${SH.sectionTitle('Student leave applications')}
        <p class="font-label text-label-sm text-outline">Leave applications sent to you as class teacher. Tap an application to read the full reason. This is information only.</p>
        ${apps.length ? `<div class="flex flex-col gap-gutter-sm">${apps.map((a) => `
          <article class="leave-item leave-item--button" data-leave-id="${a.id}" tabindex="0" role="button" aria-label="Read leave application from ${esc(a.student_name || 'student')}">
            <div class="flex items-center gap-gutter-md min-w-0">
              ${SH.avatar(a.student_name || 'Student', 44)}
              <div class="min-w-0 flex-1">
                <p class="font-title text-title-md text-on-surface truncate">${esc(a.student_name || 'Student')} <span class="font-label text-label-sm text-outline">\u00b7 ${esc(a.registration_no || '')}</span></p>
                <p class="font-label text-label-sm text-outline truncate">${esc(a.class || '')} ${esc(a.section || '')} \u00b7 ${esc(a.leave_type)} \u00b7 ${SH.fmtDate(a.start_date)} \u2013 ${SH.fmtDate(a.end_date)}</p>
                <p class="font-label text-label-sm text-on-surface-variant truncate">${esc(a.reason)}</p>
              </div>
              <span class="material-symbols-outlined text-outline shrink-0" aria-hidden="true">chevron_right</span>
            </div>
          </article>`).join('')}</div>` : SH.empty('event_busy', 'No leave applications from your students yet.')}
      </section>`;
    main.querySelectorAll('[data-leave-id]').forEach((el) => {
      const open = async () => {
        try {
          const detail = await SH.get('/api/teacher/leave/' + el.dataset.leaveId);
          const a = detail.application;
          const modal = SH.buildModal({
            title: 'Leave application \u2014 ' + (a.student_name || ''),
            body: `<div class="flex flex-col gap-3">
              <div class="grid grid-cols-2 gap-3">
                <div><p class="font-label text-label-sm text-outline">Registration number</p><p class="font-body text-body-md text-on-surface">${esc(a.registration_no || '\u2014')}</p></div>
                <div><p class="font-label text-label-sm text-outline">Class & section</p><p class="font-body text-body-md text-on-surface">${esc((a.class || '') + ' ' + (a.section || '') || '\u2014')}</p></div>
                <div><p class="font-label text-label-sm text-outline">Department</p><p class="font-body text-body-md text-on-surface">${esc(a.department || '\u2014')}</p></div>
                <div><p class="font-label text-label-sm text-outline">Leave type</p><p class="font-body text-body-md text-on-surface">${esc(a.leave_type)}</p></div>
                <div><p class="font-label text-label-sm text-outline">Leave dates</p><p class="font-body text-body-md text-on-surface">${SH.fmtDate(a.start_date)} \u2013 ${SH.fmtDate(a.end_date)}</p></div>
                <div><p class="font-label text-label-sm text-outline">Submitted</p><p class="font-body text-body-md text-on-surface">${SH.fmtDateTime(a.created_at)}</p></div>
              </div>
              <div><p class="font-label text-label-sm text-outline">Reason for leave</p><p class="font-body text-body-md text-on-surface-variant leading-6">${esc(a.reason)}</p></div>
              ${a.has_attachment ? '<a class="sh-btn sh-btn--ghost w-fit" href="/api/teacher/leave/' + a.id + '/attachment" target="_blank" rel="noopener"><span class="material-symbols-outlined" aria-hidden="true">attach_file</span> ' + esc(a.attachment_name || 'Supporting document') + '</a>' : ''}
              <p class="font-label text-label-sm text-outline">Information only \u2014 no approval or rejection action is taken here.</p>
            </div>`,
            actions: '<button type="button" class="sh-btn sh-btn--primary" data-close>Close</button>',
          });
          SH.modal(modal, true);
        } catch (error) {
          SH.toast(error.message, 'error');
        }
      };
      el.addEventListener('click', open);
      el.addEventListener('keydown', (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); open(); } });
    });
  };

  function renderChatHTML(main, opts) {
    const isTeacher = opts.isTeacher;
    main.innerHTML = `
      <section class="chat-shell" data-open="false">
        <div class="chat-list card-pad">
          <div class="flex items-center justify-between gap-2">
            <h2 class="font-title text-title-md text-on-surface">${isTeacher ? 'Your students' : 'Your teachers'}</h2>
            <span class="sh-chip sh-chip--info" id="chat-total-unread" hidden>0 new</span>
          </div>
          <input class="sh-input mt-2" id="chat-search" placeholder="${isTeacher ? 'Search students…' : 'Search teachers…'}" aria-label="Search conversations">
          <div id="chat-conversations" class="flex flex-col gap-2 mt-3">${SH.skeleton(4, 40)}</div>
        </div>
        <div class="chat-thread card-pad">
          <div id="chat-thread-empty" class="chat-thread-empty">
            <span class="material-symbols-outlined" aria-hidden="true">chat_bubble_outline</span>
            <p class="font-body text-body-md text-on-surface-variant">Select a conversation to start messaging.</p>
          </div>
          <div id="chat-thread-view" class="hidden flex-col h-full">
            <div class="chat-thread-head">
              <button type="button" class="sh-btn sh-btn--icon sh-btn--ghost" id="chat-back" aria-label="Back to conversations"><span class="material-symbols-outlined" aria-hidden="true">arrow_back</span></button>
              <div id="chat-peer-avatar"></div>
              <div class="min-w-0">
                <p class="font-title text-title-md text-on-surface truncate" id="chat-peer-name"></p>
                <p class="font-label text-label-sm text-outline truncate" id="chat-peer-sub"></p>
              </div>
            </div>
            <div id="chat-messages" class="chat-messages"></div>
            <form id="chat-form" class="chat-input-row">
              <input class="sh-input" id="chat-box" maxlength="2000" placeholder="Type a message…" autocomplete="off" aria-label="Message">
              <button type="submit" class="sh-btn sh-btn--primary" id="chat-send" aria-label="Send message"><span class="material-symbols-outlined" aria-hidden="true">send</span></button>
            </form>
          </div>
        </div>
      </section>`;
  }

  function wireChat(main, session, params) {
    const isTeacher = session.role === 'teacher';
    const listEl = main.querySelector('#chat-conversations');
    const searchEl = main.querySelector('#chat-search');
    const shell = main.querySelector('.chat-shell');
    const threadView = main.querySelector('#chat-thread-view');
    const threadEmpty = main.querySelector('#chat-thread-empty');
    const messagesEl = main.querySelector('#chat-messages');
    const formEl = main.querySelector('#chat-form');
    const boxEl = main.querySelector('#chat-box');
    const state = { peerId: null, conversations: [], busy: false };

    const peerLabel = (c) => isTeacher
      ? (esc(c.class || '') + ' ' + esc(c.section || '') + (c.registration_no ? ' · ' + esc(c.registration_no) : '')).trim()
      : (esc(c.department || '') + (c.teacher_id ? ' · ' + esc(c.teacher_id) : '')).trim();
    const peerSubjects = (c) => (c.subjects || []).map((x) => (typeof x === 'string' ? x : x.subject)).filter(Boolean);

    function avatarFor(c) {
      if (!c.has_photo) return SH.avatar(c.name, 44);
      const url = isTeacher ? '/api/photos/students/' + c.peer_id : '/api/photos/teachers/' + c.peer_id;
      return '<img src="' + url + '" alt="' + esc(c.name) + '" class="sh-avatar-img" style="width:44px;height:44px" loading="lazy">';
    }

    async function loadConversations() {
      const q = searchEl.value.trim();
      const data = await SH.get('/api/chat/conversations' + (q ? '?q=' + encodeURIComponent(q) : ''));
      state.conversations = data.conversations || [];
      const totalEl = main.querySelector('#chat-total-unread');
      if (totalEl) {
        totalEl.hidden = !data.unread;
        totalEl.textContent = data.unread + ' new';
      }
      listEl.innerHTML = state.conversations.length ? state.conversations.map((c) => `
        <button type="button" class="chat-conv-item${c.peer_id === state.peerId ? ' chat-conv-item--active' : ''}" data-peer="${c.peer_id}">
          ${avatarFor(c)}
          <span class="flex-1 min-w-0 text-left">
            <span class="flex items-center justify-between gap-2">
              <span class="font-title text-title-md text-on-surface truncate">${esc(c.name)}</span>
              ${c.unread ? '<span class="chat-unread-badge">' + c.unread + '</span>' : ''}
            </span>
            <span class="font-label text-label-sm text-outline block truncate">${peerLabel(c)}</span>
            <span class="font-label text-label-sm text-on-surface-variant block truncate">${c.last_message ? esc(c.last_message.body) : 'No messages yet'}</span>
          </span>
        </button>`).join('') : '<p class="font-body text-body-md text-on-surface-variant">' + (isTeacher ? 'No students assigned to you yet.' : 'No teachers assigned to your class yet.') + '</p>';
      listEl.querySelectorAll('[data-peer]').forEach((b) => b.addEventListener('click', () => openThread(Number(b.dataset.peer))));
    }

    function renderMessages(messages, peer) {
      const peerName = peer && peer.name ? peer.name : 'Them';
      messagesEl.innerHTML = messages.length ? messages.map((m) => `
        <div class="chat-msg${m.mine ? ' chat-msg--mine' : ''}">
          <div class="chat-bubble">
            <p class="chat-bubble__body">${esc(m.body)}</p>
            <p class="chat-bubble__meta">${m.mine ? 'You' : esc(peerName)} · ${SH.fmtDateTime(m.created_at)}</p>
          </div>
        </div>`).join('') : '<p class="font-body text-body-md text-on-surface-variant text-center py-6">No messages yet — say hello.</p>';
      messagesEl.scrollTop = messagesEl.scrollHeight;
    }

    async function openThread(peerId) {
      state.peerId = peerId;
      const conv = state.conversations.find((c) => c.peer_id === peerId);
      if (conv) {
        main.querySelector('#chat-peer-name').textContent = conv.name;
        const sub = peerSubjects(conv);
        main.querySelector('#chat-peer-sub').textContent = peerLabel(conv).replace(/<[^>]+>/g, '') + (sub.length ? ' · ' + sub.join(', ') : '');
        main.querySelector('#chat-peer-avatar').innerHTML = avatarFor(conv);
      }
      threadEmpty.classList.add('hidden');
      threadView.classList.remove('hidden');
      threadView.classList.add('flex');
      shell.dataset.open = 'true';
      await refreshThread(true);
      boxEl.focus();
    }

    async function refreshThread(scroll) {
      if (state.peerId == null || state.busy) return;
      state.busy = true;
      try {
        const data = await SH.get('/api/chat/thread/' + state.peerId);
        renderMessages(data.messages || [], data.peer || {});
        if (scroll) messagesEl.scrollTop = messagesEl.scrollHeight;
        loadConversations().catch(() => {});
      } catch (_) { /* keep polling quietly */ } finally { state.busy = false; }
    }

    formEl.addEventListener('submit', async (event) => {
      event.preventDefault();
      const body = boxEl.value.trim();
      if (!body || state.peerId == null) return;
      boxEl.value = '';
      try {
        await SH.post('/api/chat/thread/' + state.peerId, { body });
        await refreshThread(true);
      } catch (error) {
        SH.toast(error.message, 'error');
        boxEl.value = body;
      }
    });

    main.querySelector('#chat-back').addEventListener('click', () => {
      shell.dataset.open = 'false';
      threadView.classList.add('hidden');
      threadEmpty.classList.remove('hidden');
      state.peerId = null;
    });

    let searchTimer = null;
    searchEl.addEventListener('input', () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => loadConversations().catch(() => {}), 250);
    });

    loadConversations().catch((e) => { listEl.innerHTML = SH.empty('error', e.message); });
    const wanted = Number(params.get('peer'));
    if (Number.isInteger(wanted) && wanted > 0) {
      setTimeout(() => openThread(wanted).catch(() => {}), 300);
    }
    setInterval(() => {
      loadConversations().catch(() => {});
      if (state.peerId != null) refreshThread(false);
    }, 6000);
  }

  student.messages = async (main, session, params) => {
    renderChatHTML(main, { isTeacher: false });
    wireChat(main, session, params);
  };

  views.teacher['student-messages'] = async (main, session, params) => {
    renderChatHTML(main, { isTeacher: true });
    wireChat(main, session, params);
  };

  /* -------------------------------------------------------------- teacher */

  const teacher = views.teacher;

  teacher.classes = async (main) => {
    const data = await SH.get('/api/teacher/overview');
    main.innerHTML = `
      <section class="grid grid-cols-2 md:grid-cols-3 gap-gutter-md">
        ${SH.statCard({ label: 'Classes', value: data.classes.length, hint: 'assigned sections', icon: 'class', tone: 'text-primary' })}
        ${SH.statCard({ label: 'Students', value: data.studentCount, hint: 'across your classes', icon: 'groups', tone: 'text-tertiary' })}
        ${SH.statCard({ label: 'Assignments', value: data.assignments.length, hint: 'subjects assigned', icon: 'assignment', tone: 'text-success' })}
      </section>
      <section class="sh-card p-gutter-lg flex flex-col gap-gutter-md">
        ${SH.sectionTitle('My classes')}
        ${data.classAverages.length ? data.classAverages.map((c) => {
          const [cls, section] = c.label.split(' · ');
          const subjects = data.assignments.filter((a) => `${a.class} · ${a.section}` === c.label).map((a) => a.subject);
          return `<a href="./class.html?class=${encodeURIComponent(cls)}&section=${encodeURIComponent(section)}" class="sh-card sh-card--soft sh-card--interactive p-3 flex items-center justify-between gap-2">
            <div><p class="font-title text-title-md text-on-surface">${esc(cls)} ${esc(section)}</p>
            <p class="font-label text-label-sm text-outline">${subjects.map(esc).join(' · ')}</p></div>
          </a>`;
        }).join('') : SH.empty('class', 'No classes assigned yet.')}
      </section>`;
  };

  teacher.class = async (main, session, params) => {
    const cls = params.get('class');
    const section = params.get('section');
    const [roster, overview] = await Promise.all([
      SH.get(`/api/teacher/roster?class=${encodeURIComponent(cls)}&section=${encodeURIComponent(section)}`),
      SH.get('/api/teacher/overview'),
    ]);
    const subjects = overview.assignments.filter((a) => a.class === cls && a.section === section);
    main.innerHTML = `
      ${back('./classes.html', 'All classes')}
      <section class="sh-card p-gutter-lg flex flex-col gap-2">
        <h2 class="font-title text-title-lg text-on-surface">${esc(cls)} ${esc(section)}</h2>
        <p class="font-label text-label-md text-on-surface-variant">${subjects.map((s) => esc(s.subject)).join(' · ')}</p>
        <p class="font-label text-label-sm text-outline">${roster.students.length} students</p>
      </section>
      <section class="sh-card p-gutter-lg flex flex-col gap-gutter-md">
        ${SH.sectionTitle('Roster')}
        ${table(['Student', 'Average'], roster.students.map((s) => [
          `<a href="./student.html?id=${s.id}" class="block"><span class="font-body text-body-md text-on-surface">${esc(s.name)}</span><span class="block font-label text-label-sm text-outline">${esc(s.registration_no)}</span></a>`,
          `<span class="tabular-nums">${s.average}%</span>`,
        ]))}
      </section>`;
  };

  teacher.students = async (main) => {
    const { students } = await SH.get('/api/teacher/roster');
    main.innerHTML = `
      <section class="sh-card p-gutter-lg flex flex-col gap-gutter-md">
        ${SH.sectionTitle('My students', `<span class="sh-chip sh-chip--info">${students.length}</span>`)}
        <input class="sh-input" id="student-search" placeholder="Search by name or registration number" aria-label="Search students">
        <div id="student-table"></div>
      </section>`;
    const draw = (filter = '') => {
      const q = filter.toLowerCase();
      const rows = students.filter((s) => !q || s.name.toLowerCase().includes(q) || s.registration_no.toLowerCase().includes(q));
      main.querySelector('#student-table').innerHTML = table(['Student', 'Class', 'Average'], rows.map((s) => [
        `<a href="./student.html?id=${s.id}" class="block"><span class="font-body text-body-md text-on-surface">${esc(s.name)}</span><span class="block font-label text-label-sm text-outline">${esc(s.registration_no)}</span></a>`,
        `${esc(s.class)} ${esc(s.section)}`,
        `<span class="tabular-nums">${s.average}%</span>`,
      ]));
    };
    draw();
    main.querySelector('#student-search').addEventListener('input', (e) => draw(e.target.value));
  };

  teacher.student = async (main, session, params) => {
    const id = Number(params.get('id'));
    if (!id) { main.innerHTML = `<div class="sh-card p-gutter-lg">${SH.empty('error', 'No student selected.')}</div>`; return; }
    const data = await SH.get(`/api/teacher/students/${id}`);
    const { student: s, attendance, grades, feedback } = data;
    main.innerHTML = `
      ${back('./students.html', 'All students')}
      <section class="sh-card p-gutter-lg flex flex-col gap-2">
        <div class="flex items-center gap-3">${SH.avatar(s.name, 48)}
          <div><h2 class="font-title text-title-lg text-on-surface">${esc(s.name)}</h2>
          <p class="font-label text-label-sm text-outline">${esc(s.registration_no)} · ${esc(s.class)} ${esc(s.section)} · ${esc(s.department)}</p></div>
        </div>
        <div class="flex flex-wrap gap-2 mt-2"><span class="sh-chip sh-chip--success">${grades.overallPercent}% average</span><span class="sh-chip sh-chip--muted">${esc(s.mobile)}</span></div>
      </section>
      <section class="sh-card p-gutter-lg flex flex-col gap-gutter-md">
        ${SH.sectionTitle('Subject performance')}
        ${grades.subjects.map((x) => `<div class="flex flex-col gap-1"><div class="flex justify-between"><span class="font-body text-body-md text-on-surface">${esc(x.subject)}</span><span class="font-label text-label-sm text-on-surface-variant">${x.percent}% · ${x.grade}</span></div><div class="sh-progress"><span style="width:${Math.min(100, x.percent)}%"></span></div></div>`).join('')}
      </section>
      <section class="sh-card p-gutter-lg flex flex-col gap-2">
        ${SH.sectionTitle('Feedback history')}
        ${feedback.length ? feedback.map((f) => `<p class="font-body text-body-md text-on-surface-variant leading-5">${esc(f.message)} <span class="font-label text-label-sm text-outline">· ${SH.fmtDate(f.created_at)}</span></p>`).join('<div class="sh-divider"></div>') : SH.empty('rate_review', 'No feedback recorded.')}
      </section>`;
  };

  teacher['create-assignment'] = async (main) => {
    const meta = await SH.get('/api/academic/meta');
    const pairs = meta.assignments || [];
    if (!pairs.length) { main.innerHTML = `<div class="sh-card p-gutter-lg">${SH.empty('class', 'You have no assigned classes.')}</div>`; return; }
    const due = new Date(Date.now() + 7 * 86400000);
    const local = new Date(due.getTime() - due.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    main.innerHTML = `<section class="sh-card p-gutter-lg flex flex-col gap-3">
      ${SH.sectionTitle('Create a new assignment')}
      <form id="assignment-form" class="flex flex-col gap-3">
        <label><span class="sh-label">Title</span><input class="sh-input" name="title" maxlength="160" required placeholder="e.g. Quadratic equations — practice set"></label>
        <label><span class="sh-label">Class & subject</span><select class="sh-select" name="pair">${pairs.map((p, i) => `<option value="${i}">${esc(p.class)} ${esc(p.section)} · ${esc(p.subject)}</option>`).join('')}</select></label>
        <div class="grid grid-cols-2 gap-3">
          <label><span class="sh-label">Unit</span><input type="number" min="1" class="sh-input" name="unit_no" placeholder="Unit 3"></label>
          <label><span class="sh-label">Chapter</span><input class="sh-input" name="chapter" placeholder="Chapter 4"></label>
        </div>
        <label><span class="sh-label">Description</span><textarea class="sh-textarea" name="description"></textarea></label>
        <label><span class="sh-label">Instructions</span><textarea class="sh-textarea" name="instructions"></textarea></label>
        <div class="grid grid-cols-2 gap-3">
          <label><span class="sh-label">Maximum marks</span><input type="number" min="1" max="1000" class="sh-input" name="max_marks" value="10" required></label>
          <label><span class="sh-label">Deadline</span><input type="datetime-local" class="sh-input" name="due_at" value="${local}" required></label>
        </div>
        <div class="flex flex-wrap gap-4">
          <label class="flex items-center gap-2 font-body text-body-md text-on-surface"><input type="checkbox" class="w-4 h-4" name="allow_late"> Allow late submissions</label>
          <label class="flex items-center gap-2 font-body text-body-md text-on-surface"><input type="checkbox" class="w-4 h-4" name="allow_resubmit" checked> Allow resubmission</label>
        </div>
        <label><span class="sh-label">Attachment (optional)</span><input type="file" class="sh-input" name="attachment" accept=".pdf,.jpg,.jpeg,.png"></label>
        <div class="flex gap-2">
          <button type="button" class="sh-btn sh-btn--ghost" data-save="draft">Save draft</button>
          <button type="button" class="sh-btn sh-btn--primary" data-save="published">Publish assignment</button>
        </div>
      </form>
    </section>`;
    const form = main.querySelector('#assignment-form');
    main.querySelectorAll('[data-save]').forEach((button) => {
      button.addEventListener('click', async () => {
        if (!form.reportValidity()) return;
        const pair = pairs[Number(form.pair.value)];
        const data = new FormData();
        ['title', 'chapter', 'description', 'instructions', 'max_marks', 'due_at', 'unit_no'].forEach((k) => data.append(k, form[k].value));
        data.append('subject', pair.subject);
        data.append('class', pair.class);
        data.append('section', pair.section);
        data.append('allowed_types', 'pdf,jpg,jpeg,png');
        data.append('allow_late', form.allow_late.checked ? '1' : '0');
        data.append('allow_resubmit', form.allow_resubmit.checked ? '1' : '0');
        data.append('status', button.dataset.save);
        if (form.attachment.files[0]) data.append('files', form.attachment.files[0]);
        button.disabled = true;
        try {
          await SH.upload('/api/assignments', data);
          SH.toast('Assignment created.', 'success');
          window.location.href = './assignments.html';
        } catch (error) {
          SH.toast(error.message, 'error');
          button.disabled = false;
        }
      });
    });
  };

  teacher.assignment = async (main, session, params) => {
    const id = Number(params.get('id'));
    if (!id) { main.innerHTML = `<div class="sh-card p-gutter-lg">${SH.empty('error', 'No assignment selected.')}</div>`; return; }
    const { assignment: a } = await SH.get(`/api/assignments/${id}`);
    let submissions = [];
    try { submissions = (await SH.get(`/api/assignments/${id}/submissions`)).submissions; } catch (_) { /* none */ }
    main.innerHTML = `
      ${back('./assignments.html', 'All assignments')}
      <section class="sh-card p-gutter-lg flex flex-col gap-2">
        <div class="flex items-center gap-2 flex-wrap"><span class="sh-chip sh-chip--${a.status === 'published' ? 'success' : a.status === 'closed' ? 'urgent' : 'muted'}">${a.status}</span><span class="sh-chip sh-chip--muted">${esc(a.class)} ${esc(a.section)}</span><span class="font-label text-label-sm text-on-surface-variant">${esc(a.subject)}</span></div>
        <h2 class="font-title text-title-lg text-on-surface">${esc(a.title)}</h2>
        <p class="font-label text-label-md text-on-surface-variant">Due ${SH.fmtDateTime(a.due_at)} · ${a.max_marks} marks · ${submissions.length} submissions</p>
        ${a.description ? `<p class="font-body text-body-md text-on-surface-variant leading-6">${esc(a.description)}</p>` : ''}
        ${a.files.length ? `<div class="flex flex-wrap gap-2">${a.files.map((f) => `<a class="sh-btn sh-btn--sm sh-btn--ghost" href="/api/assignment-files/${f.id}" download>${esc(f.original_name)}</a>`).join('')}</div>` : ''}
      </section>
      <section class="sh-card p-gutter-lg flex flex-col gap-gutter-md">
        ${SH.sectionTitle('Student submissions')}
        ${submissions.length ? submissions.map((s) => `
          <div class="sh-card sh-card--soft p-3 flex flex-col gap-2">
            <div class="flex items-start justify-between gap-2">
              <div><p class="font-title text-title-md text-on-surface">${esc(s.student_name)}</p><p class="font-label text-label-sm text-outline">${esc(s.registration_no)} · ${SH.fmtDateTime(s.submitted_at)}</p></div>
              ${SH.submissionChip(s.status)}
            </div>
            ${s.description ? `<p class="font-body text-body-md text-on-surface-variant">${esc(s.description)}</p>` : ''}
            <div class="flex flex-wrap gap-1">${s.files.map((f) => `<a class="sh-btn sh-btn--sm sh-btn--ghost" href="/api/submission-files/${f.id}" target="_blank" rel="noopener">${esc(f.original_name)} · ${SH.bytes(f.size)}</a>`).join('')}</div>
            ${s.status === 'evaluated' ? `<p class="font-label text-label-md text-success">Marked ${s.marks}/${a.max_marks}${s.feedback ? ` · ${esc(s.feedback)}` : ''}</p>` : `
              <form class="flex flex-col gap-2" data-evaluate="${s.id}">
                <div class="grid grid-cols-2 gap-2">
                  <input type="number" min="0" max="${a.max_marks}" class="sh-input" name="marks" placeholder="Marks / ${a.max_marks}" required>
                  <button type="button" class="sh-btn sh-btn--ghost sh-btn--sm" data-resubmit="${s.id}">Request resubmission</button>
                </div>
                <textarea class="sh-textarea" name="feedback" placeholder="Feedback for the student"></textarea>
                <button type="submit" class="sh-btn sh-btn--primary sh-btn--sm">Save marks & feedback</button>
              </form>`}
          </div>`).join('') : SH.empty('inbox', 'No submissions yet.')}
      </section>`;
    main.querySelectorAll('[data-evaluate]').forEach((form) => {
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        try {
          await SH.post(`/api/submissions/${form.dataset.evaluate}/evaluate`, { marks: form.marks.value, feedback: form.feedback.value });
          SH.toast('Submission evaluated.', 'success');
          SH.sectionViews.teacher.assignment(main, session, params);
        } catch (error) { SH.toast(error.message, 'error'); }
      });
    });
    main.querySelectorAll('[data-resubmit]').forEach((button) => {
      button.addEventListener('click', async () => {
        const form = button.closest('form');
        try {
          await SH.post(`/api/submissions/${button.dataset.resubmit}/evaluate`, { status: 'resubmission_requested', feedback: form.feedback.value || 'Please revise and resubmit.' });
          SH.toast('Resubmission requested.', 'success');
          SH.sectionViews.teacher.assignment(main, session, params);
        } catch (error) { SH.toast(error.message, 'error'); }
      });
    });
  };

  teacher['upload-material'] = async (main) => {
    const meta = await SH.get('/api/academic/meta');
    const pairs = meta.assignments || [];
    if (!pairs.length) { main.innerHTML = `<div class="sh-card p-gutter-lg">${SH.empty('class', 'You have no assigned classes.')}</div>`; return; }
    main.innerHTML = `<section class="sh-card p-gutter-lg flex flex-col gap-3">
      ${SH.sectionTitle('Upload chapter material')}
      <form id="material-form" class="flex flex-col gap-3">
        <label><span class="sh-label">Material title</span><input class="sh-input" name="title" maxlength="160" required></label>
        <label><span class="sh-label">Class & subject</span><select class="sh-select" name="pair">${pairs.map((p, i) => `<option value="${i}">${esc(p.class)} ${esc(p.section)} · ${esc(p.subject)}</option>`).join('')}</select></label>
        <div class="grid grid-cols-2 gap-3">
          <label><span class="sh-label">Unit number</span><input type="number" min="1" class="sh-input" name="unit_no"></label>
          <label><span class="sh-label">Chapter number</span><input type="number" min="1" class="sh-input" name="chapter_no"></label>
        </div>
        <label><span class="sh-label">Chapter name</span><input class="sh-input" name="chapter_name" maxlength="160"></label>
        <label><span class="sh-label">Description</span><textarea class="sh-textarea" name="description"></textarea></label>
        <label><span class="sh-label">Chapter PDF</span><input type="file" class="sh-input" name="file" accept=".pdf,application/pdf" required></label>
        <label class="flex items-center gap-2 font-body text-body-md text-on-surface"><input type="checkbox" class="w-4 h-4" name="publish" checked> Publish immediately</label>
        <button type="submit" class="sh-btn sh-btn--primary w-fit">Upload material</button>
      </form>
    </section>`;
    const form = main.querySelector('#material-form');
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!form.reportValidity()) return;
      const pair = pairs[Number(form.pair.value)];
      const data = new FormData();
      ['title', 'unit_no', 'chapter_no', 'chapter_name', 'description'].forEach((k) => data.append(k, form[k].value));
      data.append('subject', pair.subject);
      data.append('class', pair.class);
      data.append('section', pair.section);
      data.append('status', form.publish.checked ? 'published' : 'draft');
      data.append('file', form.file.files[0]);
      const button = form.querySelector('button[type="submit"]');
      button.disabled = true;
      button.textContent = 'Uploading…';
      try {
        await SH.upload('/api/materials', data);
        SH.toast('Material uploaded.', 'success');
        window.location.href = './materials.html';
      } catch (error) {
        SH.toast(error.message, 'error');
        button.disabled = false;
        button.textContent = 'Upload material';
      }
    });
  };

  teacher.quizzes = async (main) => {
    const { quizzes } = await SH.get('/api/quizzes');
    main.innerHTML = `<section class="sh-card p-gutter-lg flex flex-col gap-gutter-md">
      ${SH.sectionTitle('Quiz management', `<span class="sh-chip sh-chip--info">${quizzes.length}</span>`)}
      ${quizzes.length ? quizzes.map((q) => `
        <div class="flex items-center justify-between gap-2 py-2 border-b border-glass-white/10 last:border-0">
          <div class="min-w-0"><p class="font-body text-body-md text-on-surface truncate">${esc(q.title)}</p>
          <p class="font-label text-label-sm text-outline">${esc(q.subject)} · ${q.attempt_count || 0} attempts${q.average != null ? ` · avg ${q.average}%` : ''}</p></div>
          <div class="flex items-center gap-1 shrink-0">
            <span class="sh-chip sh-chip--${q.approval_status === 'approved' ? 'success' : 'important'}">${q.approval_status}</span>
            <span class="sh-chip sh-chip--${q.status === 'published' ? 'success' : 'muted'}">${q.status}</span>
            <a class="sh-btn sh-btn--sm sh-btn--ghost" href="./review-quiz.html?id=${q.id}">Review</a>
          </div>
        </div>`).join('') : SH.empty('quiz', 'Generate a quiz from a chapter PDF to get started.')}
    </section>`;
  };

  teacher['review-quiz'] = async (main, session, params) => {
    const id = Number(params.get('id'));
    if (!id) { main.innerHTML = `<div class="sh-card p-gutter-lg">${SH.empty('error', 'No quiz selected.')}</div>`; return; }
    const { quiz, questions } = await SH.get(`/api/quizzes/${id}`);
    main.innerHTML = `
      ${back('./quizzes.html', 'All quizzes')}
      <section class="sh-card p-gutter-lg flex flex-col gap-2">
        <h2 class="font-title text-title-lg text-on-surface">${esc(quiz.title)}</h2>
        <p class="font-label text-label-md text-on-surface-variant">${esc(quiz.subject)} · ${questions.length} questions · ${quiz.max_score} marks</p>
        <div class="flex gap-2 mt-1"><span class="sh-chip sh-chip--${quiz.approval_status === 'approved' ? 'success' : 'important'}">${quiz.approval_status}</span><span class="sh-chip sh-chip--${quiz.status === 'published' ? 'success' : 'muted'}">${quiz.status}</span></div>
        <div class="flex flex-wrap gap-2 mt-2">
          ${quiz.approval_status !== 'approved' ? `<button type="button" class="sh-btn sh-btn--success sh-btn--sm" id="approve">Approve quiz</button>` : ''}
          ${quiz.approval_status === 'approved' && quiz.status !== 'published' ? `<button type="button" class="sh-btn sh-btn--primary sh-btn--sm" id="publish">Publish to students</button>` : ''}
        </div>
      </section>
      <section class="sh-card p-gutter-lg flex flex-col gap-2">
        ${SH.sectionTitle('Questions & answer key')}
        ${questions.map((q) => `<div class="flex flex-col gap-1 py-2 border-b border-glass-white/10 last:border-0">
          <p class="font-body text-body-md text-on-surface">${q.position}. ${esc(q.question)}</p>
          <p class="font-label text-label-md text-on-surface-variant">${q.options.map((o, i) => `${'ABCD'[i]}. ${esc(o)}`).join(' · ')}</p>
          <p class="font-label text-label-sm text-success">Correct: ${q.correct}${q.explanation ? ` — ${esc(q.explanation)}` : ''}</p>
        </div>`).join('')}
      </section>`;
    const approve = main.querySelector('#approve');
    if (approve) approve.addEventListener('click', async () => {
      try { await SH.post(`/api/quizzes/${id}/approve`, {}); SH.toast('Quiz approved.', 'success'); SH.sectionViews.teacher['review-quiz'](main, session, params); } catch (e) { SH.toast(e.message, 'error'); }
    });
    const publish = main.querySelector('#publish');
    if (publish) publish.addEventListener('click', async () => {
      try { await SH.post(`/api/quizzes/${id}/publish`, {}); SH.toast('Quiz published.', 'success'); SH.sectionViews.teacher['review-quiz'](main, session, params); } catch (e) { SH.toast(e.message, 'error'); }
    });
  };

  teacher.attendance = async (main) => {
    const meta = await SH.get('/api/teacher/marks').catch(() => null);
    const overview = await SH.get('/api/teacher/overview');
    const assignments = (meta && meta.assignments) || overview.assignments || [];
    const pairs = [...new Map(assignments.map((a) => [`${a.class}|${a.section}`, a])).values()];
    if (!pairs.length) { main.innerHTML = `<div class="sh-card p-gutter-lg">${SH.empty('class', 'You have no assigned classes.')}</div>`; return; }
    const today = new Date().toISOString().slice(0, 10);
    main.innerHTML = `<section class="sh-card p-gutter-lg flex flex-col gap-gutter-md">
      ${SH.sectionTitle('Mark attendance')}
      <p class="font-label text-label-sm text-outline">Choose your assigned class. Every checkbox starts blank: tick students who are present, leave blank for absent, then save.</p>
      <div class="grid grid-cols-1 md:grid-cols-3 gap-gutter-md">
        <label><span class="sh-label">Class</span><select class="sh-select" id="att-class">${pairs.map((p, i) => `<option value="${esc(p.class)}|${esc(p.section)}" ${i === 0 ? 'selected' : ''}>${esc(p.class)} ${esc(p.section)}</option>`).join('')}</select></label>
        <label><span class="sh-label">Date</span><input type="date" class="sh-input" id="att-date" value="${today}" max="${today}"></label>
      </div>
      <div id="att-body">${SH.skeleton(4, 40)}</div>
    </section>`;
    const draw = async () => {
      const [cls, section] = main.querySelector('#att-class').value.split('|');
      const date = main.querySelector('#att-date').value || today;
      const { students } = await SH.get(`/api/teacher/roster?class=${encodeURIComponent(cls)}&section=${encodeURIComponent(section)}`);
      const body = main.querySelector('#att-body');
      body.innerHTML = students.length ? `
        ${table(['Student name', 'Student ID', 'Class / section', 'Present'], students.map((st) => [
          `<span class="font-body text-body-md text-on-surface">${esc(st.name)}</span>`,
          esc(st.registration_no),
          `${esc(st.class)} ${esc(st.section)}`,
          `<input type="checkbox" class="att-checkbox" data-present="${st.id}" aria-label="Mark ${esc(st.name)} present">`,
        ]))}
        <p class="font-label text-label-sm text-outline">Checked = Present. Blank = Absent when saved.</p>
        <button type="button" class="sh-btn sh-btn--primary w-fit" id="att-save-bulk"><span class="material-symbols-outlined" aria-hidden="true">save</span> Save Attendance</button>
      ` : SH.empty('groups', 'No students enrolled in this class.');
      const saveBtn = body.querySelector('#att-save-bulk');
      if (saveBtn) saveBtn.addEventListener('click', async () => {
        const present_ids = [...body.querySelectorAll('[data-present]:checked')].map((c) => Number(c.dataset.present));
        const confirmed = await SH.confirm({ title: 'Save attendance?', message: present_ids.length + ' present, ' + (students.length - present_ids.length) + ' absent (blank) for ' + cls + ' ' + section + ' on ' + date + '.', confirmLabel: 'Save Attendance' });
        if (!confirmed) return;
        saveBtn.disabled = true;
        try {
          const result = await SH.post('/api/teacher/attendance/bulk', { class: cls, section, date, present_ids });
          SH.toast('Attendance saved: ' + result.present + ' present, ' + result.absent + ' absent.', 'success');
          await draw();
        } catch (error) { SH.toast(error.message, 'error'); saveBtn.disabled = false; }
      });
    };
    main.querySelector('#att-class').addEventListener('change', draw);
    main.querySelector('#att-date').addEventListener('change', draw);
    await draw();
  };

  teacher.marks = async (main) => {
    const data = await SH.get('/api/teacher/marks');
    const assignments = data.assignments || [];
    const pairs = [...new Map(assignments.map((a) => [`${a.class}|${a.section}`, a])).values()];
    if (!pairs.length) { main.innerHTML = `<div class="sh-card p-gutter-lg">${SH.empty('class', 'You have no assigned classes.')}</div>`; return; }
    main.innerHTML = `<section class="sh-card p-gutter-lg flex flex-col gap-gutter-md">
      ${SH.sectionTitle('Marks management')}
      <p class="font-label text-label-sm text-outline">Select only your assigned classes and subjects. Enter or update marks, then save. Marks must be between 0 and the maximum marks.</p>
      <div class="grid grid-cols-1 md:grid-cols-4 gap-gutter-md">
        <label><span class="sh-label">Class</span><select class="sh-select" id="mk-class">${pairs.map((p) => `<option value="${esc(p.class)}|${esc(p.section)}">${esc(p.class)} ${esc(p.section)}</option>`).join('')}</select></label>
        <label><span class="sh-label">Subject</span><select class="sh-select" id="mk-subject"></select></label>
        <label><span class="sh-label">Assessment / examination</span><input class="sh-input" id="mk-exam" value="Midterm" list="mk-exams"><datalist id="mk-exams"><option value="Midterm"><option value="Unit Test 2"></datalist></label>
        <label><span class="sh-label">Maximum marks</span><input class="sh-input" id="mk-max" type="number" min="1" value="100"></label>
      </div>
      <div id="mk-body">${SH.skeleton(4, 40)}</div>
    </section>`;
    const subjectsFor = () => {
      const [cls, section] = main.querySelector('#mk-class').value.split('|');
      return [...new Set(assignments.filter((a) => a.class === cls && a.section === section).map((a) => a.subject))];
    };
    const fillSubjects = () => {
      main.querySelector('#mk-subject').innerHTML = subjectsFor().map((x) => `<option>${esc(x)}</option>`).join('');
    };
    const draw = async () => {
      const [cls, section] = main.querySelector('#mk-class').value.split('|');
      const subject = main.querySelector('#mk-subject').value;
      const exam_name = main.querySelector('#mk-exam').value.trim() || 'Midterm';
      const qs = new URLSearchParams({ class: cls, section, subject, exam_name });
      const result = await SH.get(`/api/teacher/marks?${qs.toString()}`);
      const rows = result.rows || [];
      const body = main.querySelector('#mk-body');
      body.innerHTML = rows.length ? `
        ${table(['Student name', 'Student ID', 'Subject', 'Assessment', 'Maximum marks', 'Previous marks', 'Marks', ''], rows.map((r, i) => [
          esc(r.name), esc(r.registration_no), esc(r.subject), esc(r.exam_name),
          `<span class="tabular-nums">${r.max_marks}</span>`,
          `<span class="tabular-nums">${r.previous_marks == null ? 'Not entered' : r.previous_marks}</span>`,
          `<input type="number" step="any" min="0" max="${r.max_marks}" class="sh-input marks-input" data-marks-index="${i}" value="${r.previous_marks == null ? '' : r.previous_marks}" aria-label="Marks for ${esc(r.name)}">`,
          `<button type="button" class="sh-btn sh-btn--primary sh-btn--sm" data-save-marks="${i}">Save</button>`,
        ]))}
      ` : SH.empty('grade', 'No students in this class for the selected filters.');
      body.querySelectorAll('[data-save-marks]').forEach((btn) => btn.addEventListener('click', async () => {
        const i = Number(btn.dataset.saveMarks);
        const row = rows[i];
        const input = body.querySelector('[data-marks-index="' + i + '"]');
        const marks = Number(input.value);
        if (!Number.isFinite(marks) || marks < 0 || marks > row.max_marks) { SH.toast('Marks for ' + row.name + ' must be between 0 and ' + row.max_marks + '.', 'error'); return; }
        btn.disabled = true;
        try {
          await SH.post('/api/teacher/grades', { student_id: row.student_id, subject: row.subject, exam_name: row.exam_name, marks, max_marks: row.max_marks });
          SH.toast('Marks saved for ' + row.name + '.', 'success');
          await draw();
        } catch (error) { SH.toast(error.message, 'error'); btn.disabled = false; }
      }));
    };
    fillSubjects();
    main.querySelector('#mk-class').addEventListener('change', async () => { fillSubjects(); await draw(); });
    main.querySelector('#mk-subject').addEventListener('change', draw);
    main.querySelector('#mk-exam').addEventListener('change', draw);
    await draw();
  };

  teacher['leave-applications'] = (main) => teacherLeaveView(main);

  teacher.timetable = async (main) => {
    const { slots } = await SH.get('/api/teacher/timetable');
    main.innerHTML = `<section class="sh-card p-gutter-lg flex flex-col gap-gutter-md">
      ${SH.sectionTitle('Teaching timetable')}
      ${timetableGridHTML(slots, { teacherView: true })}
      <p class="font-label text-label-sm text-outline">Monday to Saturday · time slots across the top · scroll sideways on small screens.</p>
    </section>`;
  };
  /* ---------------------------------------------------------------- admin */

  const admin = views.admin;

  const STUDENT_STATUSES = [
    ['active', 'Active'], ['inactive', 'Inactive'], ['suspended', 'Suspended'],
    ['graduated', 'Graduated'], ['transferred', 'Transferred'], ['disabled', 'Disabled'],
  ];
  const TEACHER_STATUSES = [
    ['active', 'Active'], ['inactive', 'Inactive'], ['suspended', 'Suspended'],
    ['on_leave', 'On Leave'], ['resigned', 'Resigned'], ['disabled', 'Disabled'],
  ];
  const CLASSES_LIST = ['Grade 9', 'Grade 10', 'Grade 11', 'Grade 12'];
  const SECTIONS_LIST = ['A', 'B'];
  const DEPARTMENTS_LIST = ['Science', 'Commerce', 'Humanities'];

  function statusOptions(list, current) {
    return list.map(([v, l]) => `<option value="${v}" ${v === current ? 'selected' : ''}>${l}</option>`).join('');
  }
  function plainOptions(values, current, emptyLabel) {
    const extra = current && !values.includes(current) ? [current] : [];
    return `${emptyLabel ? `<option value="">${emptyLabel}</option>` : ''}${[...extra, ...values]
      .map((v) => `<option value="${esc(v)}" ${v === current ? 'selected' : ''}>${esc(v)}</option>`).join('')}`;
  }
  function field(label, inner, hint) {
    return `<div class="flex flex-col gap-1"><span class="font-label text-label-sm text-outline">${esc(label)}</span>${inner}${hint ? `<span class="font-label text-label-sm text-outline">${esc(hint)}</span>` : ''}</div>`;
  }
  function textInput(name, value, attrs = '') {
    return `<input class="sh-input" name="${name}" value="${esc(value || '')}" ${attrs}>`;
  }
  function auditRows(logs) {
    if (!logs || !logs.length) return SH.empty('shield', 'No changes recorded yet.');
    return logs.map((log) => {
      let changeText = '';
      try {
        const parsed = JSON.parse(log.detail || '');
        if (parsed && typeof parsed === 'object') {
          changeText = Object.entries(parsed).map(([k, v]) => {
            if (v && typeof v === 'object') return `${k}: ${v.from || '—'} → ${v.to || '—'}`;
            return `${k}: ${v}`;
          }).join(' · ');
        }
      } catch (_) { /* plain-text detail */ }
      const label = changeText || String(log.detail || '');
      return `<div class="flex items-start gap-2 py-1 border-b border-glass-white/10 last:border-0">
        <span class="material-symbols-outlined text-outline text-title-md mt-0.5" aria-hidden="true">shield</span>
        <div class="min-w-0"><p class="font-body text-body-md text-on-surface break-words">${esc(SH.actionLabel(log.action))}${label ? ` — ${esc(label)}` : ''}</p>
        <p class="font-label text-label-sm text-outline">${esc(log.actor_role)} ${esc(log.actor_ref || '')} · ${SH.fmtDateTime(log.created_at)}</p></div>
      </div>`;
    }).join('');
  }
  function statusControl(kind, id, current, list) {
    return `<div class="flex flex-wrap items-center gap-2 mt-2">
      <label class="font-label text-label-sm text-outline" for="status-${kind}">Account status</label>
      <select class="sh-select w-auto" id="status-${kind}">${statusOptions(list, current)}</select>
      <button type="button" class="sh-btn sh-btn--sm sh-btn--ghost" id="apply-status-${kind}">Apply</button>
    </div>`;
  }
  function wireStatus(main, kind, id, rerender) {
    const btn = main.querySelector(`#apply-status-${kind}`);
    if (!btn) return;
    btn.addEventListener('click', async () => {
      const value = main.querySelector(`#status-${kind}`).value;
      try {
        await SH.post(`/api/admin/${kind}/${id}/status`, { status: value });
        SH.toast('Account status updated.', 'success');
        rerender();
      } catch (e) { SH.toast(e.message, 'error'); }
    });
  }

  admin.students = async (main, session, params) => {
    const filters = {
      q: params.get('q') || '', department: params.get('department') || '',
      semester: params.get('semester') || '', year: params.get('year') || '',
      class: params.get('class') || '', section: params.get('section') || '', status: params.get('status') || '',
    };
    let meta = { semesters: ['Semester 1', 'Semester 2'], academic_years: ['Year 1', 'Year 2', 'Year 3', 'Year 4'] };
    try { meta = { ...meta, ...(await SH.get('/api/admin/meta')) }; } catch (_) { /* keep defaults */ }
    main.innerHTML = `${SH.sectionTitle('Student Management')}
    <section class="sh-card p-gutter-lg flex flex-col gap-gutter-md">
      <div class="flex flex-wrap items-center justify-between gap-2">
        ${SH.sectionTitle('All students', `<span class="sh-chip sh-chip--info">${''}</span>`)}
        <a class="sh-btn sh-btn--primary sh-btn--sm" href="./add-student.html"><span class="material-symbols-outlined text-base" aria-hidden="true">person_add</span> Add Student</a>
      </div>
      <div class="flex flex-wrap gap-2">
        <input class="sh-input" style="flex:1 1 200px" id="f-q" placeholder="Search name, registration number or department" value="${esc(filters.q)}" aria-label="Search students">
        <select class="sh-select w-auto" id="f-department" aria-label="Department">${plainOptions(DEPARTMENTS_LIST, filters.department, 'All departments')}</select>
        <select class="sh-select w-auto" id="f-class" aria-label="Class">${plainOptions(CLASSES_LIST, filters.class, 'All classes')}</select>
        <select class="sh-select w-auto" id="f-section" aria-label="Section">${plainOptions(SECTIONS_LIST, filters.section, 'All sections')}</select>
        <select class="sh-select w-auto" id="f-year" aria-label="Academic year">${plainOptions(meta.academic_years || [], filters.year, 'All years')}</select>
        <select class="sh-select w-auto" id="f-semester" aria-label="Semester">${plainOptions(meta.semesters || [], filters.semester, 'All semesters')}</select>
        <select class="sh-select w-auto" id="f-status" aria-label="Account status">${statusOptions([['', 'All statuses'], ...STUDENT_STATUSES], filters.status)}</select>
        <button type="button" class="sh-btn sh-btn--ghost sh-btn--sm" id="f-search">Search</button>
      </div>
      <div id="admin-student-table">${SH.skeleton(4)}</div>
    </section>`;
    const query = () => {
      const qs = new URLSearchParams();
      Object.entries({
        q: main.querySelector('#f-q').value.trim(), department: main.querySelector('#f-department').value,
        class: main.querySelector('#f-class').value, section: main.querySelector('#f-section').value,
        year: main.querySelector('#f-year').value, semester: main.querySelector('#f-semester').value,
        status: main.querySelector('#f-status').value,
      }).forEach(([k, v]) => { if (v) qs.set(k, v); });
      return qs.toString();
    };
    const draw = async () => {
      const { students } = await SH.get(`/api/admin/students${query() ? `?${query()}` : ''}`);
      main.querySelector('#admin-student-table').innerHTML = students.length
        ? table(['Student', 'Class', 'Department', 'Status', ''], students.map((s) => [
          `<a href="./student.html?id=${s.id}" class="block"><span class="font-body text-body-md text-on-surface">${esc(s.name)}</span><span class="block font-label text-label-sm text-outline">${esc(s.registration_no)}</span></a>`,
          `${esc(s.class)} ${esc(s.section)}`,
          esc(s.department),
          statusChip(s.account_status),
          `<a class="sh-btn sh-btn--sm sh-btn--ghost" href="./edit-student.html?id=${s.id}">Edit</a>`,
        ]))
        : SH.empty('groups', 'No students match these filters.');
    };
    main.querySelector('#f-search').addEventListener('click', () => draw().catch((e) => SH.toast(e.message, 'error')));
    main.querySelector('#f-q').addEventListener('keydown', (e) => { if (e.key === 'Enter') draw().catch((err) => SH.toast(err.message, 'error')); });
    ['f-department', 'f-class', 'f-section', 'f-year', 'f-semester', 'f-status'].forEach((id) =>
      main.querySelector(`#${id}`).addEventListener('change', () => draw().catch((e) => SH.toast(e.message, 'error'))));
    draw().catch((e) => SH.toast(e.message, 'error'));
  };

  function studentForm(s, isEdit) {
    s = s || {};
    const photoBlock = isEdit
      ? field('Profile photo', `<input type="file" class="sh-input" name="photo" accept=".jpg,.jpeg,.png">`, s.profile_photo_name ? 'Leave blank to keep the current photo.' : 'No photo on file.')
      : '';
    return `<form id="student-form" class="flex flex-col gap-3">
      <section class="sh-card p-gutter-lg flex flex-col gap-3">
        ${SH.sectionTitle(isEdit ? 'Personal details' : 'Student details')}
        <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
          ${field('Full name *', textInput('name', s.name, 'required maxlength="120"'))}
          ${field('Date of birth', textInput('dob', s.dob, 'type="date"'))}
          ${field('Email address', textInput('email', s.email, 'type="email" maxlength="160"'))}
          ${field('Mobile number *', textInput('mobile', s.mobile, 'required maxlength="20"'))}
          ${field('Address', `<textarea class="sh-textarea" name="address" rows="2" maxlength="300">${esc(s.address || '')}</textarea>`)}
          ${photoBlock}
        </div>
      </section>
      <section class="sh-card p-gutter-lg flex flex-col gap-3">
        ${SH.sectionTitle('Admission & academics')}
        <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
          ${field('Registration number *', textInput('registration_no', s.registration_no, 'required maxlength="40"'))}
          ${field('Admission number *', textInput('admission_no', s.admission_no, 'required maxlength="40"'))}
          ${field('Class *', `<select class="sh-select" name="class" required>${plainOptions(CLASSES_LIST, s.class)}</select>`)}
          ${field('Section *', `<select class="sh-select" name="section" required>${plainOptions(SECTIONS_LIST, s.section)}</select>`)}
          ${field('Department *', `<select class="sh-select" name="department" required>${plainOptions(DEPARTMENTS_LIST, s.department)}</select>`)}
          ${field('Course', textInput('course', s.course, 'maxlength="120"'))}
          ${field('Academic year', `<select class="sh-select" name="academic_year">${plainOptions(['Year 1', 'Year 2', 'Year 3', 'Year 4'], s.academic_year, 'Not set')}</select>`)}
          ${field('Semester', `<select class="sh-select" name="semester">${plainOptions(['Semester 1', 'Semester 2'], s.semester, 'Not set')}</select>`)}
        </div>
      </section>
      <section class="sh-card p-gutter-lg flex flex-col gap-3">
        ${SH.sectionTitle('Parent / guardian & emergency contact')}
        <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
          ${field('Parent/guardian name', textInput('parent_name', s.parent_name, 'maxlength="120"'))}
          ${field('Relationship', textInput('parent_relationship', s.parent_relationship || 'Guardian', 'maxlength="40"'))}
          ${field('Parent/guardian mobile', textInput('parent_mobile', s.parent_mobile, 'maxlength="20"'))}
          ${field('Emergency contact name', textInput('emergency_contact_name', s.emergency_contact_name, 'maxlength="120"'))}
          ${field('Emergency contact mobile', textInput('emergency_contact_mobile', s.emergency_contact_mobile, 'maxlength="20"'))}
        </div>
      </section>
      <section class="sh-card p-gutter-lg flex flex-col gap-3">
        ${SH.sectionTitle('Account')}
        <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
          ${field('Account status', `<select class="sh-select" name="account_status">${statusOptions(STUDENT_STATUSES, s.account_status || 'inactive')}</select>`, 'Inactive, suspended, graduated and transferred accounts cannot sign in. Records are kept.')}
          ${field(isEdit ? 'New password (leave blank to keep)' : 'Password (needed to activate now)', textInput('password', '', 'type="password" autocomplete="new-password" maxlength="72"'))}
          ${isEdit ? '' : field('Profile photo', `<input type="file" class="sh-input" name="photo" accept=".jpg,.jpeg,.png">`)}
        </div>
      </section>
      <div class="flex flex-wrap gap-2">
        <button type="submit" class="sh-btn sh-btn--primary">Save Changes</button>
        <a class="sh-btn sh-btn--ghost" href="${isEdit ? `./student.html?id=${s.id}` : './students.html'}">Cancel</a>
      </div>
    </form>`;
  }

  async function uploadPhoto(kind, id, form) {
    const file = form.photo && form.photo.files && form.photo.files[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('file', file);
    await SH.upload(`/api/admin/${kind}/${id}/photo`, fd);
  }
  function formObject(form) {
    const body = {};
    new FormData(form).entries().forEach(([k, v]) => { if (k !== 'photo') body[k] = typeof v === 'string' ? v.trim() : v; });
    if (body.password === '') delete body.password;
    Object.keys(body).forEach((k) => { if (body[k] === '') body[k] = null; });
    return body;
  }

  admin['add-student'] = async (main) => {
    main.innerHTML = `${back('./students.html', 'All students')}${studentForm({}, false)}`;
    main.querySelector('#student-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const form = event.target;
      try {
        const { student } = await SH.post('/api/admin/students', formObject(form));
        await uploadPhoto('students', student.id, form).catch(() => SH.toast('Student saved, but the photo could not be uploaded.', 'error'));
        SH.toast('Student added.', 'success');
        window.location.href = `./student.html?id=${student.id}`;
      } catch (e) { SH.toast(e.message, 'error'); }
    });
  };

  admin['edit-student'] = async (main, session, params) => {
    const id = Number(params.get('id'));
    if (!id) { main.innerHTML = `<div class="sh-card p-gutter-lg">${SH.empty('error', 'No student selected.')}</div>`; return; }
    const { student } = await SH.get(`/api/admin/students/${id}`);
    main.innerHTML = `${back(`./student.html?id=${id}`, student.name)}${studentForm(student, true)}`;
    main.querySelector('#student-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const form = event.target;
      try {
        const body = formObject(form);
        if (body.password) { await SH.post(`/api/admin/students/${id}/password`, { password: body.password }); delete body.password; }
        await SH.patch(`/api/admin/students/${id}`, body);
        await uploadPhoto('students', id, form).catch(() => SH.toast('Details saved, but the photo could not be uploaded.', 'error'));
        SH.toast('Student details saved.', 'success');
        window.location.href = `./student.html?id=${id}`;
      } catch (e) { SH.toast(e.message, 'error'); }
    });
  };

  admin.student = async (main, session, params) => {
    const id = Number(params.get('id'));
    if (!id) { main.innerHTML = `<div class="sh-card p-gutter-lg">${SH.empty('error', 'No student selected.')}</div>`; return; }
    const data = await SH.get(`/api/admin/students/${id}`);
    const s = data.student;
    main.innerHTML = `
      ${back('./students.html', 'All students')}
      <section class="sh-card p-gutter-lg flex flex-col gap-2">
        <div class="flex items-center gap-3 flex-wrap">${SH.avatar(s.name, 48)}<div class="flex-1 min-w-0"><h2 class="font-title text-title-lg text-on-surface">${esc(s.name)}</h2><p class="font-label text-label-sm text-outline">${esc(s.registration_no)} · ${esc(s.admission_no)}</p></div>
        <a class="sh-btn sh-btn--primary sh-btn--sm" href="./edit-student.html?id=${s.id}">Edit Student</a></div>
        <div class="grid grid-cols-2 md:grid-cols-4 gap-2 mt-2">
          <div><p class="font-label text-label-sm text-outline">Class</p><p class="font-body text-body-md text-on-surface">${esc(s.class)} ${esc(s.section)}</p></div>
          <div><p class="font-label text-label-sm text-outline">Department</p><p class="font-body text-body-md text-on-surface">${esc(s.department)}</p></div>
          <div><p class="font-label text-label-sm text-outline">Status</p><p>${statusChip(s.account_status)}</p></div>
          <div><p class="font-label text-label-sm text-outline">Date of birth</p><p class="font-body text-body-md text-on-surface">${s.dob ? SH.fmtDate(s.dob, false) : '—'}</p></div>
          <div><p class="font-label text-label-sm text-outline">Email</p><p class="font-body text-body-md text-on-surface break-words">${esc(s.email || '—')}</p></div>
          <div><p class="font-label text-label-sm text-outline">Mobile</p><p class="font-body text-body-md text-on-surface">${esc(s.mobile || '—')}</p></div>
          <div><p class="font-label text-label-sm text-outline">Course</p><p class="font-body text-body-md text-on-surface">${esc(s.course || '—')}</p></div>
          <div><p class="font-label text-label-sm text-outline">Academic year / semester</p><p class="font-body text-body-md text-on-surface">${esc(s.academic_year || '—')} · ${esc(s.semester || '—')}</p></div>
          <div><p class="font-label text-label-sm text-outline">Address</p><p class="font-body text-body-md text-on-surface">${esc(s.address || '—')}</p></div>
          <div><p class="font-label text-label-sm text-outline">Signed in before</p><p class="font-body text-body-md text-on-surface">${s.has_password ? 'Yes' : 'Not activated'}</p></div>
        </div>
        ${statusControl('students', s.id, s.account_status, STUDENT_STATUSES)}
      </section>
      <section class="sh-card p-gutter-lg flex flex-col gap-2">
        ${SH.sectionTitle('Guardian & emergency contact')}
        ${data.parent ? `<p class="font-body text-body-md text-on-surface">${esc(data.parent.name || '—')} · ${esc(data.parent.relationship || 'Guardian')}</p><p class="font-label text-label-sm text-outline">${esc(data.parent.mobile || '—')}</p>` : SH.empty('family_restroom', 'No guardian linked.')}
        <p class="font-label text-label-sm text-outline">Emergency contact: ${esc(s.emergency_contact_name || '—')}${s.emergency_contact_mobile ? ` · ${esc(s.emergency_contact_mobile)}` : ''}</p>
      </section>
      <section class="sh-card p-gutter-lg flex flex-col gap-2">
        ${SH.sectionTitle('Grades')}
        ${data.grades.subjects.length ? data.grades.subjects.map((x) => `<div class="flex justify-between"><span class="font-body text-body-md text-on-surface">${esc(x.subject)}</span><span class="font-label text-label-sm text-on-surface-variant">${x.percent}% · ${x.grade}</span></div>`).join('<div class="sh-divider"></div>') : SH.empty('school', 'No grades recorded.')}
      </section>
      <section class="sh-card p-gutter-lg flex flex-col gap-2">
        ${SH.sectionTitle('Activity history')}
        ${auditRows(data.audit_history)}
      </section>`;
    wireStatus(main, 'students', s.id, () => SH.sectionViews.admin.student(main, session, params));
  };

  admin.teachers = async (main, session, params) => {
    const filters = {
      q: params.get('q') || '', department: params.get('department') || '',
      status: params.get('status') || '', approval: params.get('approval') || '',
    };
    main.innerHTML = `<section class="sh-card p-gutter-lg flex flex-col gap-gutter-md">
      <div class="flex flex-wrap items-center justify-between gap-2">
        ${SH.sectionTitle('All teachers & staff')}
        <a class="sh-btn sh-btn--primary sh-btn--sm" href="./add-teacher.html"><span class="material-symbols-outlined text-base" aria-hidden="true">person_add</span> Add Teacher/Staff</a>
      </div>
      <div class="flex flex-wrap gap-2">
        <input class="sh-input" style="flex:1 1 200px" id="f-q" placeholder="Search name, Teacher ID or email" value="${esc(filters.q)}" aria-label="Search staff">
        <select class="sh-select w-auto" id="f-department" aria-label="Department">${plainOptions(DEPARTMENTS_LIST, filters.department, 'All departments')}</select>
        <select class="sh-select w-auto" id="f-status" aria-label="Account status">${statusOptions([['', 'All statuses'], ...TEACHER_STATUSES], filters.status)}</select>
        <select class="sh-select w-auto" id="f-approval" aria-label="Approval status">${plainOptions(['pending', 'approved', 'declined'], filters.approval, 'All approvals')}</select>
        <button type="button" class="sh-btn sh-btn--ghost sh-btn--sm" id="f-search">Search</button>
      </div>
      <div id="admin-teacher-table">${SH.skeleton(4)}</div>
    </section>`;
    const query = () => {
      const qs = new URLSearchParams();
      Object.entries({
        q: main.querySelector('#f-q').value.trim(), department: main.querySelector('#f-department').value,
        status: main.querySelector('#f-status').value, approval: main.querySelector('#f-approval').value,
      }).forEach(([k, v]) => { if (v) qs.set(k, v); });
      return qs.toString();
    };
    const draw = async () => {
      const { teachers } = await SH.get(`/api/admin/teachers${query() ? `?${query()}` : ''}`);
      main.querySelector('#admin-teacher-table').innerHTML = teachers.length
        ? table(['Teacher/Staff', 'Department', 'Subjects', 'Status', 'Approval', ''], teachers.map((t) => [
          `<a href="./teacher.html?id=${t.id}" class="block"><span class="font-body text-body-md text-on-surface">${esc(t.name)}</span><span class="block font-label text-label-sm text-outline">${esc(t.teacher_id)}</span></a>`,
          esc(t.department || '—'),
          esc(t.subjects && t.subjects.length ? t.subjects.join(', ') : '—'),
          statusChip(t.account_status),
          statusChip(t.approval_status),
          `<a class="sh-btn sh-btn--sm sh-btn--ghost" href="./edit-teacher.html?id=${t.id}">Edit</a>`,
        ]))
        : SH.empty('co_present', 'No teachers or staff match these filters.');
    };
    main.querySelector('#f-search').addEventListener('click', () => draw().catch((e) => SH.toast(e.message, 'error')));
    main.querySelector('#f-q').addEventListener('keydown', (e) => { if (e.key === 'Enter') draw().catch((err) => SH.toast(err.message, 'error')); });
    ['f-department', 'f-status', 'f-approval'].forEach((id) =>
      main.querySelector(`#${id}`).addEventListener('change', () => draw().catch((e) => SH.toast(e.message, 'error'))));
    draw().catch((e) => SH.toast(e.message, 'error'));
  };

  function teacherForm(t, isEdit) {
    t = t || {};
    return `<form id="teacher-form" class="flex flex-col gap-3">
      <section class="sh-card p-gutter-lg flex flex-col gap-3">
        ${SH.sectionTitle(isEdit ? 'Personal details' : 'Teacher / staff details')}
        <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
          ${field('Full name *', textInput('name', t.name, 'required maxlength="120"'))}
          ${field('Teacher/Staff ID *', textInput('teacher_id', t.teacher_id, 'required maxlength="40"'))}
          ${field('Email address *', textInput('email', t.email, 'type="email" required maxlength="160"'))}
          ${field('Mobile number', textInput('mobile', t.mobile, 'maxlength="20"'))}
          ${field('Address', `<textarea class="sh-textarea" name="address" rows="2" maxlength="300">${esc(t.address || '')}</textarea>`)}
          ${field('Profile photo', `<input type="file" class="sh-input" name="photo" accept=".jpg,.jpeg,.png">`, isEdit && t.profile_photo_name ? 'Leave blank to keep the current photo.' : '')}
        </div>
      </section>
      <section class="sh-card p-gutter-lg flex flex-col gap-3">
        ${SH.sectionTitle('Employment')}
        <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
          ${field('Department', `<select class="sh-select" name="department">${plainOptions(DEPARTMENTS_LIST, t.department, 'Not set')}</select>`)}
          ${field('Designation', textInput('designation', t.designation, 'maxlength="120"'))}
          ${field('Qualification', textInput('qualification', t.qualification, 'maxlength="160"'))}
          ${field('Experience', textInput('experience', t.experience, 'maxlength="80"'))}
          ${field('Joining date', textInput('joining_date', t.joining_date, 'type="date"'))}
          ${field('Emergency contact name', textInput('emergency_contact_name', t.emergency_contact_name, 'maxlength="120"'))}
          ${field('Emergency contact mobile', textInput('emergency_contact_mobile', t.emergency_contact_mobile, 'maxlength="20"'))}
        </div>
        <p class="font-label text-label-sm text-outline">Assigned subjects, classes and sections are managed on the staff profile after saving.</p>
      </section>
      <section class="sh-card p-gutter-lg flex flex-col gap-3">
        ${SH.sectionTitle('Account')}
        <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
          ${field('Account status', `<select class="sh-select" name="account_status">${statusOptions(TEACHER_STATUSES, t.account_status || 'inactive')}</select>`, 'Inactive, suspended, on-leave and resigned accounts cannot sign in. Records are kept.')}
          ${isEdit ? field('Approval status', `<select class="sh-select" name="approval_status">${plainOptions(['pending', 'approved', 'declined'], t.approval_status)}</select>`) : field('Approval status', `<select class="sh-select" name="approval_status">${plainOptions(['approved', 'pending'], 'approved')}</select>`)}
          ${field(isEdit ? 'New password (leave blank to keep)' : 'Password (needed to activate now)', textInput('password', '', 'type="password" autocomplete="new-password" maxlength="72"'))}
        </div>
      </section>
      <div class="flex flex-wrap gap-2">
        <button type="submit" class="sh-btn sh-btn--primary">Save Changes</button>
        <a class="sh-btn sh-btn--ghost" href="${isEdit ? `./teacher.html?id=${t.id}` : './teachers.html'}">Cancel</a>
      </div>
    </form>`;
  }

  admin['add-teacher'] = async (main) => {
    main.innerHTML = `${back('./teachers.html', 'All teachers & staff')}${teacherForm({}, false)}`;
    main.querySelector('#teacher-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const form = event.target;
      try {
        const { teacher } = await SH.post('/api/admin/teachers', formObject(form));
        await uploadPhoto('teachers', teacher.id, form).catch(() => SH.toast('Staff saved, but the photo could not be uploaded.', 'error'));
        SH.toast('Teacher/staff added.', 'success');
        window.location.href = `./teacher.html?id=${teacher.id}`;
      } catch (e) { SH.toast(e.message, 'error'); }
    });
  };

  admin['edit-teacher'] = async (main, session, params) => {
    const id = Number(params.get('id'));
    if (!id) { main.innerHTML = `<div class="sh-card p-gutter-lg">${SH.empty('error', 'No teacher selected.')}</div>`; return; }
    const { teacher } = await SH.get(`/api/admin/teachers/${id}`);
    main.innerHTML = `${back(`./teacher.html?id=${id}`, teacher.name)}${teacherForm(teacher, true)}`;
    main.querySelector('#teacher-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const form = event.target;
      try {
        const body = formObject(form);
        if (body.password) { await SH.post(`/api/admin/teachers/${id}/password`, { password: body.password }); delete body.password; }
        await SH.patch(`/api/admin/teachers/${id}`, body);
        await uploadPhoto('teachers', id, form).catch(() => SH.toast('Details saved, but the photo could not be uploaded.', 'error'));
        SH.toast('Teacher/staff details saved.', 'success');
        window.location.href = `./teacher.html?id=${id}`;
      } catch (e) { SH.toast(e.message, 'error'); }
    });
  };

  admin.teacher = async (main, session, params) => {
    const id = Number(params.get('id'));
    if (!id) { main.innerHTML = `<div class="sh-card p-gutter-lg">${SH.empty('error', 'No teacher selected.')}</div>`; return; }
    const { teacher: t, students } = await SH.get(`/api/admin/teachers/${id}`);
    main.innerHTML = `
      ${back('./teachers.html', 'All teachers & staff')}
      <section class="sh-card p-gutter-lg flex flex-col gap-2">
        <div class="flex items-center gap-3 flex-wrap">${SH.avatar(t.name, 48)}<div class="flex-1 min-w-0"><h2 class="font-title text-title-lg text-on-surface">${esc(t.name)}</h2><p class="font-label text-label-sm text-outline">${esc(t.teacher_id)} · ${esc(t.email)}</p></div>
        <a class="sh-btn sh-btn--primary sh-btn--sm" href="./edit-teacher.html?id=${t.id}">Edit Teacher/Staff</a></div>
        <div class="flex flex-wrap gap-2 mt-1">${statusChip(t.account_status)}${statusChip(t.approval_status)}<span class="sh-chip sh-chip--muted">${esc(t.department || '—')}</span><span class="sh-chip sh-chip--muted">${esc(t.mobile || '—')}</span></div>
        <div class="grid grid-cols-2 md:grid-cols-4 gap-2 mt-2">
          <div><p class="font-label text-label-sm text-outline">Designation</p><p class="font-body text-body-md text-on-surface">${esc(t.designation || '—')}</p></div>
          <div><p class="font-label text-label-sm text-outline">Qualification</p><p class="font-body text-body-md text-on-surface">${esc(t.qualification || '—')}</p></div>
          <div><p class="font-label text-label-sm text-outline">Experience</p><p class="font-body text-body-md text-on-surface">${esc(t.experience || '—')}</p></div>
          <div><p class="font-label text-label-sm text-outline">Joining date</p><p class="font-body text-body-md text-on-surface">${t.joining_date ? SH.fmtDate(t.joining_date, false) : '—'}</p></div>
          <div><p class="font-label text-label-sm text-outline">Address</p><p class="font-body text-body-md text-on-surface">${esc(t.address || '—')}</p></div>
          <div><p class="font-label text-label-sm text-outline">Emergency contact</p><p class="font-body text-body-md text-on-surface">${esc(t.emergency_contact_name || '—')}${t.emergency_contact_mobile ? ` · ${esc(t.emergency_contact_mobile)}` : ''}</p></div>
        </div>
        ${statusControl('teachers', t.id, t.account_status, TEACHER_STATUSES)}
      </section>
      <section class="sh-card p-gutter-lg flex flex-col gap-3">
        ${SH.sectionTitle('Class assignments')}
        <form id="assign-form" class="flex flex-wrap gap-2">
          <select class="sh-select w-auto" name="class" required aria-label="Class">${plainOptions(CLASSES_LIST, '')}</select>
          <select class="sh-select w-auto" name="section" required aria-label="Section">${plainOptions(SECTIONS_LIST, '')}</select>
          <input class="sh-input" style="flex:1 1 160px" name="subject" placeholder="Subject" required maxlength="80">
          <button type="submit" class="sh-btn sh-btn--primary sh-btn--sm">Assign</button>
        </form>
        ${t.assignments.length ? t.assignments.map((a) => `<div class="flex items-center justify-between gap-2"><span class="font-body text-body-md text-on-surface">${esc(a.class)} ${esc(a.section)}</span><span class="flex items-center gap-2"><span class="sh-chip sh-chip--info">${esc(a.subject)}</span><button type="button" class="sh-btn sh-btn--sm sh-btn--danger" data-unassign="${esc(a.class)}|${esc(a.section)}|${esc(a.subject)}">Remove</button></span></div>`).join('<div class="sh-divider"></div>') : SH.empty('class', 'No classes assigned.')}
      </section>
      <section class="sh-card p-gutter-lg flex flex-col gap-2">
        ${SH.sectionTitle('Students taught', `<span class="sh-chip sh-chip--info">${students.length}</span>`)}
        ${students.length ? students.map((s) => `<div class="flex justify-between"><span class="font-body text-body-md text-on-surface">${esc(s.name)}</span><span class="font-label text-label-sm text-outline">${esc(s.class)} ${esc(s.section)}</span></div>`).join('<div class="sh-divider"></div>') : SH.empty('groups', 'No students.')}
      </section>
      <section class="sh-card p-gutter-lg flex flex-col gap-2">
        ${SH.sectionTitle('Activity history')}
        ${auditRows((await SH.get(`/api/admin/audit?entity=teacher&entity_id=${t.id}`)).logs)}
      </section>`;
    wireStatus(main, 'teachers', t.id, () => SH.sectionViews.admin.teacher(main, session, params));
    main.querySelector('#assign-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const form = event.target;
      try {
        await SH.post(`/api/admin/teachers/${t.id}/assign`, { class: form.class.value, section: form.section.value, subject: form.subject.value.trim() });
        SH.toast('Class assigned.', 'success');
        SH.sectionViews.admin.teacher(main, session, params);
      } catch (e) { SH.toast(e.message, 'error'); }
    });
    main.querySelectorAll('[data-unassign]').forEach((b) => b.addEventListener('click', async () => {
      const [cls, section, subject] = b.dataset.unassign.split('|');
      try {
        await SH.del(`/api/admin/teachers/${t.id}/assign?class=${encodeURIComponent(cls)}&section=${encodeURIComponent(section)}&subject=${encodeURIComponent(subject)}`);
        SH.toast('Assignment removed.', 'success');
        SH.sectionViews.admin.teacher(main, session, params);
      } catch (e) { SH.toast(e.message, 'error'); }
    }));
  };

  admin.approvals = async (main) => {
    const { requests, history } = await SH.get('/api/admin/requests?status=pending');
    main.innerHTML = `<section class="sh-card p-gutter-lg flex flex-col gap-gutter-md">
      ${SH.sectionTitle('Pending approvals', `<span class="sh-chip ${requests.length ? 'sh-chip--important' : 'sh-chip--success'}\">${requests.length}</span>`)}
      ${requests.length ? requests.map((r) => `<div class="flex items-center justify-between gap-2 py-2 border-b border-glass-white/10 last:border-0">
        <div class="min-w-0"><p class="font-body text-body-md text-on-surface">${esc(r.name)}</p><p class="font-label text-label-sm text-outline">${esc(r.teacher_id)} · ${esc(r.department || '')} · ${esc(r.email)}</p></div>
        <div class="flex gap-1 shrink-0"><button type="button" class="sh-btn sh-btn--sm sh-btn--success" data-approve="${r.id}">Approve</button><button type="button" class="sh-btn sh-btn--sm sh-btn--danger" data-decline="${r.id}">Reject</button></div>
      </div>`).join('') : SH.empty('task_alt', 'No pending teacher requests.')}
      ${history.length ? `<div class="sh-divider"></div><p class="font-label text-label-sm text-outline">Recently decided</p>${history.slice(0, 6).map((h) => `<div class="flex justify-between"><span class="font-body text-body-md text-on-surface">${esc(h.name)}</span><span class="sh-chip sh-chip--muted">${esc(h.status)}</span></div>`).join('')}` : ''}
    </section>`;
    main.querySelectorAll('[data-approve]').forEach((b) => b.addEventListener('click', async () => {
      try { await SH.post(`/api/admin/requests/${b.dataset.approve}/approve`, {}); SH.toast('Teacher approved.', 'success'); SH.sectionViews.admin.approvals(main); } catch (e) { SH.toast(e.message, 'error'); }
    }));
    main.querySelectorAll('[data-decline]').forEach((b) => b.addEventListener('click', async () => {
      try {
        const reason = window.prompt('Reason for rejection (optional):') || '';
        await SH.post(`/api/admin/requests/${b.dataset.decline}/decline`, { reason });
        SH.toast('Request rejected.', 'success');
        SH.sectionViews.admin.approvals(main);
      } catch (e) { SH.toast(e.message, 'error'); }
    }));
  };

  admin.classes = async (main) => {
    const overview = await SH.get('/api/admin/overview');
    main.innerHTML = `<section class="sh-card p-gutter-lg flex flex-col gap-gutter-md">
      ${SH.sectionTitle('Classes & sections')}
      ${table(['Class', 'Section', 'Students'], overview.byClass.map((c) => [
        esc(c.class), esc(c.section), `<span class="tabular-nums">${c.students}</span>`,
      ]))}
    </section>`;
  };

  admin.subjects = async (main) => {
    const data = await SH.get('/api/admin/academics');
    main.innerHTML = `<section class="sh-card p-gutter-lg flex flex-col gap-gutter-md">
      ${SH.sectionTitle('Subject performance')}
      ${data.subjects.map((s) => `<div class="flex flex-col gap-1">
        <div class="flex justify-between"><span class="font-body text-body-md text-on-surface">${esc(s.subject)}</span><span class="font-label text-label-sm text-on-surface-variant">${s.average}% · ${s.students} students</span></div>
        <div class="sh-progress"><span style="width:${Math.min(100, s.average)}%"></span></div>
      </div>`).join('')}
    </section>
    <section class="sh-card p-gutter-lg flex flex-col gap-2">
      ${SH.sectionTitle('Examinations')}
      ${table(['Exam', 'Entries', 'Average'], data.exams.map((e) => [esc(e.exam_name), e.entries, `${e.average}%`]))}
    </section>`;
  };

  admin.assignments = async (main) => {
    const { assignmentStats: s, assignments } = await SH.get('/api/admin/learning');
    main.innerHTML = `
      <section class="grid grid-cols-2 md:grid-cols-4 gap-gutter-sm">
        ${SH.statCard({ label: 'Total', value: s.total, hint: 'assignments', icon: 'assignment', tone: 'text-primary' })}
        ${SH.statCard({ label: 'Published', value: s.published, hint: 'live', icon: 'publish', tone: 'text-success' })}
        ${SH.statCard({ label: 'Submissions', value: s.submissions, hint: 'received', icon: 'inbox', tone: 'text-tertiary' })}
        ${SH.statCard({ label: 'Evaluated', value: s.evaluated, hint: 'marked', icon: 'grading', tone: 'text-warning' })}
      </section>
      <section class="sh-card p-gutter-lg flex flex-col gap-gutter-md">
        ${SH.sectionTitle('Recent assignments')}
        ${table(['Assignment', 'Class', 'Teacher', 'Submitted', 'Status'], assignments.map((a) => [
          `<span class="font-body text-body-md text-on-surface">${esc(a.title)}</span><span class="block font-label text-label-sm text-outline">${esc(a.subject)}</span>`,
          `${esc(a.class)} ${esc(a.section)}`,
          esc(a.teacher_name || '—'),
          `<span class="tabular-nums">${a.submissions}</span>`,
          statusChip(a.status),
        ]))}
      </section>`;
  };

  admin.materials = async (main) => {
    const { materialStats: s, materials } = await SH.get('/api/admin/learning');
    main.innerHTML = `
      <section class="grid grid-cols-3 gap-gutter-sm">
        ${SH.statCard({ label: 'Materials', value: s.total, hint: 'chapter PDFs', icon: 'library_books', tone: 'text-primary' })}
        ${SH.statCard({ label: 'Published', value: s.published, hint: 'student visible', icon: 'visibility', tone: 'text-success' })}
        ${SH.statCard({ label: 'Downloads', value: s.downloads, hint: 'all time', icon: 'download', tone: 'text-tertiary' })}
      </section>
      <section class="sh-card p-gutter-lg flex flex-col gap-gutter-md">
        ${SH.sectionTitle('Uploaded materials')}
        ${materials.length ? table(['Material', 'Class', 'Unit / Chapter', 'Size', 'Status'], materials.map((m) => [
          `<span class="font-body text-body-md text-on-surface">${esc(m.title)}</span><span class="block font-label text-label-sm text-outline">${esc(m.subject)}</span>`,
          `${esc(m.class)} ${esc(m.section || '')}`,
          `${m.unit_no ? `Unit ${m.unit_no}` : '—'}${m.chapter_name ? `<span class="block font-label text-label-sm text-outline">${esc(m.chapter_name)}</span>` : ''}`,
          SH.bytes(m.size),
          statusChip(m.status),
        ])) : SH.empty('library_books', 'No study material uploaded yet.')}
      </section>`;
  };

  admin.quizzes = async (main) => {
    const { quizStats: s, quizzes } = await SH.get('/api/admin/learning');
    main.innerHTML = `
      <section class="grid grid-cols-2 md:grid-cols-4 gap-gutter-sm">
        ${SH.statCard({ label: 'Quizzes', value: s.total, hint: 'generated', icon: 'quiz', tone: 'text-primary' })}
        ${SH.statCard({ label: 'Pending', value: s.pending, hint: 'awaiting review', icon: 'pending_actions', tone: 'text-warning' })}
        ${SH.statCard({ label: 'Published', value: s.published, hint: 'live', icon: 'publish', tone: 'text-success' })}
        ${SH.statCard({ label: 'Average', value: `${s.average}%`, hint: `${s.attempts} attempts`, icon: 'leaderboard', tone: 'text-tertiary' })}
      </section>
      <section class="sh-card p-gutter-lg flex flex-col gap-gutter-md">
        ${SH.sectionTitle('Quiz activity')}
        ${quizzes.length ? table(['Quiz', 'Class', 'Teacher', 'Attempts', 'Status'], quizzes.map((q) => [
          `<span class="font-body text-body-md text-on-surface">${esc(q.title)}</span><span class="block font-label text-label-sm text-outline">${esc(q.subject)}</span>`,
          `${esc(q.class)} ${esc(q.section || '')}`,
          esc(q.teacher_name || '—'),
          `${q.attempts}${q.average != null ? `<span class="block font-label text-label-sm text-outline">avg ${q.average}%</span>` : ''}`,
          statusChip(q.approval_status),
        ])) : SH.empty('quiz', 'No quizzes generated yet.')}
      </section>`;
  };

  admin.attendance = async (main) => {
    const data = await SH.get('/api/admin/attendance');
    main.innerHTML = `
      <section class="sh-card p-gutter-lg flex flex-col gap-gutter-md">
        ${SH.sectionTitle('Attendance by class')}
        ${table(['Class', 'Section', 'Marks', 'Present', 'Absent'], data.byClass.map((c) => [
          esc(c.class), esc(c.section), c.marks, c.present, c.absent,
        ]))}
      </section>
      <section class="sh-card p-gutter-lg flex flex-col gap-gutter-md">
        ${SH.sectionTitle('Students below 80%', `<span class="sh-chip sh-chip--urgent">${data.low.length}</span>`)}
        ${data.low.length ? table(['Student', 'Class', 'Attended', 'Percent'], data.low.map((s) => [
          `<a href="./student.html?id=${s.id}" class="block"><span class="font-body text-body-md text-on-surface">${esc(s.name)}</span><span class="block font-label text-label-sm text-outline">${esc(s.registration_no)}</span></a>`,
          `${esc(s.class)} ${esc(s.section)}`,
          `${s.attended}/${s.total}`,
          SH.attendanceChip(s.percent),
        ])) : SH.empty('verified', 'No students below the threshold.')}
      </section>
      <section class="sh-card p-gutter-lg flex flex-col gap-2">
        ${SH.sectionTitle('Recent absences')}
        ${data.absences.slice(0, 15).map((a) => `<div class="flex justify-between"><span class="font-body text-body-md text-on-surface">${esc(a.name)}</span><span class="font-label text-label-sm text-outline">${SH.fmtDate(a.date, false)} · ${esc(a.class)} ${esc(a.section)}</span></div>`).join('<div class="sh-divider"></div>')}
      </section>`;
  };

  admin.announcements = async (main) => {
    const { announcements } = await SH.get('/api/admin/announcements');
    main.innerHTML = `
      <section class="sh-card p-gutter-lg flex flex-col gap-3">
        ${SH.sectionTitle('Publish announcement', '<span class="sh-chip sh-chip--info">all roles</span>')}
        <form id="ann-form" class="flex flex-col gap-3">
          <input class="sh-input" name="title" placeholder="Title" maxlength="160" required>
          <textarea class="sh-textarea" name="body" placeholder="Message" required></textarea>
          <div class="grid grid-cols-2 gap-3">
            <select class="sh-select" name="priority"><option value="normal">Normal</option><option value="important">Important</option><option value="urgent">Urgent</option></select>
            <select class="sh-select" name="audience"><option value="all">Everyone</option><option value="students">Students</option><option value="teachers">Teachers</option></select>
          </div>
          <button type="submit" class="sh-btn sh-btn--primary w-fit">Publish</button>
        </form>
      </section>
      <section class="sh-card p-gutter-lg flex flex-col gap-2">
        ${SH.sectionTitle('Published announcements', `<span class="sh-chip sh-chip--info">${announcements.length}</span>`)}
        ${announcements.map((a) => `<div class="py-2 border-b border-glass-white/10 last:border-0">
          <div class="flex items-center gap-2">${SH.priorityChip(a.priority)}<span class="font-label text-label-sm text-outline">${esc(a.audience)} · ${SH.fmtDate(a.created_at)}</span></div>
          <p class="font-title text-title-md text-on-surface mt-1">${esc(a.title)}</p>
          <p class="font-body text-body-md text-on-surface-variant leading-5">${esc(a.body)}</p>
        </div>`).join('')}
      </section>`;
    main.querySelector('#ann-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const form = event.target;
      try {
        await SH.post('/api/admin/announcements', {
          title: form.title.value, body: form.body.value, priority: form.priority.value,
          audience: form.audience.value, status: 'published',
        });
        SH.toast('Announcement published.', 'success');
        SH.sectionViews.admin.announcements(main);
      } catch (error) { SH.toast(error.message, 'error'); }
    });
  };

  admin.reports = async (main) => {
    const [overview, academics] = await Promise.all([SH.get('/api/admin/overview'), SH.get('/api/admin/academics')]);
    const s = overview.stats;
    main.innerHTML = `
      <section class="grid grid-cols-2 md:grid-cols-4 gap-gutter-sm">
        ${SH.statCard({ label: 'Students', value: s.totalStudents, hint: `${s.activeStudents} active`, icon: 'groups', tone: 'text-primary' })}
        ${SH.statCard({ label: 'Teachers', value: s.totalTeachers, hint: `${s.activeStaff} active`, icon: 'co_present', tone: 'text-tertiary' })}
        ${SH.statCard({ label: 'Attendance', value: `${s.attendancePercent}%`, hint: `${s.absentMarks} absences`, icon: 'analytics', tone: 'text-success' })}
        ${SH.statCard({ label: 'Pending approvals', value: s.pendingApprovals, hint: 'teacher requests', icon: 'pending_actions', tone: 'text-warning' })}
      </section>
      <section class="sh-card p-gutter-lg flex flex-col gap-2">
        ${SH.sectionTitle('Class averages')}
        ${overview.byClass.map((c) => `<div class="flex items-center justify-between"><span class="font-body text-body-md text-on-surface">${esc(c.class)} ${esc(c.section)}</span><span class="font-label text-label-sm text-on-surface-variant">${c.students} students · ${c.attendance}% attendance</span></div>`).join('<div class="sh-divider"></div>')}
      </section>
      <section class="sh-card p-gutter-lg flex flex-col gap-2">
        ${SH.sectionTitle('Subject averages')}
        ${academics.subjects.map((x) => `<div class="flex flex-col gap-1"><div class="flex justify-between"><span class="font-body text-body-md text-on-surface">${esc(x.subject)}</span><span class="font-label text-label-sm text-on-surface-variant">${x.average}%</span></div><div class="sh-progress"><span style="width:${Math.min(100, x.average)}%"></span></div></div>`).join('')}
      </section>`;
  };

  admin.audit = async (main) => {
    const [audit, sessions] = await Promise.all([SH.get('/api/admin/audit'), SH.get('/api/admin/sessions')]);
    const managementLogs = audit.logs.filter((l) => /^(student|teacher)\./.test(l.action));
    main.innerHTML = `
      <section class="sh-card p-gutter-lg flex flex-col gap-2">
        ${SH.sectionTitle('Recent sessions')}
        ${sessions.sessions.slice(0, 12).map((s) => `<div class="flex items-start justify-between gap-2">
          <div class="min-w-0"><p class="font-body text-body-md text-on-surface truncate">${esc(s.label)}</p><p class="font-label text-label-sm text-outline">${esc(s.role)} · ${SH.fmtDateTime(s.created_at)} · ${esc(s.ip || '')}</p></div>
          <span class="sh-chip ${s.revoked_at ? 'sh-chip--muted' : 'sh-chip--success'}">${s.revoked_at ? 'ended' : 'active'}</span>
        </div>`).join('<div class="sh-divider"></div>') || SH.empty('devices', 'No sessions recorded.')}
      </section>
      <section class="sh-card p-gutter-lg flex flex-col gap-2">
        ${SH.sectionTitle('Student & staff management history', `<span class="sh-chip sh-chip--info">${managementLogs.length}</span>`)}
        ${managementLogs.length ? managementLogs.slice(0, 40).map((log) => `<div class="flex items-start gap-2 py-1 border-b border-glass-white/10 last:border-0">
          <span class="material-symbols-outlined text-outline text-title-md mt-0.5" aria-hidden="true">shield</span>
          <div class="min-w-0"><p class="font-body text-body-md text-on-surface break-words">${esc(SH.actionLabel(log.action))}${log.entity ? ` · ${esc(log.entity)} ${esc(log.entity_id || '')}` : ''}</p>
          <p class="font-label text-label-sm text-outline">${esc(log.actor_role)} ${esc(log.actor_ref || '')} · ${SH.fmtDateTime(log.created_at)}${log.detail ? ` · ${esc(log.detail)}` : ''}</p></div>
        </div>`).join('') : SH.empty('shield', 'No student or staff management actions recorded yet.')}
      </section>
      <section class="sh-card p-gutter-lg flex flex-col gap-2">
        ${SH.sectionTitle('Audit log')}
        ${audit.logs.slice(0, 40).map((log) => `<div class="flex items-start gap-2 py-1 border-b border-glass-white/10 last:border-0">
          <span class="material-symbols-outlined text-outline text-title-md mt-0.5" aria-hidden="true">shield</span>
          <div class="min-w-0"><p class="font-body text-body-md text-on-surface break-words">${esc(SH.actionLabel(log.action))}${log.entity ? ` · ${esc(log.entity)} ${esc(log.entity_id || '')}` : ''}</p>
          <p class="font-label text-label-sm text-outline">${esc(log.actor_role)} · ${SH.fmtDateTime(log.created_at)}</p></div>
        </div>`).join('')}
      </section>`;
  };

  admin.settings = async (main) => {
    const [meta, ai] = await Promise.all([SH.get('/api/admin/meta'), SH.get('/api/ai/status')]);
    main.innerHTML = `
      <section class="sh-card p-gutter-lg flex flex-col gap-2">
        ${SH.sectionTitle('System information')}
        <div class="grid grid-cols-2 gap-2">
          <div><p class="font-label text-label-sm text-outline">AI assistant</p><p class="font-body text-body-md text-on-surface">${esc(ai.name || 'Maya')}</p></div>
          <div><p class="font-label text-label-sm text-outline">Maya status</p><p>${ai.configured ? '<span class="sh-chip sh-chip--success">configured</span>' : '<span class="sh-chip sh-chip--urgent">key missing</span>'}</p></div>
          <div><p class="font-label text-label-sm text-outline">Classes</p><p class="font-body text-body-md text-on-surface">${meta.classes.length}</p></div>
          <div><p class="font-label text-label-sm text-outline">Student statuses</p><p class="font-body text-body-md text-on-surface">${(meta.student_statuses || []).join(', ')}</p></div>
          <div><p class="font-label text-label-sm text-outline">Staff statuses</p><p class="font-body text-body-md text-on-surface">${(meta.teacher_statuses || []).join(', ')}</p></div>
        </div>
        <p class="font-label text-label-sm text-outline mt-2">Maya's API key is read from the server environment (NVIDIA_API_KEY) and is never sent to the browser. Set AI_ASSISTANT_NAME=Maya in .env to change the displayed name.</p>
      </section>
      <section class="sh-card p-gutter-lg flex flex-col gap-2">
        ${SH.sectionTitle('Administration')}
        <a href="/portal/profile.html" class="sh-btn sh-btn--ghost w-fit">Change my password & profile</a>
        <p class="font-label text-label-sm text-outline">Session cookies are HttpOnly and expire after 8 hours. Uploaded documents are stored outside the public web root.</p>
      </section>`;
  };
})();
