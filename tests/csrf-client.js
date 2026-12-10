'use strict';

/**
 * Verifies the browser client obtains a CSRF token before its first
 * state-changing request (the "security token expired" login failure).
 */

const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');

(async () => {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', {
    url: 'http://localhost:3000/portal/login.html',
    runScripts: 'outside-only',
  });
  const { window } = dom;
  const calls = [];

  window.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), method: options.method || 'GET', headers: options.headers || {} });
    if (String(url) === '/api/auth/csrf') {
      window.document.cookie = 'sh_csrf=fresh-token-value';
      return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ token: 'fresh-token-value' }) };
    }
    return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ ok: true }) };
  };

  window.eval(fs.readFileSync(path.join(ROOT, 'portal/assets/api.js'), 'utf8'));

  await window.SH.post('/api/auth/login', { role: 'student', identifier: 'x', password: 'y' });

  const csrfCall = calls.find((c) => c.url === '/api/auth/csrf');
  const postCall = calls.find((c) => c.url === '/api/auth/login');
  const header = postCall && (postCall.headers['x-csrf-token'] || postCall.headers['X-CSRF-Token']);

  const checks = [
    ['a CSRF token is requested before the POST', Boolean(csrfCall)],
    ['the POST is sent', Boolean(postCall)],
    ['the POST carries the fetched token', header === 'fresh-token-value'],
    ['the token request happens first', calls[0] && calls[0].url === '/api/auth/csrf'],
  ];

  let failed = 0;
  checks.forEach(([name, ok]) => {
    if (ok) console.log(`  ✓ ${name}`);
    else { failed += 1; console.log(`  ✗ ${name}`); }
  });

  // An existing token must not trigger an extra round trip.
  calls.length = 0;
  window.document.cookie = 'sh_csrf=existing-token';
  await window.SH.patch('/api/me', { mobile: '1234567890' });
  const extra = calls.some((c) => c.url === '/api/auth/csrf');
  if (!extra) console.log('  ✓ an existing token skips the extra request');
  else { failed += 1; console.log('  ✗ an existing token triggers an unnecessary request'); }

  console.log(failed ? `\n${failed} CSRF client check(s) failed` : '\nCSRF client checks passed');
  if (failed) process.exitCode = 1;
})();
