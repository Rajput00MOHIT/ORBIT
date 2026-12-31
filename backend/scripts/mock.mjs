// Local integration sandbox. Deliberately do not load .env or any production connections.
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

if (process.env.NODE_ENV === 'production') throw Error('Mock API is development only');
const host = process.env.ORBIT_MOCK_HOST || '127.0.0.1';
if (!['127.0.0.1', '0.0.0.0'].includes(host)) throw Error('Invalid mock host');
const scenario = process.env.ORBIT_SCENARIO || 'normal';
if (!['normal', 'empty', 'slow', 'stock-error'].includes(scenario)) throw Error('Unknown scenario');
process.chdir(fileURLToPath(new URL('../', import.meta.url)));
for (const key of Object.keys(process.env)) {
  if (
    !/^(PATH|HOME|LANG|USER|TMP|TMPDIR|TEMP|SYSTEMROOT|WINDIR|USERPROFILE|APPDATA|LOCALAPPDATA|PATHEXT|COMSPEC|SHELL)$/i.test(
      key,
    )
  )
    delete process.env[key];
}

const { default: EmbeddedPostgres } = await import('embedded-postgres');
const { default: pg } = await import('pg');
const dir = await mkdtemp(join(tmpdir(), 'orbit-local-'));
const password = randomBytes(24).toString('hex');
const port = 55483;
const db = new EmbeddedPostgres({
  databaseDir: join(dir, 'data'),
  port,
  user: 'orbit',
  password,
  persistent: false,
  initdbFlags: ['--no-locale', '-E', 'UTF8'],
  postgresFlags: ['-h', '127.0.0.1', '-c', 'unix_socket_directories='],
  onLog: () => {},
});
Object.assign(process.env, {
  NODE_ENV: 'test',
  API_HOST: host,
  API_PORT: '4100',
  LOG_LEVEL: 'error',
  DATABASE_URL: 'postgresql://orbit:' + password + '@127.0.0.1:' + port + '/postgres',
  JWT_SECRET: randomBytes(32).toString('hex'),
  OTP_PROVIDER: 'dev',
  ORBIT_LOCAL_MOCK: '1',
  DEV_SEED_PASSWORD: randomBytes(10).toString('hex'),
});
let app,
  pool,
  started = false,
  closing = false;
async function close() {
  if (closing) return;
  closing = true;
  try {
    await app?.close();
  } finally {
    if (pool) await pool.end();
    if (started) await db.stop();
    await rm(dir, { recursive: true, force: true });
  }
}
try {
  await db.initialise();
  await db.start();
  started = true;
  for (const step of ['migrate', 'seed'])
    execFileSync(process.execPath, ['--import', 'tsx', 'src/db/' + step + '.ts'], {
      stdio: ['ignore', 'ignore', 'inherit'],
    });
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query('UPDATE inventory_balances SET expiry_date = CURRENT_DATE + 30');
    if (scenario === 'empty')
      await client.query('UPDATE store_product_listings SET is_listed = false');
  } finally {
    await client.end();
  }
  const { buildApp } = await import('../src/app.ts');
  const { loadConfig } = await import('../src/config/env.ts');
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  pool.on('error', (err) => {
    if (!closing) console.error('Mock pool error', err.message);
  });
  app = await buildApp({ config: loadConfig(), pool });
  app.addHook('onRequest', async (req, reply) => {
    reply.header('x-orbit-mode', 'mock');
    if (scenario === 'slow') await new Promise((resolve) => setTimeout(resolve, 1200));
    if (req.url.startsWith('/api/v1/buyer/geo/')) {
      const pin = {
        displayName: 'Indiranagar, Bengaluru 560038',
        lat: 12.9784,
        lng: 77.6408,
        postcode: '560038',
      };
      return reply.send({
        success: true,
        data: req.url.includes('/search')
          ? /indiranagar|bengaluru|560038/i.test(req.url)
            ? [pin]
            : []
          : pin,
      });
    }
    if (scenario === 'stock-error' && req.url.startsWith('/api/v1/seller/inventory'))
      return reply
        .code(503)
        .send({
          success: false,
          error: { code: 'UNAVAILABLE', message: 'Inventory unavailable. Pull to retry.' },
        });
  });
  app.get('/__orbit/mock', async () => ({ mode: 'mock', scenario }));
  await app.listen({ host, port: 4100 });
  console.log('ORBIT MOCK ONLY • ' + host + ':4100 • ' + scenario + ' • stop to reset');
  if (process.argv.includes('--check')) {
    const { checkMock } = await import('./check-mock.mjs');
    await checkMock(app, process.env.DEV_SEED_PASSWORD);
    await close();
  }
  if (!closing) console.log('Temporary staff password:', process.env.DEV_SEED_PASSWORD);
  if (!closing)
    for (const sig of ['SIGINT', 'SIGTERM']) process.prependOnceListener(sig, () => void close());
} catch (e) {
  await close();
  throw e;
}
