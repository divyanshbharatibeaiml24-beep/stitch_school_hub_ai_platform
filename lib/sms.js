'use strict';

/**
 * SMS delivery adapter.
 *
 * Production: set SMS_PROVIDER=twilio plus TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN
 * and TWILIO_FROM_NUMBER. Messages are delivered through Twilio's REST API over
 * HTTPS (no SDK required).
 *
 * Development: when no provider is configured the message is written to the
 * server console and to data/dev-otp.log — it is never returned over HTTP, so
 * the flow still validates a genuinely generated, hashed, expiring code.
 * With NODE_ENV=production an unconfigured gateway throws instead of silently
 * pretending delivery succeeded.
 */

const fs = require('node:fs');
const path = require('node:path');

const PROVIDER = (process.env.SMS_PROVIDER || '').toLowerCase();
const IS_PROD = process.env.NODE_ENV === 'production';

function devLog(destination, body) {
  const dir = path.join(__dirname, '..', 'data');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const line = `${new Date().toISOString()}  ${destination}  ${body}\n`;
  fs.appendFileSync(path.join(dir, 'dev-otp.log'), line, 'utf8');
  console.log(`[sms:dev] ${destination} :: ${body}`);
}

async function sendViaTwilio(destination, body) {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_FROM_NUMBER;
  if (!sid || !token || !from) {
    throw new Error('Twilio credentials are incomplete (TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER).');
  }

  const params = new URLSearchParams({ To: destination, From: from, Body: body });
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: params.toString(),
  });

  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`Twilio rejected the message (${res.status}): ${detail.slice(0, 300)}`);
  }
  const payload = await res.json();
  return { provider: 'twilio', id: payload.sid };
}

async function sendSms(destination, body) {
  if (!destination) throw new Error('A destination mobile number is required.');
  if (PROVIDER === 'twilio') return sendViaTwilio(destination, body);
  if (IS_PROD) {
    throw new Error('No SMS gateway configured. Set SMS_PROVIDER=twilio and the TWILIO_* environment variables.');
  }
  devLog(destination, body);
  return { provider: 'dev-log', id: null };
}

/** Only ever show the tail of a number to the client. */
function maskMobile(mobile) {
  const digits = String(mobile || '').replace(/\D/g, '');
  if (digits.length < 4) return '••••';
  return `••••••${digits.slice(-4)}`;
}

module.exports = { sendSms, maskMobile };
