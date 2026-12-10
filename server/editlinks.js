// Private edit links for display owners: no accounts, just a link emailed to them.
//
// The link carries HMAC(salt, id + nonce). Only the nonce is stored, so a copy of the database
// alone can't be turned into working links; changing the nonce revokes every old link.
// The token sits after '#' in the URL, so browsers never send it to the server, Cloudflare's
// logs or other sites as a referrer. The edit page reads it and sends it in a header.
import crypto from 'node:crypto';
import { db } from './db.js';
import { config } from './config.js';
import { sendMail, simpleEmail } from './mailer.js';

export const EMAIL_RE = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[a-z]{2,}$/i;

export const newNonce = () => crypto.randomBytes(12).toString('hex');

export function editToken(row) {
  return crypto.createHmac('sha256', config.ipHashSalt).update(`edit:${row.id}:${row.edit_nonce}`).digest('base64url').slice(0, 32);
}

export const editUrl = (row) => `${config.publicUrl}/edit/#d=${row.id}&t=${editToken(row)}`;

/** The display row if the token is valid for it, else null. */
export function rowForToken(id, token) {
  if (!Number.isInteger(id) || typeof token !== 'string' || token.length !== 32) return null;
  const row = db.prepare('SELECT * FROM displays WHERE id = ?').get(id);
  if (!row?.edit_nonce) return null;
  const expected = Buffer.from(editToken(row));
  const given = Buffer.from(token);
  return given.length === expected.length && crypto.timingSafeEqual(given, expected) ? row : null;
}

const MESSAGES = {
  submitted: (row) => ({
    subject: `Your display "${row.title}" is waiting for review`,
    heading: 'Thanks for adding your lights',
    paragraphs: [
      `"${row.title}" is in the queue. A moderator checks every display before it appears on the map, and we'll email you when it's live.`,
      'Keep this email: the button below lets you change your hours, dates, photo and details any time, or take the display down.',
    ],
  }),
  approved: (row) => ({
    subject: `"${row.title}" is on the map`,
    heading: 'Your lights are on the map',
    paragraphs: [
      `"${row.title}" has been approved and people can now find it on Lights Down Under.`,
      `Share it: ${config.publicUrl}/?d=${row.id}`,
      'Need to change your hours, dates or photo? Use the button below.',
    ],
  }),
  requested: (row) => ({
    subject: `Edit link for "${row.title}"`,
    heading: 'Here’s your edit link',
    paragraphs: [
      `You asked us to email the edit link for "${row.title}". Keep this email: the button below lets you change your hours, dates, photo and details any time, or take the display down.`,
      'If that wasn’t you, you can ignore this email.',
    ],
  }),
  resend: (row) => ({
    subject: `Edit link for "${row.title}"`,
    heading: 'Here’s your edit link',
    paragraphs: [`Someone asked for the edit link for "${row.title}". If that wasn't you, you can ignore this email.`],
  }),
};

export async function sendEditLink(row, kind) {
  const m = MESSAGES[kind](row);
  const { text, html } = simpleEmail({
    heading: m.heading,
    paragraphs: m.paragraphs,
    button: { label: 'Edit your display', url: editUrl(row) },
    footer: 'Anyone with this link can edit the display, so don’t forward this email. You got it because this address was given when the display was added to Lights Down Under.',
  });
  await sendMail({ to: row.owner_email, subject: m.subject, text, html });
}

/** Fire-and-forget version for use inside requests: email trouble shouldn't fail the request. */
export function sendEditLinkQuietly(row, kind, log) {
  if (!row?.owner_email) return;
  sendEditLink(row, kind).catch((err) => log?.warn({ err, displayId: row.id }, `couldn't send ${kind} email`));
}
