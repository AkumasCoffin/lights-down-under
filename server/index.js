import { buildApp } from './app.js';
import { config } from './config.js';
import { db } from './db.js';

const app = await buildApp();

if (config.isProd && config.ipHashSalt === 'dev-only-salt') {
  app.log.warn('IP_HASH_SALT is not set. Set it in .env before going live.');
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
