'use strict';

/**
 * NVIDIA Nemotron integration.
 *
 * The API key is read from the server environment only. No route ever returns
 * it, and all model calls originate from this backend module.
 */

const BASE_URL = (process.env.NVIDIA_BASE_URL || 'https://integrate.api.nvidia.com/v1').replace(/\/+$/, '');
// NVIDIA retires integrate.api.nvidia.com models over time (HTTP 410 Gone,
// e.g. nvidia/llama-3.3-nemotron-super-49b-v1 retired 2026-08-26). Try the
// configured model first, then the known-good fallbacks below, so Maya keeps
// working even if one model id is retired. Override via NVIDIA_MODELS
// (comma-separated) or NVIDIA_MODEL (single id, tried first).
// Verified live against the API in Dec 2026: primary + fallbacks return HTTP 200.
const FALLBACK_MODELS = [
  'nvidia/nemotron-3.5-lightning-30b-a3b',
  'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
];
const MODELS = [
  ...new Set([
    ...(process.env.NVIDIA_MODELS || '').split(',').map((s) => s.trim()).filter(Boolean),
    ...(process.env.NVIDIA_MODEL || '').trim() ? [process.env.NVIDIA_MODEL.trim()] : [],
    'nvidia/nemotron-3.5-lightning-30b-a3b',
    ...FALLBACK_MODELS,
  ]),
];
const MODEL = MODELS[0];
const API_KEY = process.env.NVIDIA_API_KEY || '';
const TIMEOUT_MS = Math.max(5000, Number(process.env.NVIDIA_TIMEOUT_MS) || 60000);
const MAX_CONTEXT_CHARS = 14000;

const SYSTEM_PROMPT = `You are an academic AI assistant integrated into a Student Management System.

Your primary responsibility is to help students understand their academic subjects, study materials, assignments, chapters, and examination topics.

Provide clear, accurate, student-friendly explanations.

When answering questions related to uploaded study materials, prioritize the supplied material and distinguish its contents from additional general knowledge.

Explain complex topics step by step.

When a student asks for a summary, provide structured notes.

When a student requests practice questions, generate questions relevant to the specified subject and chapter.

Do not invent institutional announcements, grades, attendance records, deadlines, or assignment details.

Only access student information authorized for the currently authenticated user.

If information is unavailable, clearly communicate that it is unavailable rather than guessing.

Maintain an encouraging, professional and educational tone.`;

class AiError extends Error {
  constructor(message, status = 502, code = 'AI_ERROR') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function isConfigured() {
  return Boolean(API_KEY);
}

const ASSISTANT_NAME = (process.env.AI_ASSISTANT_NAME || 'Maya').trim() || 'Maya';

/** Public AI status. The model name, provider and endpoint are server-side
 *  implementation details and are never exposed to the browser. */
function status() {
  return {
    configured: isConfigured(),
    name: ASSISTANT_NAME,
  };
}

async function complete(messages, { temperature = 0.4, maxTokens = 1100, json = false } = {}) {
  if (!isConfigured()) {
    throw new AiError(
      'The AI assistant is not configured on the server yet. Add NVIDIA_API_KEY to the environment and restart.',
      503,
      'AI_NOT_CONFIGURED'
    );
  }

  let lastError = null;
  for (const model of MODELS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const response = await fetch(`${BASE_URL}/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${API_KEY}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          model,
          messages,
          temperature,
          max_tokens: maxTokens,
          stream: false,
          ...(json ? { response_format: { type: 'json_object' } } : {}),
        }),
        signal: controller.signal,
      });

      const raw = await response.text();
      let payload = null;
      try { payload = JSON.parse(raw); } catch (_) { payload = null; }

      if (!response.ok) {
        const detail = payload && payload.error && payload.error.message;
        const gone = response.status === 410 || response.status === 404;
        const err = new AiError(
          detail ? `The AI service rejected the request: ${detail}` : `The AI service is unavailable (${response.status}).`,
          gone ? 502 : 502,
          'AI_UPSTREAM_ERROR'
        );
        err.upstreamStatus = response.status;
        // Retired/unknown model (410/404): try the next model in the chain.
        if (gone && model !== MODELS[MODELS.length - 1]) {
          lastError = err;
          continue;
        }
        throw err;
      }

      const content = payload && payload.choices && payload.choices[0] && payload.choices[0].message
        ? payload.choices[0].message.content
        : null;
      if (!content || !String(content).trim()) {
        // Reasoning models can spend max_tokens thinking and return no visible
        // content — treat as a soft failure and try the next model.
        const err = new AiError('The AI service returned an empty response. Please try again.', 502, 'AI_EMPTY');
        if (model !== MODELS[MODELS.length - 1]) {
          lastError = err;
          continue;
        }
        throw err;
      }
      return String(content).trim();
    } catch (error) {
      if (error.name === 'AbortError') {
        throw new AiError('The AI service took too long to answer. Please try again.', 504, 'AI_TIMEOUT');
      }
      if (error instanceof AiError) {
        if (error.code === 'AI_UPSTREAM_ERROR' && error.upstreamStatus && (error.upstreamStatus === 410 || error.upstreamStatus === 404) && model !== MODELS[MODELS.length - 1]) {
          lastError = error;
          continue;
        }
        throw error;
      }
      throw new AiError('Could not reach the AI service. Please try again shortly.', 502, 'AI_UNREACHABLE');
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError || new AiError('The AI service is unavailable. Please try again shortly.', 502, 'AI_UPSTREAM_ERROR');
}

/** Builds the academic context block injected into the system prompt. */
function systemPromptFor(context) {
  const lines = [];
  if (context && context.student) {
    const s = context.student;
    lines.push('Authenticated student context:');
    lines.push(`- Name: ${s.name}`);
    lines.push(`- Registration number: ${s.registration_no}`);
    if (s.class) lines.push(`- Class: ${s.class}${s.section ? ` Section ${s.section}` : ''}`);
    if (s.department) lines.push(`- Department: ${s.department}`);
  }
  if (context && context.subjects && context.subjects.length) {
    lines.push(`- Assigned subjects: ${context.subjects.join(', ')}`);
  }
  if (context && context.assignments && context.assignments.length) {
    lines.push('Upcoming or pending assignments:');
    context.assignments.slice(0, 8).forEach((a) => {
      lines.push(`  • ${a.title} (${a.subject}${a.chapter ? `, ${a.chapter}` : ''}) — due ${a.due_at}, max ${a.max_marks} marks`);
    });
  }
  if (context && context.materials && context.materials.length) {
    lines.push('Available study materials:');
    context.materials.slice(0, 12).forEach((m) => {
      lines.push(`  • ${m.title} — ${m.subject}${m.unit_no ? `, Unit ${m.unit_no}` : ''}${m.chapter_name ? `, ${m.chapter_name}` : ''}`);
    });
  }
  if (context && context.quizzes && context.quizzes.length) {
    lines.push('Recent quiz results:');
    context.quizzes.slice(0, 6).forEach((q) => {
      lines.push(`  • ${q.title} — ${q.score}/${q.max_score} (${q.percentage}%)`);
    });
  }
  if (context && context.materialExcerpt) {
    lines.push('');
    lines.push('The student is currently reading this study material. Prioritise it in your answer:');
    lines.push('"""');
    lines.push(String(context.materialExcerpt).slice(0, MAX_CONTEXT_CHARS));
    lines.push('"""');
  }
  lines.push('');
  lines.push('Never reveal information about other students. Never fabricate announcements, grades, deadlines or attendance.');
  return `${SYSTEM_PROMPT}\n\n${lines.join('\n')}`;
}

function parseJsonArray(text) {
  let value = String(text || '').trim();
  value = value.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  const start = value.indexOf('[');
  const end = value.lastIndexOf(']');
  if (start === -1 || end === -1 || end <= start) {
    throw new AiError('The AI response could not be read as a quiz. Please try again.', 502, 'AI_BAD_QUIZ');
  }
  try {
    return JSON.parse(value.slice(start, end + 1));
  } catch (_) {
    throw new AiError('The AI response could not be read as a quiz. Please try again.', 502, 'AI_BAD_QUIZ');
  }
}

const LETTERS = ['A', 'B', 'C', 'D'];

function normaliseQuestion(item) {
  if (!item || typeof item !== 'object') return null;
  const question = String(item.question || item.question_text || '').trim();
  let options = item.options;
  if (!Array.isArray(options) || options.length !== 4) {
    options = [item.option_a, item.option_b, item.option_c, item.option_d];
  }
  options = options.map((o) => String(o == null ? '' : o).trim());
  if (!question || options.some((o) => !o)) return null;

  let correct = String(item.correct || item.correct_answer || item.answer || '').trim().toUpperCase();
  if (LETTERS.includes(correct)) {
    // already a letter
  } else if (correct.length === 1 && LETTERS.includes(correct)) {
    correct = correct;
  } else {
    const index = options.findIndex((o) => o.toLowerCase() === correct.toLowerCase());
    correct = index === -1 ? '' : LETTERS[index];
  }
  if (!LETTERS.includes(correct)) return null;

  const difficulty = ['easy', 'medium', 'hard'].includes(String(item.difficulty || '').toLowerCase())
    ? String(item.difficulty).toLowerCase()
    : 'medium';

  return {
    question,
    options,
    correct,
    explanation: String(item.explanation || '').trim().slice(0, 900) || null,
    difficulty,
  };
}

async function generateQuiz({ material, text }) {
  if (!isConfigured()) {
    throw new AiError(
      'Quiz generation is not available yet. Maya is not configured on the server — add NVIDIA_API_KEY to the server environment and restart, then try again.',
      503,
      'AI_NOT_CONFIGURED'
    );
  }
  const content = text.replace(/\s+/g, ' ').trim().slice(0, MAX_CONTEXT_CHARS);
  const prompt = `Create a chapter quiz from the study material below.

Chapter: ${material.chapter_name || 'Untitled chapter'}
Subject: ${material.subject}
Class: ${material.class}${material.section ? ` Section ${material.section}` : ''}
Material title: ${material.title}

Requirements:
- Exactly 10 multiple-choice questions.
- Each question has 4 options (A, B, C, D) and exactly one unambiguous correct answer.
- Questions must come only from the supplied material and cover different parts of the chapter.
- No duplicate or near-duplicate questions.
- Mix of difficulty: at least 3 easy, 4 medium, up to 3 hard.
- Short, clear language suitable for a school student.
- Provide a one-sentence explanation for each answer.

Return ONLY a JSON array (no prose, no code fences) in this shape:
[{"question":"...","options":["...","...","...","..."],"correct":"A","explanation":"...","difficulty":"easy"}]

Study material:
"""
${content}
"""`;

  const raw = await complete(
    [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: prompt },
    ],
    { temperature: 0.3, maxTokens: 3200, json: true }
  );

  const parsed = parseJsonArray(raw).map(normaliseQuestion).filter(Boolean);
  const seen = new Set();
  const unique = parsed.filter((q) => {
    const key = q.question.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  if (unique.length !== 10) {
    throw new AiError(
      `The AI returned ${unique.length} usable questions instead of 10. Please generate the quiz again.`,
      502,
      'AI_BAD_QUIZ'
    );
  }
  return unique;
}

module.exports = { isConfigured, status, complete, systemPromptFor, generateQuiz, AiError, MODEL, BASE_URL, ASSISTANT_NAME };
