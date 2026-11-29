// Replaces the YOUR_USERNAME placeholder everywhere with your GitHub name.
//   npm run set-repo -- octocat
import { readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { dirname, join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const name = process.argv[2];
if (!name || !/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(name)) {
  console.error('Usage: npm run set-repo -- <your-github-username>');
  process.exit(1);
}
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const TEXT = new Set(['.md', '.html', '.js', '.mjs', '.json', '.txt', '.yml', '.yaml', '.svg']);
let files = 0, hits = 0;
(function walk(dir) {
  for (const f of readdirSync(dir)) {
    if (['node_modules', '.git'].includes(f)) continue;
    const p = join(dir, f);
    if (statSync(p).isDirectory()) { walk(p); continue; }
    if (!TEXT.has(extname(f)) && f !== 'LICENSE') continue;
    const s = readFileSync(p, 'utf8');
    if (!s.includes('YOUR_USERNAME')) continue;
    writeFileSync(p, s.replaceAll('YOUR_USERNAME', name));
    files++; hits += s.split('YOUR_USERNAME').length - 1;
  }
})(root);
console.log(`Replaced ${hits} placeholder(s) in ${files} file(s). Now run: npm run build`);
