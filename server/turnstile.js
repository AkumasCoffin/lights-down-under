import { config } from './config.js';

export const turnstileEnabled = () => Boolean(config.turnstileSecret && config.turnstileSiteKey);

/** Returns true when the Turnstile token is valid (or Turnstile isn't configured). */
export async function verifyTurnstile(token, ip) {
  if (!turnstileEnabled()) return true;
  if (!token || typeof token !== 'string' || token.length > 2048) return false;
  try {
    const body = new URLSearchParams({ secret: config.turnstileSecret, response: token, remoteip: ip });
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body,
      signal: AbortSignal.timeout(8000),
    });
    const data = await res.json();
    return data.success === true;
  } catch {
    return false;
  }
}
