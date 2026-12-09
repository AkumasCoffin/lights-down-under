import { config } from './config.js';

const bare = (addr) => String(addr || '').replace(/^::ffff:/, '');
let warned = false;

/**
 * The visitor's IP. Requests arrive from cloudflared, so the real IP is in CF-Connecting-IP,
 * but only when the request comes from a trusted cloudflared address (TRUSTED_PROXIES).
 */
/**
 * The key for rate limits and vote/view counting. IPv6 homes get a whole /64 (billions of
 * addresses), so one person could rotate through them; collapse IPv6 to its /64 prefix.
 */
export function clientKey(request) {
  return ipKey(clientIp(request));
}

export function ipKey(ip) {
  if (!ip.includes(':')) return ip;
  const [head, tail = ''] = ip.toLowerCase().split('%')[0].split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups = ip.includes('::') ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right] : left;
  return `${groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '')).join(':')}::/64`;
}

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
