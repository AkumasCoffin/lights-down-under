import { config } from './config.js';

const bare = (addr) => String(addr || '').replace(/^::ffff:/, '');
let warned = false;

/**
 * The visitor's IP. Requests arrive from cloudflared, so the real IP is in CF-Connecting-IP,
 * but only when the request comes from a trusted cloudflared address (TRUSTED_PROXIES).
 */
export function clientIp(request) {
  const remote = bare(request.socket?.remoteAddress || request.ip);
  const cf = request.headers['cf-connecting-ip'];
  if (config.trustCloudflare && typeof cf === 'string' && cf.length < 64) {
    if (config.trustedProxies.has(remote)) return cf;
    if (!warned) {
      warned = true;
      request.log.warn(`Ignoring CF-Connecting-IP from ${remote}: not in TRUSTED_PROXIES. If cloudflared runs on that machine, add it to TRUSTED_PROXIES in .env, or every visitor shares one rate limit.`);
    }
  }
  return remote;
}
