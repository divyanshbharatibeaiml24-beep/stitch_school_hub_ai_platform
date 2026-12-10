'use strict';

/**
 * Boots the app on a throwaway database, runs the mandatory end-to-end cases
 * and the UI render smoke checks, then shuts the server down.
 *
 *   npm test
 */

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const PORT = process.env.TEST_PORT || '3101';
const AI_STUB_PORT = Number(process.env.AI_STUB_PORT || 3199);
const DB_FILE = 'data/test.db';
const BASE = `http://localhost:${PORT}`;

/* A local stand-in for NVIDIA Nemotron so the AI paths are exercised for real
   (quiz JSON parsing, validation, conversation history) without a live key. */
const STUB_QUESTIONS = Array.from({ length: 10 }, (_, i) => ({
  question: `Photosynthesis question ${i + 1}: which factor affects the rate of photosynthesis?`,
  options: [`Factor option A${i}`, `Factor option B${i}`, `Factor option C${i}`, `Factor option D${i}`],
  correct: 'ABCD'[i % 4],
  explanation: `Explanation ${i + 1} about limiting factors.`,
  difficulty: ['easy', 'medium', 'hard'][i % 3],
}));

function startAiStub() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => { body += chunk; });
      req.on('end', () => {
        let prompt = '';
        try {
          const payload = JSON.parse(body || '{}');
          const messages = payload.messages || [];
          prompt = String((messages[messages.length - 1] || {}).content || '');
        } catch (_) { /* ignore */ }
        const content = /Create a chapter quiz/i.test(prompt)
          ? JSON.stringify(STUB_QUESTIONS)
          : 'Photosynthesis converts light energy into chemical energy. The light reactions split water and release oxygen; the Calvin cycle fixes carbon dioxide into glucose.';
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content } }] }));
      });
    });
    server.listen(AI_STUB_PORT, '127.0.0.1', () => resolve(server));
  });
}

function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd: ROOT, stdio: 'inherit', ...opts });
    child.on('error', reject);
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} exited with ${code}`))));
  });
}

async function waitForServer(timeoutMs = 20000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(`${BASE}/api/auth/session`);
      if (res.ok) return true;
    } catch (_) { /* not up yet */ }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return false;
}

(async () => {
  for (const suffix of ['', '-wal', '-shm']) {
    const file = path.join(ROOT, `${DB_FILE}${suffix}`);
    if (fs.existsSync(file)) fs.unlinkSync(file);
  }
  for (const log of ['dev-otp.log', 'dev-mail.log']) {
    const file = path.join(ROOT, 'data', log);
    if (fs.existsSync(file)) fs.unlinkSync(file);
  }

  const aiStub = await startAiStub();
  const server = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: {
      ...process.env,
      PORT,
      DB_FILE,
      NODE_ENV: 'test',
      NVIDIA_API_KEY: 'test-nvidia-key-never-exposed',
      NVIDIA_API_BASE: `http://127.0.0.1:${AI_STUB_PORT}/v1`,
      NVIDIA_BASE_URL: `http://127.0.0.1:${AI_STUB_PORT}/v1`,
      NVIDIA_MODEL: 'nvidia/test-nemotron',
      // Test-only authorized administrator: signs in via the Teacher login
      // category and is promoted by the backend (teachers.is_admin + admins row).
      ADMIN_EMAIL: 'admin.test@oakridge.edu',
      ADMIN_PASSWORD: 'TestAdmin@12345',
      ADMIN_NAME: 'Test Administrator',
      ADMIN_TEACHER_ID: 'ADM-001',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stdout.on('data', (chunk) => process.stdout.write(`  [server] ${chunk}`));
  server.stderr.on('data', (chunk) => process.stderr.write(`  [server] ${chunk}`));

  const stop = () => {
    try { server.kill(); } catch (_) { /* already gone */ }
    try { aiStub.close(); } catch (_) { /* already closed */ }
  };
  process.on('exit', stop);

  try {
    if (!(await waitForServer())) throw new Error('server did not become ready');
    console.log(`\nServer ready on ${BASE} (${DB_FILE})\n`);
    await run(process.execPath, ['tests/e2e.js', BASE]);
    console.log('');
    await run(process.execPath, ['tests/ui-smoke.js']);
    console.log('');
    await run(process.execPath, ['tests/csrf-client.js']);
    console.log('');
    await run(process.execPath, ['tests/learning.js', BASE]);
    console.log('');
    await run(process.execPath, ['tests/admin-maya.js', BASE]);
  } finally {
    stop();
  }
})().catch((error) => {
  console.error(`\nTest run failed: ${error.message}`);
  process.exitCode = 1;
});
