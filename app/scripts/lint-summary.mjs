// Lint sonuçlarını dosya:satır düzeninde kısa listeler (hata ayıklama yardımcısı): node scripts/lint-summary.mjs
import { execSync } from 'node:child_process';
import { relative } from 'node:path';

let out;
try {
  out = execSync('npx eslint . -f json', { encoding: 'utf8', maxBuffer: 50 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
} catch (e) {
  out = e.stdout; // eslint hata varsa 1 ile çıkar; JSON yine stdout'ta
}
const seen = new Set();
for (const f of JSON.parse(out)) {
  for (const m of f.messages) {
    const line = `${m.severity === 2 ? 'E' : 'W'} ${relative(process.cwd(), f.filePath)}:${m.line} ${m.ruleId} ${m.message.split('\n')[0].slice(0, 120)}`;
    if (!seen.has(line)) { seen.add(line); console.log(line); }
  }
}
console.log(`\n${seen.size} benzersiz sorun`);
