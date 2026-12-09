// pm2 process file.  Start/reload with:  pm2 startOrReload ecosystem.config.cjs --update-env && pm2 save
//
// When pm2 runs as root, the app itself runs as the unprivileged "ldu" user (uid/gid below),
// so a bug in the app can't touch the rest of the server.
const fs = require('node:fs');
const path = require('node:path');

// The installer puts a private Node in /opt/ldu/node when the server's own Node is too old.
// Prefer LDU_NODE, then that private Node; otherwise pm2 uses whatever Node it runs on.
const privateNode = path.resolve(__dirname, '../node/bin/node');
const interpreter = process.env.LDU_NODE || (fs.existsSync(privateNode) ? privateNode : undefined);

const user = process.env.LDU_USER || 'ldu';
const runAsUser = typeof process.getuid === 'function' && process.getuid() === 0;
if (!runAsUser) {
  const me = require('node:os').userInfo().username;
  if (me !== user) console.warn(`[ldu] pm2 isn't running as root, so the app will run as "${me}", not "${user}", and may not be able to read .env or data/.`);
}

module.exports = {
  apps: [
    {
      name: 'ldu',
      script: 'server/index.js',
      cwd: __dirname,
      node_args: '--disable-warning=ExperimentalWarning',
      ...(interpreter ? { interpreter } : {}),
      ...(runAsUser ? { uid: user, gid: user } : {}),
      env: {
        NODE_ENV: 'production',
        HOME: path.resolve(__dirname, '..'),
      },
      autorestart: true,
      max_memory_restart: '1G', // photo processing can briefly use a few hundred MB
      restart_delay: 3000,
      kill_timeout: 5000,
      time: true,
    },
  ],
};
