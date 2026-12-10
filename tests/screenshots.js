'use strict';

/**
 * Drives real Chrome over the DevTools protocol: signs in through the same
 * fetch + CSRF path the UI uses, opens each dashboard and saves a screenshot.
 * Requires Chrome started with --remote-debugging-port=9222.
 *
 *   node tests/screenshots.js [debugPort] [outDir]
 */

const fs = require('node:fs');
const path = require('node:path');

const PORT = process.argv[2] || '9222';
const OUT = process.argv[3] || path.join(__dirname, '..', 'screenshots');
const APP = 'http://localhost:3000';

// Authorized admin signs in through Teacher login; credentials from env.
const ROLES = [
  ['student', 'student', 'OAK-2026-0001', 'Student@12345', '/portal/student/dashboard.html'],
  ['teacher', 'teacher', 'T-1001', 'Teacher@12345', '/portal/teacher/dashboard.html'],
  ['admin', 'teacher', process.env.ADMIN_EMAIL || 'admin.test@oakridge.edu', process.env.ADMIN_PASSWORD || 'TestAdmin@12345', '/portal/admin/dashboard.html'],
];

async function targets() {
  const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
  return res.json();
}

class Session {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      }
    });
  }

  send(method, params = {}) {
    this.id += 1;
    const id = this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description || 'evaluation failed');
    }
    return result.result.value;
  }

  async goto(url, settleMs = 2600) {
    await this.send('Page.navigate', { url });
    await new Promise((resolve) => setTimeout(resolve, settleMs));
  }

  async shot(file) {
    const { data } = await this.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(file, Buffer.from(data, 'base64'));
  }
}

(async () => {
  if (!fs.existsSync(OUT)) fs.mkdirSync(OUT, { recursive: true });
  const list = await targets();
  const target = list.find((t) => t.type === 'page');
  if (!target) throw new Error('no Chrome page target found');

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  const cdp = new Session(ws);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Network.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 430, height: 932, deviceScaleFactor: 1, mobile: true,
  });

  const results = [];
  for (const [label, role, identifier, password, dashboard] of ROLES) {
    // Clear the (HttpOnly) session cookie through the browser, not JS.
    await cdp.send('Network.clearBrowserCookies');
    await cdp.goto(`${APP}/portal/login.html`, 2000);

    const login = await cdp.evaluate(`(async () => {
      await fetch('/api/auth/csrf', { credentials: 'same-origin' });
      const token = (document.cookie.match(/sh_csrf=([^;]+)/) || [])[1];
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'x-csrf-token': decodeURIComponent(token || '') },
        body: JSON.stringify(${JSON.stringify({ role, identifier, password })}),
      });
      return JSON.stringify({ status: res.status, body: await res.json() });
    })()`);
    const parsed = JSON.parse(login);
    results.push([label, 'login', parsed.status]);
    if (parsed.status !== 200) {
      console.log(`  ✗ ${label} login failed: ${JSON.stringify(parsed.body)}`);
      continue;
    }

    await cdp.goto(APP + dashboard, 3200);
    const info = await cdp.evaluate(`JSON.stringify({
      title: document.title,
      dock: document.querySelectorAll('.sh-dock-item').length,
      cards: document.querySelectorAll('.sh-card').length,
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      width: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      text: document.body.innerText.slice(0, 120).replace(/\\s+/g, ' '),
    })`);
    const parsedInfo = JSON.parse(info);
    await cdp.shot(path.join(OUT, `${label}-dashboard.png`));
    results.push([label, 'dashboard', parsedInfo.dock, parsedInfo.overflow]);
    console.log(`  ${parsedInfo.overflow ? '⚠' : '✓'} ${label}: dock=${parsedInfo.dock} cards=${parsedInfo.cards} viewport=${parsedInfo.width} scrollWidth=${parsedInfo.scrollWidth} — ${parsedInfo.text}`);
  }

  // Login screen shot for comparison.
  await cdp.send('Network.clearBrowserCookies');
  await cdp.goto(`${APP}/portal/login.html`, 2600);
  await cdp.shot(path.join(OUT, 'login.png'));

  const overflow = results.filter((r) => r[1] === 'dashboard' && r[3]);
  console.log(`\nScreenshots written to ${OUT}`);
  if (overflow.length) {
    console.log('Horizontal overflow detected on:', overflow.map((r) => r[0]).join(', '));
    process.exitCode = 1;
  }
})().catch((error) => {
  console.error('Screenshot run failed:', error.message);
  process.exit(1);
});
