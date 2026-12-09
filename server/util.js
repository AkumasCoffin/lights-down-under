import { config } from './config.js';

/** The visitor's IP. Behind cloudflared every request arrives from localhost, so use Cloudflare's header. */
export function clientIp(request) {
  if (config.trustCloudflare) {
    const cf = request.headers['cf-connecting-ip'];
    if (typeof cf === 'string' && cf.length < 64) return cf;
  }
  return request.ip;
}
