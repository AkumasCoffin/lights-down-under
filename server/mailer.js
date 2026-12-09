// Sends owners their edit link. Any SMTP provider works (Resend, Brevo, Amazon SES, Postmark,
// Mailgun, Gmail...). Configure with SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS and MAIL_FROM.
import nodemailer from 'nodemailer';
import { config } from './config.js';

const { smtp } = config;
const configured = Boolean(smtp.host && smtp.from);

let transport = null;
/** For tests: swap in a fake transport. */
export function setTransport(t) { transport = t; }
export const canEmail = () => configured || transport !== null;

function getTransport() {
  if (!transport) {
    transport = nodemailer.createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.secure,
      auth: smtp.user ? { user: smtp.user, pass: smtp.pass } : undefined,
    });
  }
  return transport;
}

export async function sendMail({ to, subject, text, html }) {
  if (!canEmail()) throw new Error('Email isn’t set up (SMTP_HOST, MAIL_FROM).');
  await getTransport().sendMail({ from: smtp.from || 'Lights Down Under <test@example.com>', to, subject, text, html });
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Plain, readable email with one button. */
export function simpleEmail({ heading, paragraphs, button, footer }) {
  const text = [heading, '', ...paragraphs, '', `${button.label}: ${button.url}`, '', footer].join('\n');
  const html = `<!doctype html><html><body style="margin:0;background:#0f2230;padding:24px 12px;font-family:system-ui,-apple-system,'Segoe UI',sans-serif;color:#fff4dd">
<div style="max-width:520px;margin:0 auto;background:#15303f;border-radius:16px;padding:28px">
<p style="margin:0 0 6px;font-size:13px;color:#b9c7bf">Lights Down Under</p>
<h1 style="margin:0 0 16px;font-size:22px;line-height:1.25">${esc(heading)}</h1>
${paragraphs.map((p) => `<p style="margin:0 0 14px;font-size:16px;line-height:1.5;color:#fff4dd">${esc(p)}</p>`).join('\n')}
<p style="margin:22px 0"><a href="${esc(button.url)}" style="display:inline-block;background:#ffb547;color:#1b1405;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:12px">${esc(button.label)}</a></p>
<p style="margin:0;font-size:13px;line-height:1.5;color:#8aa096">${esc(footer)}</p>
</div></body></html>`;
  return { text, html };
}
