const { execFileSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const email = (process.argv[2] || '').trim().toLowerCase();
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error('Usage: node scripts/bootstrap-admin.cjs owner@example.com');
  process.exit(1);
}

const root = join(__dirname, '..');
function compose(args, input) {
  return execFileSync('docker', ['compose', ...args], {
    cwd: root,
    encoding: 'utf8',
    input,
    stdio: ['pipe', 'pipe', 'inherit'],
  });
}

const sql = readFileSync(join(root, 'infra/postgres/bootstrap-admin.sql'), 'utf8');
const running = compose(['ps', '--services', '--status', 'running']).trim().split(/\s+/);
if (!['server', 'postgres'].every(name => running.includes(name))) {
  console.error('Start the Compose stack before provisioning the first administrator.');
  process.exit(1);
}
const services = ['nginx', 'server'].filter(name => running.includes(name));
try {
  compose(['stop', ...services]);
  // Pass the address as a positional argument. Never interpolate it into SQL or shell code.
  const result = compose(['exec', '-T', 'postgres', 'sh', '-c',
    'exec psql -X -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v "email=$1"', 'bootstrap', email], sql);
  if (!result.includes('COMMIT')) throw new Error('Promotion did not commit');
  console.log('Administrator created. Sign in again with a new OTP.');
} catch {
  console.error('Could not confirm promotion. Check the database message above.');
  process.exitCode = 1;
} finally {
  compose(['up', '-d', '--no-build', '--no-deps', '--wait', ...services]);
}
