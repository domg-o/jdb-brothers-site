'use strict';

require('dotenv').config();

const path = require('path');
const fs = require('fs');
const fsp = require('fs/promises');
const crypto = require('crypto');
const express = require('express');
const rateLimit = require('express-rate-limit');

const app = express();
const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, 'data');
const LEADS_FILE = path.join(DATA_DIR, 'leads.ndjson');
const MAIL_TO = process.env.MAIL_TO || 'jdbbrothers7@gmail.com';
const MAIL_FROM = process.env.MAIL_FROM || process.env.SMTP_USER || 'no-reply@jdbbrothers.local';

fs.mkdirSync(DATA_DIR, { recursive: true });

if (String(process.env.TRUST_PROXY) === '1') app.set('trust proxy', 1);

app.use(express.json({ limit: '16kb' }));
app.use(express.static(PUBLIC_DIR));

const RESEND_API_KEY = process.env.RESEND_API_KEY || '';
if (RESEND_API_KEY) {
  console.log('[mail] Resend API key found — emails enabled.');
} else {
  console.log('[mail] No RESEND_API_KEY set — emails disabled. Leads are still saved to data/leads.ndjson.');
}

async function sendViaResend({ to, replyTo, subject, text, html }) {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: MAIL_FROM,
      to: [to],
      reply_to: replyTo || undefined,
      subject,
      text,
      html,
    }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Resend API error ${res.status}: ${body}`);
  }
  return res.json();
}

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

function validate(body) {
  const errors = {};
  const name = (body.name || '').trim();
  const email = (body.email || '').trim();
  const goal = (body.goal || '').trim();

  if (!name) errors.name = 'Please enter your name.';
  else if (name.length > 120) errors.name = 'That name is too long.';

  if (!email) errors.email = 'Please enter your email.';
  else if (!EMAIL_RE.test(email) || email.length > 200) errors.email = 'Please enter a valid email.';

  if (goal.length > 4000) errors.goal = 'Please shorten your message a little.';

  return { ok: Object.keys(errors).length === 0, errors, data: { name, email, goal } };
}

async function saveLead(lead) {
  await fsp.appendFile(LEADS_FILE, JSON.stringify(lead) + '\n', 'utf8');
}

async function sendEmails(lead) {
  if (!RESEND_API_KEY) return;
  const safe = {
    name: escapeHtml(lead.name),
    email: escapeHtml(lead.email),
    goal: escapeHtml(lead.goal || '—'),
  };

  const notify = sendViaResend({
    to: MAIL_TO,
    replyTo: lead.email,
    subject: `New enquiry: ${lead.name}`,
    text:
      `New enquiry from the website\n\n` +
      `Name: ${lead.name}\nEmail: ${lead.email}\n\n` +
      `About their business:\n${lead.goal || '(not provided)'}\n\n` +
      `Received: ${lead.receivedAt}\nReply directly to this email to reach them.`,
    html:
      `<h2 style="font-family:system-ui,sans-serif">New enquiry from the website</h2>` +
      `<p style="font-family:system-ui,sans-serif"><strong>Name:</strong> ${safe.name}<br>` +
      `<strong>Email:</strong> <a href="mailto:${safe.email}">${safe.email}</a></p>` +
      `<p style="font-family:system-ui,sans-serif"><strong>About their business:</strong><br>${safe.goal.replace(/\n/g, '<br>')}</p>` +
      `<p style="font-family:system-ui,sans-serif;color:#666;font-size:13px">Received ${lead.receivedAt}. Just hit reply to respond to them directly.</p>`,
  });

  const reply = sendViaResend({
    to: lead.email,
    subject: 'Thanks for your enquiry — JDB Brothers',
    text:
      `Hi ${lead.name},\n\n` +
      `Thanks for reaching out to JDB Brothers — we've got your details and we'll be in touch ` +
      `within 1 working day to set up your free chat.\n\n` +
      `In the meantime you can see more of our work on Instagram: https://www.instagram.com/marketingjdb\n\n` +
      `Speak soon,\nThe JDB Brothers team`,
    html:
      `<div style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.6;color:#0E0E14">` +
      `<p>Hi ${safe.name},</p>` +
      `<p>Thanks for reaching out to <strong>JDB Brothers</strong> — we've got your details and we'll ` +
      `be in touch within <strong>1 working day</strong> to set up your free chat.</p>` +
      `<p>In the meantime, you can see more of our work on ` +
      `<a href="https://www.instagram.com/marketingjdb">Instagram&nbsp;@marketingjdb</a>.</p>` +
      `<p>Speak soon,<br>The JDB Brothers team</p></div>`,
  });

  const results = await Promise.allSettled([notify, reply]);
  results.forEach((r, i) => {
    if (r.status === 'rejected') {
      console.error(`[mail] ${i === 0 ? 'notification' : 'auto-reply'} failed:`, r.reason && r.reason.message);
    }
  });
}

const enquiryLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: 'Too many submissions. Please try again later.' },
});

app.get('/api/health', (_req, res) => res.json({ ok: true, time: new Date().toISOString() }));

app.post('/api/enquiry', enquiryLimiter, async (req, res) => {
  const body = req.body || {};

  if ((body.website || '').trim() !== '') {
    console.warn('[spam] honeypot triggered — dropped submission');
    return res.json({ ok: true });
  }

  const { ok, errors, data } = validate(body);
  if (!ok) return res.status(400).json({ ok: false, error: 'Please check the form.', fields: errors });

  const lead = {
    id: crypto.randomUUID(),
    receivedAt: new Date().toISOString(),
    ...data,
    ip: req.ip,
    userAgent: req.get('user-agent') || '',
  };

  try {
    await saveLead(lead);
    console.log(`[lead] saved ${lead.id} — ${lead.name} <${lead.email}>`);
  } catch (err) {
    console.error('[lead] failed to save:', err.message);
    return res.status(500).json({ ok: false, error: 'Could not save your enquiry. Please try again.' });
  }

  sendEmails(lead).catch((err) => console.error('[mail] unexpected error:', err.message));

  return res.json({ ok: true });
});

app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

app.listen(PORT, () => {
  console.log(`JDB Brothers site running on http://localhost:${PORT}`);
});