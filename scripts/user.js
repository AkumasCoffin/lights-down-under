// Manage admin accounts from the server's terminal.
//
//   npm run user -- add you@example.com --owner     create an owner (can manage users)
//   npm run user -- add mod@example.com             create a moderator
//   npm run user -- reset you@example.com           set a new password
//   npm run user -- remove mod@example.com          delete an account
//   npm run user -- list
import readline from 'node:readline';
import { db } from '../server/db.js';
import { hashPassword, validatePassword } from '../server/auth.js';

const [command, email, ...flags] = process.argv.slice(2);

function promptHidden(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (s) => { if (s.includes(question)) rl.output.write(s); };
    rl.question(question, (answer) => { rl.close(); process.stdout.write('\n'); resolve(answer); });
  });
}

async function askPassword() {
  if (process.env.LDU_PASSWORD) {
    const problem = validatePassword(process.env.LDU_PASSWORD);
    if (problem) fail(`LDU_PASSWORD: ${problem}`);
    return process.env.LDU_PASSWORD;
  }
  for (;;) {
    const pw = await promptHidden('Password: ');
    const problem = validatePassword(pw);
    if (problem) { console.log(problem); continue; }
    const again = await promptHidden('Repeat password: ');
    if (pw === again) return pw;
    console.log('Passwords don’t match. Try again.');
  }
}

function fail(message) {
  console.error(message);
  process.exit(1);
}

switch (command) {
  case 'add': {
    if (!email) fail('Usage: npm run user -- add <email> [--owner]');
    if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) fail(`${email} already has an account. Use "reset" to change the password.`);
    const role = flags.includes('--owner') ? 'owner' : 'moderator';
    const hash = await hashPassword(await askPassword());
    db.prepare('INSERT INTO users (email, password_hash, role, created_at) VALUES (?, ?, ?, ?)').run(email, hash, role, Date.now());
    console.log(`Created ${role} ${email}.`);
    break;
  }
  case 'reset': {
    if (!email) fail('Usage: npm run user -- reset <email>');
    const user = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (!user) fail(`No account for ${email}.`);
    const hash = await hashPassword(await askPassword());
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, user.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
    console.log(`Password updated for ${email}. Existing sessions were signed out.`);
    break;
  }
  case 'remove': {
    if (!email) fail('Usage: npm run user -- remove <email>');
    const { changes } = db.prepare('DELETE FROM users WHERE email = ?').run(email);
    console.log(changes ? `Removed ${email}.` : `No account for ${email}.`);
    break;
  }
  case 'list': {
    const rows = db.prepare('SELECT email, role, last_login_at FROM users ORDER BY created_at').all();
    if (!rows.length) console.log('No accounts yet.');
    for (const r of rows) {
      console.log(`${r.role.padEnd(9)} ${r.email}  last login: ${r.last_login_at ? new Date(r.last_login_at).toLocaleString() : 'never'}`);
    }
    break;
  }
  default:
    fail('Commands: add <email> [--owner] | reset <email> | remove <email> | list');
}
db.close();
