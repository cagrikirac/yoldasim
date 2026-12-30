// Giriş yapmadan arayüzü örnek veriyle gezmek için: `npm run preview`
// Modlar: 1 (normal kullanıcı), admin (moderasyon paneli açık), onboarding (yeni kullanıcı), signedout (giriş ekranı)
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const mode = process.argv[2] ?? '1';
const port = process.env.PORT ?? '8083';
const appDir = join(dirname(fileURLToPath(import.meta.url)), '..'); // nereden çağrılırsa çağrılsın app klasöründe çalış

const child = spawn('npx', ['expo', 'start', '--web', '--port', port, '--clear'], {
  cwd: appDir,
  stdio: 'inherit',
  shell: true,
  env: { ...process.env, EXPO_PUBLIC_PREVIEW: mode },
});
child.on('exit', (code) => process.exit(code ?? 0));
