const { randomBytes } = require('node:crypto');
const { mkdirSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');

const dir = join(__dirname, '..', 'secrets');
mkdirSync(dir, { recursive: true, mode: 0o700 });
if (process.platform === 'win32') {
  const { execFileSync } = require('node:child_process');
  const sid = execFileSync('whoami.exe', ['/user', '/fo', 'csv', '/nh'], { encoding: 'utf8' }).match(/S-1-[0-9-]+/)[0];
  execFileSync('icacls.exe', [dir, '/inheritance:r', '/grant:r',
    '*' + sid + ':(OI)(CI)F', '*S-1-5-18:(OI)(CI)F', '*S-1-5-32-544:(OI)(CI)F']);
} else {
  require('node:fs').chmodSync(dir, 0o700);
}
for (const key of ['db_password', 'jwt_secret', 'otp_secret', 'payment_webhook_secret', 'payment_gateway_secret', 'smtp_pass']) {
  try {
    // Compose bind-mounts individual files. The non-root server must be able to read them.
    const value = key === 'smtp_pass' ? '' : randomBytes(32).toString('hex');
    writeFileSync(join(dir, key), value, { flag: 'wx', mode: 0o644 });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
}
console.log('Existing files preserved. Configure secrets/smtp_pass and .env before starting Compose.');
