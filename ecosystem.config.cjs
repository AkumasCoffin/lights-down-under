// pm2 process file.  Start/reload with:  pm2 startOrReload ecosystem.config.cjs --update-env && pm2 save
//
// When pm2 runs as root, the app itself runs as the unprivileged "ldu" user (uid/gid below),
// so a bug in the app can't touch the rest of the server.
const path = require('node:path');

const user = process.env.LDU_USER || 'ldu';
const runAsUser = process.getuid?.() === 0;

module.exports = {
  apps: [
    {
      name: 'ldu',
      script: 'server/index.js',
      cwd: __dirname,
      node_args: '--disable-warning=ExperimentalWarning',
      ...(runAsUser ? { uid: user, gid: user } : {}),
      env: {
        NODE_ENV: 'production',
        HOME: path.resolve(__dirname, '..'),
      },
      autorestart: true,
      max_memory_restart: '400M',
      restart_delay: 3000,
      kill_timeout: 5000,
      time: true,
    },
  ],
};
