'use strict';

/**
 * Transactional email adapter (teacher verification codes).
 *
 * Configure SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS and MAIL_FROM to send
 * real mail. Without configuration the message is written to the server console
 * and data/dev-mail.log only — it is never exposed over HTTP.
 */

const fs = require('node:fs');
const path = require('node:path');
const nodemailer = require('nodemailer');

const IS_PROD = process.env.NODE_ENV === 'production';

function transporter() {
  if (!process.env.SMTP_HOST) return null;
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT) || 587,
    secure: String(process.env.SMTP_SECURE || '') === 'true',
    auth: process.env.SMTP_USER
      ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
      : undefined,
  });
}

async function sendMail(to, subject, text) {
  const tx = transporter();
  if (tx) {
    await tx.sendMail({ from: process.env.MAIL_FROM || 'no-reply@oakridge.edu', to, subject, text });
    return { provider: 'smtp' };
  }
  if (IS_PROD) {
    throw new Error('No mail transport configured. Set SMTP_HOST and MAIL_FROM.');
  }
  const dir = path.join(__dirname, '..', 'data');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.appendFileSync(path.join(dir, 'dev-mail.log'), `${new Date().toISOString()}  ${to}  ${subject}\n${text}\n\n`, 'utf8');
  console.log(`[mail:dev] ${to} :: ${subject}\n${text}`);
  return { provider: 'dev-log' };
}

module.exports = { sendMail };
