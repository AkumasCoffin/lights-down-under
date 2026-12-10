import { config } from './config.js';

export const turnstileEnabled = () => Boolean(config.turnstileSecret && config.turnstileSiteKey);

/** Returns true when the Turnstile token is valid (or Turnstile isn't configured). */
export async function verifyTurnstile(token, ip, log) {
  if (!turnstileEnabled()) return true;
  if (!token || typeof token !== 'string' || token.length > 2048) {
    log?.info('Turnstile: no token sent with the form');
    return false;
  }
  try {
    const body = new URLSearchParams({ secret: config.turnstileSecret, response: token, remoteip: ip });
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body,
      signal: AbortSignal.timeout(8000),
    });
    const data = await res.json();
    // invalid-input-secret means TURNSTILE_SECRET doesn't match the site key's widget.
    if (data.success !== true) log?.warn({ codes: data['error-codes'] }, 'Turnstile siteverify failed');
    return data.success === true;
  } catch (err) {
    log?.warn({ err }, 'Turnstile siteverify unreachable');
    return false;
  }
}
