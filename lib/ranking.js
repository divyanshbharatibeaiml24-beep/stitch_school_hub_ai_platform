'use strict';

/**
 * Academic performance ranking.
 *
 * Performance score (0-100) is a weighted blend of measured components:
 *   internal examinations (grades table)      60%
 *   evaluated assignments (marks / max marks) 25%
 *   completed quizzes (recorded percentage)   15%
 * Components with no records yet are dropped and the remaining weights are
 * renormalised, so the score always reflects real recorded work only.
 *
 * Bands: Bronze <50, Silver 50-64, Gold 65-74, Platinum 75-84, Diamond 85-100.
 * The score is an individual performance measure, not a college-wide position.
 */

const { db, iso } = require('../db');

const BANDS = [
  { rank: 'Bronze', min: 0, icon: 'military_tech', color: '#B87942', bg: '#EBD7BC' },
  { rank: 'Silver', min: 50, icon: 'military_tech', color: '#7C8798', bg: '#E9EDF2' },
  { rank: 'Gold', min: 65, icon: 'workspace_premium', color: '#D9A92E', bg: '#F1DFA3' },
  { rank: 'Platinum', min: 75, icon: 'diamond', color: '#A875D1', bg: '#EDDFF8' },
  { rank: 'Diamond', min: 85, icon: 'diamond', color: '#4A90C2', bg: '#DDF2FA' },
];

function bandFor(score) {
  let band = BANDS[0];
  BANDS.forEach((b) => { if (score >= b.min) band = b; });
  return band;
}

function componentsFor(studentId) {
  const exam = db.prepare(
    'SELECT COALESCE(SUM(marks),0) AS earned, COALESCE(SUM(max_marks),0) AS possible, COUNT(*) AS n FROM grades WHERE student_id = ?'
  ).get(studentId);
  const assignment = db.prepare(
    `SELECT AVG(1.0 * s.marks / NULLIF(a.max_marks,0)) * 100 AS pct, COUNT(*) AS n
     FROM assignment_submissions s JOIN assignments a ON a.id = s.assignment_id
     WHERE s.student_id = ? AND s.status = 'evaluated' AND s.marks IS NOT NULL`
  ).get(studentId);
  const quiz = db.prepare(
    'SELECT AVG(percentage) AS pct, COUNT(*) AS n FROM quiz_attempts WHERE student_id = ?'
  ).get(studentId);

  const round1 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10) / 10);
  return [
    {
      key: 'exams', label: 'Internal examinations', weight: 60,
      percent: exam.possible > 0 ? round1((exam.earned / exam.possible) * 100) : null,
      records: Number(exam.n || 0),
    },
    {
      key: 'assignments', label: 'Assignments', weight: 25,
      percent: assignment && assignment.n > 0 ? round1(assignment.pct) : null,
      records: Number((assignment && assignment.n) || 0),
    },
    {
      key: 'quizzes', label: 'Quizzes', weight: 15,
      percent: quiz && quiz.n > 0 ? round1(quiz.pct) : null,
      records: Number((quiz && quiz.n) || 0),
    },
  ];
}

function computeRanking(studentId) {
  const components = componentsFor(studentId);
  const available = components.filter((c) => c.percent != null);
  const totalWeight = available.reduce((sum, c) => sum + c.weight, 0);
  let score = 0;
  if (totalWeight > 0) {
    score = available.reduce((sum, c) => sum + c.percent * (c.weight / totalWeight), 0);
  }
  score = Math.round(score * 10) / 10;
  const band = bandFor(score);
  const idx = BANDS.indexOf(band);
  const next = idx < BANDS.length - 1 ? BANDS[idx + 1] : null;
  const bandEnd = next ? next.min : 100;
  const progressPercent = bandEnd > band.min
    ? Math.min(100, Math.max(0, Math.round(((score - band.min) / (bandEnd - band.min)) * 100)))
    : 100;

  const today = new Date().toISOString().slice(0, 10);
  db.prepare(
    `INSERT INTO rank_snapshots (student_id, snapshot_date, score, rank, created_at)
     VALUES (?,?,?,?,?)
     ON CONFLICT(student_id, snapshot_date) DO UPDATE SET score = excluded.score, rank = excluded.rank`
  ).run(studentId, today, score, band.rank, iso());

  const rows = db.prepare(
    'SELECT snapshot_date, score, rank FROM rank_snapshots WHERE student_id = ? ORDER BY snapshot_date DESC LIMIT 30'
  ).all(studentId);
  const previous = rows.find((r) => r.snapshot_date < today) || null;
  let lastRank = null;
  rows.forEach((r) => { if (r.snapshot_date < today && !lastRank) lastRank = r.rank; });
  const history = rows.map((r, i) => {
    const prior = rows[i + 1] || null;
    return {
      ...r,
      change: prior ? Math.round((r.score - prior.score) * 10) / 10 : null,
    };
  });

  return {
    score,
    rank: band.rank,
    icon: band.icon,
    color: band.color,
    bg: band.bg,
    next_rank: next ? next.rank : null,
    next_min: next ? next.min : null,
    points_to_next: next ? Math.round((next.min - score) * 10) / 10 : 0,
    progress_percent: progressPercent,
    previous_rank: lastRank && lastRank !== band.rank ? lastRank : (previous ? previous.rank : null),
    previous_score: previous ? previous.score : null,
    improvement: previous ? Math.round((score - previous.score) * 10) / 10 : null,
    trend: previous ? (score > previous.score ? 'improving' : score < previous.score ? 'declining' : 'steady') : 'new',
    has_history: Boolean(previous),
    components,
    bands: BANDS.map((b) => ({ rank: b.rank, min: b.min, icon: b.icon, color: b.color, bg: b.bg })),
    history,
    formula: 'Examinations 60% · Assignments 25% · Quizzes 15% (weights renormalised over components with records)',
  };
}


function rankCategoryCounts() {
  const counts = {};
  BANDS.forEach((b) => { counts[b.rank] = 0; });
  const students = db.prepare("SELECT id FROM students WHERE account_status = 'active'").all();
  // Reuse the exact same score computation (without per-student snapshot writes
  // leaking wrong dates) by computing components directly.
  students.forEach((s) => {
    const components = componentsFor(s.id);
    const available = components.filter((c) => c.percent != null);
    const totalWeight = available.reduce((sum, c) => sum + c.weight, 0);
    let score = 0;
    if (totalWeight > 0) score = available.reduce((sum, c) => sum + c.percent * (c.weight / totalWeight), 0);
    score = Math.round(score * 10) / 10;
    counts[bandFor(score).rank] += 1;
  });
  return BANDS.map((b) => ({ rank: b.rank, min: b.min, icon: b.icon, color: b.color, bg: b.bg, count: counts[b.rank] || 0 }));
}

module.exports = { computeRanking, bandFor, BANDS, rankCategoryCounts };
