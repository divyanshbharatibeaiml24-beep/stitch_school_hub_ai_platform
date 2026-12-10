'use strict';

/**
 * AI Assistant API (Maya) — server-side only.
 * The API key never leaves this process and is never serialized into a response.
 */

const express = require('express');
const { db, iso } = require('../db');
const sec = require('../lib/security');
const ai = require('../lib/ai');
const data = require('../lib/data');

const router = express.Router();
router.use(sec.requireAuth);

const MAX_MESSAGE = 4000;

function linkedStudent(req) {
  return req.auth.role === 'student' ? req.auth.subject : null;
}

function contextFor(req, materialId) {
  const role = req.auth.role;
  const student = linkedStudent(req);
  const context = {};

  if (student) {
    context.student = {
      name: student.name,
      registration_no: student.registration_no,
      class: student.class,
      section: student.section,
      department: student.department,
    };
    context.subjects = db
      .prepare('SELECT DISTINCT subject FROM grades WHERE student_id = ? ORDER BY subject')
      .all(student.id)
      .map((r) => r.subject);

    if (!context.subjects.length) {
      const dept = db
        .prepare('SELECT department FROM students WHERE id = ?')
        .get(student.id);
      if (dept) context.subjects = [];
    }

    context.assignments = db
      .prepare(
        `SELECT a.title, a.subject, a.chapter, a.due_at, a.max_marks
         FROM assignments a
         LEFT JOIN assignment_submissions s ON s.assignment_id = a.id AND s.student_id = ?
         WHERE a.class = ? AND a.section = ? AND a.status = 'published' AND s.id IS NULL
         ORDER BY a.due_at LIMIT 8`
      )
      .all(student.id, student.class, student.section);

    context.materials = db
      .prepare(
        `SELECT title, subject, unit_no, chapter_no, chapter_name FROM study_materials
         WHERE status = 'published' AND class = ? AND (section IS NULL OR section = ?)
         ORDER BY unit_no, chapter_no LIMIT 12`
      )
      .all(student.class, student.section);

    context.quizzes = db
      .prepare(
        `SELECT q.title, a.score, q.max_score, a.percentage
         FROM quiz_attempts a JOIN quizzes q ON q.id = a.quiz_id
         WHERE a.student_id = ? ORDER BY a.submitted_at DESC LIMIT 6`
      )
      .all(student.id);
  } else if (role === 'teacher') {
    context.subjects = data.teacherAssignments(req.auth.subject.id).map((a) => a.subject);
    context.materials = db
      .prepare('SELECT title, subject, unit_no, chapter_name FROM study_materials WHERE teacher_id = ? LIMIT 12')
      .all(req.auth.subject.id);
  }

  if (materialId && student) {
    const material = db
      .prepare(
        `SELECT m.* FROM study_materials m
         WHERE m.id = ? AND m.status = 'published' AND m.class = ?
           AND (m.section IS NULL OR m.section = ?)`
      )
      .get(Number(materialId), student.class, student.section);
    if (material) {
      const content = db.prepare('SELECT content FROM material_content WHERE material_id = ?').get(material.id);
      if (content && content.content) context.materialExcerpt = content.content;
    }
  }

  return context;
}

function ownConversation(req, id) {
  return db
    .prepare('SELECT * FROM ai_conversations WHERE id = ? AND role = ? AND subject_id = ?')
    .get(Number(id), req.auth.role, req.auth.subject.id);
}

/* ------------------------------------------------------------------ chat */

router.post('/chat', (req, res, next) => {
  const limit = sec.rateLimit(`ai:${req.auth.role}:${req.auth.subject.id}`, 20, 10 * 60 * 1000);
  if (!limit.allowed) {
    return res.status(429).json({ error: `Too many AI requests. Try again in ${limit.retryAfter} seconds.` });
  }

  const message = String(req.body.message || '').trim();
  if (!message) return res.status(400).json({ error: 'Type a question for the assistant.' });
  if (message.length > MAX_MESSAGE) {
    return res.status(400).json({ error: `Keep each question under ${MAX_MESSAGE} characters.` });
  }

  let conversation = null;
  if (req.body.conversation_id) {
    conversation = ownConversation(req, req.body.conversation_id);
    if (!conversation) return res.status(404).json({ error: 'Conversation not found.' });
  }
  if (!conversation) {
    const title = message.slice(0, 60) || 'New conversation';
    const result = db
      .prepare('INSERT INTO ai_conversations (role, subject_id, title, created_at, updated_at) VALUES (?,?,?,?,?)')
      .run(req.auth.role, req.auth.subject.id, title, iso(), iso());
    conversation = db.prepare('SELECT * FROM ai_conversations WHERE id = ?').get(Number(result.lastInsertRowid));
  }

  db.prepare('INSERT INTO ai_messages (conversation_id, role, content, created_at) VALUES (?,?,?,?)').run(
    conversation.id, 'user', message, iso()
  );

  const history = db
    .prepare('SELECT role, content FROM ai_messages WHERE conversation_id = ? ORDER BY id DESC LIMIT 12')
    .all(conversation.id)
    .reverse();

  const context = contextFor(req, req.body.material_id);
  const messages = [
    { role: 'system', content: ai.systemPromptFor(context) },
    ...history.map((m) => ({ role: m.role, content: m.content })),
  ];

  ai.complete(messages, { temperature: 0.5, maxTokens: 1200 })
    .then((reply) => {
      db.prepare('INSERT INTO ai_messages (conversation_id, role, content, created_at) VALUES (?,?,?,?)').run(
        conversation.id, 'assistant', reply, iso()
      );
      db.prepare('UPDATE ai_conversations SET updated_at = ? WHERE id = ?').run(iso(), conversation.id);
      sec.audit(req, 'ai.message', 'ai_conversation', conversation.id, `Question (${message.length} chars)`);
      res.json({
        conversation_id: conversation.id,
        reply,
        assistant: ai.ASSISTANT_NAME,
        configured: true,
      });
    })
    .catch((error) => {
      // Remove the unanswered user turn so history stays coherent and retries
      // don't duplicate the question.
      db.prepare("DELETE FROM ai_messages WHERE conversation_id = ? AND id = (SELECT MAX(id) FROM ai_messages WHERE conversation_id = ?)").run(
        conversation.id, conversation.id
      );
      if (error.status === 503) {
        return res.status(503).json({
          error: error.message,
          code: 'AI_NOT_CONFIGURED',
          configured: false,
        });
      }
      next(error);
    });
});

/* --------------------------------------------------------- conversations */

router.get('/conversations', (req, res) => {
  const rows = db
    .prepare(
      `SELECT c.*, (SELECT COUNT(*) FROM ai_messages m WHERE m.conversation_id = c.id) AS message_count
       FROM ai_conversations c WHERE c.role = ? AND c.subject_id = ?
       ORDER BY c.updated_at DESC LIMIT 30`
    )
    .all(req.auth.role, req.auth.subject.id);
  res.json({ conversations: rows });
});

router.get('/conversations/:id', (req, res) => {
  const conversation = ownConversation(req, req.params.id);
  if (!conversation) return res.status(404).json({ error: 'Conversation not found.' });
  const messages = db
    .prepare('SELECT id, role, content, created_at FROM ai_messages WHERE conversation_id = ? ORDER BY id')
    .all(conversation.id);
  res.json({ conversation, messages });
});

router.delete('/conversations/:id', (req, res) => {
  const conversation = ownConversation(req, req.params.id);
  if (!conversation) return res.status(404).json({ error: 'Conversation not found.' });
  db.prepare('DELETE FROM ai_conversations WHERE id = ?').run(conversation.id);
  res.json({ ok: true });
});

router.get('/status', (req, res) => {
  res.json(ai.status());
});

module.exports = router;
