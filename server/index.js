import { buildApp } from './app.js';
import { config } from './config.js';
import { db } from './db.js';

// IP_HASH_SALT also signs owners' edit links, so a known default would let anyone forge them.
if (config.isProd && (config.ipHashSalt === 'dev-only-salt' || config.ipHashSalt.length < 16)) {
  console.error([
    'IP_HASH_SALT is missing or too short. Generate one with:',
    `  node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`,
    'and put it in .env. Changing it later breaks existing edit links.',
  ].join('\n'));
  process.exit(1);
}

const app = await buildApp();
if (config.isProd && !(config.turnstileSiteKey && config.turnstileSecret)) {
  app.log.warn('Turnstile is off (TURNSTILE_SITE_KEY and TURNSTILE_SECRET must both be set), so the add form has no spam check.');
}
const users = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
if (!users) {
  app.log.warn('No admin accounts yet. Create one with: npm run user -- add you@example.com --owner');
}

await app.listen({ host: config.host, port: config.port });

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    await app.close();
    db.close();
    process.exit(0);
  });
}
