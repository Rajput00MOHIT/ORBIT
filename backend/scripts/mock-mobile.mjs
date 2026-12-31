import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const [app, origin = 'http://127.0.0.1:4100'] = process.argv.slice(2);
const apps = ['buyer', 'business', 'store-floor', 'rider'];
const index = apps.indexOf(app);
if (index < 0 || process.env.NODE_ENV === 'production') {
  throw Error('Run npm run mock:mobile -- buyer|business|store-floor|rider [local API origin] from a development terminal.');
}
const root = new URL('../../', import.meta.url);
const child = spawn(
  process.execPath,
  [fileURLToPath(new URL('node_modules/expo/bin/cli',root)), 'start', '--lan', '--port', String(8081 + index)],
  {
    cwd: fileURLToPath(new URL('apps/' + app + '-app/',root)),
    env: {...process.env, EXPO_PUBLIC_ORBIT_MODE:'mock', EXPO_PUBLIC_MOCK_URL:origin},
    stdio: 'inherit'
  },
);
child.once('exit',(status)=>{process.exitCode = status ?? 1});
