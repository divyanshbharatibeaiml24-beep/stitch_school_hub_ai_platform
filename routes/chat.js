'use strict';

/**
 * Teacher <-> student direct messages.
 * Rules are enforced here: a teacher may only talk to students in their
 * assigned classes, and a student may only talk to teachers assigned to
 * their class/section. Delivery uses polling (the client refreshes threads
 * every few seconds); history, timestamps and read status live in `messages`.
 */

const express = require('express');
const { db, iso } = require('../db');
const sec = require('../lib/security');
const data = require('../lib/data');

const router = express.Router();
router.use(sec.requireAuth, sec.requireRole('student', 'teacher'));

const bad = (res, message, status = 400) => res.status(status).json({ error: message });

function studentTeachers(student) {
  const rows = db.prepare(
    `SELECT DISTINCT t.id, t.teacher_id, t.name, t.email, t.department, t.designation,
            t.profile_photo, ta.subject, ta.class, ta.section
     FROM teacher_assignments ta JOIN teachers t ON t.id = ta.teacher_id
     WHERE ta.class = ? AND ta.section = ? AND t.approval_status = 'approved'
     ORDER BY ta.subject, t.name`
  ).all(student.class, student.section);
  const byId = new Map();
  rows.forEach((r) => {
    if (!byId.has(r.id)) {
      byId.set(r.id, {
        peer_id: r.id, teacher_id: r.teacher_id, name: r.name, email: r.email,
        department: r.department, designation: r.designation,
        has_photo: Boolean(r.profile_photo), subjects: [],
      });
    }
    byId.get(r.id).subjects.push({ subject: r.subject, class: r.class, section: r.section });
  });
  return [...byId.values()];
}

function teacherStudents(teacherId) {
  const rows = db.prepare(
    `SELECT DISTINCT s.id, s.registration_no, s.name, s.class, s.section, s.department, s.profile_photo,
            GROUP_CONCAT(DISTINCT ta.subject) AS subjects
     FROM teacher_assignments ta
     JOIN students s ON s.class = ta.class AND s.section = ta.section
     WHERE ta.teacher_id = ? AND s.account_status = 'active'
     GROUP BY s.id ORDER BY s.class, s.section, s.name`
  ).all(teacherId);
  return rows.map((r) => ({
    peer_id: r.id, student_id: r.id, registration_no: r.registration_no, name: r.name,
    class: r.class, section: r.section, department: r.department,
    has_photo: Boolean(r.profile_photo),
    subjects: r.subjects ? String(r.subjects).split(',') : [],
  }));
}

function peersFor(req) {
  return req.auth.role === 'teacher'
    ? teacherStudents(req.auth.subject.id)
    : studentTeachers(req.auth.subject);
}

function canTalkTo(req, peerId) {
  return peersFor(req).some((p) => p.peer_id === peerId);
}

function peerInfo(req, peerId) {
  return peersFor(req).find((p) => p.peer_id === peerId) || null;
}

function pairWhere(aRole, aId, bRole, bId) {
  return `((sender_role = '${aRole}' AND sender_id = ${Number(aId)} AND receiver_role = '${bRole}' AND receiver_id = ${Number(bId)})
        OR (sender_role = '${bRole}' AND sender_id = ${Number(bId)} AND receiver_role = '${aRole}' AND receiver_id = ${Number(aId)}))`;
}

router.get('/conversations', (req, res) => {
  const me = req.auth;
  const query = String(req.query.q || '').trim().toLowerCase();
  const peers = peersFor(req).filter((p) => !query
    || p.name.toLowerCase().includes(query)
    || String(p.registration_no || p.teacher_id || '').toLowerCase().includes(query));

  const conversations = peers.map((peer) => {
    const last = db.prepare(
      `SELECT * FROM messages WHERE ${pairWhere(me.role, me.subject.id, me.role === 'teacher' ? 'student' : 'teacher', peer.peer_id)} ORDER BY id DESC LIMIT 1`
    ).get();
    const unread = db.prepare(
      `SELECT COUNT(*) AS c FROM messages WHERE sender_role = ? AND sender_id = ?
         AND receiver_role = ? AND receiver_id = ? AND read_at IS NULL`
    ).get(me.role === 'teacher' ? 'student' : 'teacher', peer.peer_id, me.role, me.subject.id).c;
    return {
      ...peer,
      last_message: last ? { body: last.body, created_at: last.created_at, sender_role: last.sender_role } : null,
      unread: Number(unread),
    };
  });
  conversations.sort((a, b) => {
    const at = a.last_message ? new Date(a.last_message.created_at).getTime() : 0;
    const bt = b.last_message ? new Date(b.last_message.created_at).getTime() : 0;
    return bt - at;
  });
  const totalUnread = conversations.reduce((sum, c) => sum + c.unread, 0);
  res.json({ conversations, unread: totalUnread });
});

router.get('/unread', (req, res) => {
  const row = db.prepare(
    'SELECT COUNT(*) AS c FROM messages WHERE receiver_role = ? AND receiver_id = ? AND read_at IS NULL'
  ).get(req.auth.role, req.auth.subject.id);
  res.json({ unread: Number(row.c) });
});

router.get('/thread/:peerId', (req, res) => {
  const peerId = Number(req.params.peerId);
  if (!Number.isInteger(peerId) || !canTalkTo(req, peerId)) {
    return bad(res, 'You can only message people assigned to you.', 403);
  }
  const me = req.auth;
  const peerRole = me.role === 'teacher' ? 'student' : 'teacher';
  db.prepare(
    `UPDATE messages SET read_at = ? WHERE sender_role = ? AND sender_id = ?
       AND receiver_role = ? AND receiver_id = ? AND read_at IS NULL`
  ).run(iso(), peerRole, peerId, me.role, me.subject.id);

  const messages = db.prepare(
    `SELECT * FROM messages WHERE ${pairWhere(me.role, me.subject.id, peerRole, peerId)} ORDER BY id ASC LIMIT 300`
  ).all().map((m) => ({
    id: m.id, body: m.body, sender_role: m.sender_role, sender_id: m.sender_id,
    created_at: m.created_at, read_at: m.read_at, mine: m.sender_role === me.role && m.sender_id === me.subject.id,
  }));
  res.json({ peer: peerInfo(req, peerId), messages });
});

router.post('/thread/:peerId', (req, res) => {
  const peerId = Number(req.params.peerId);
  if (!Number.isInteger(peerId) || !canTalkTo(req, peerId)) {
    return bad(res, 'You can only message people assigned to you.', 403);
  }
  const body = String(req.body.body || '').trim().slice(0, 2000);
  if (!body) return bad(res, 'Write a message first.');
  const me = req.auth;
  const peerRole = me.role === 'teacher' ? 'student' : 'teacher';
  const info = db.prepare(
    'INSERT INTO messages (sender_role, sender_id, receiver_role, receiver_id, body, created_at) VALUES (?,?,?,?,?,?)'
  ).run(me.role, me.subject.id, peerRole, peerId, body, iso());
  const row = db.prepare('SELECT * FROM messages WHERE id = ?').get(Number(info.lastInsertRowid));
  db.prepare(
    'INSERT INTO notifications (role, subject_id, title, body, created_at) VALUES (?,?,?,?,?)'
  ).run(peerRole, peerId, 'New message', body.slice(0, 140), iso());
  sec.audit(req, 'chat.message_sent', peerRole, peerId, body.slice(0, 80));
  res.status(201).json({
    message: {
      id: row.id, body: row.body, sender_role: row.sender_role, sender_id: row.sender_id,
      created_at: row.created_at, read_at: row.read_at, mine: true,
    },
  });
});

module.exports = router;
module.exports.canTalkTo = canTalkTo;
void data;
