// Zips the extension/ folder for the Chrome Web Store or a GitHub release: dist/pagefossil-extension.zip
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
globalThis.__PAGEFOSSIL_NO_UI = true;
await import(join(root, 'dist/pagefossil.js').replace(/^/, 'file://'));

const files = [];
const add = (rel) => files.push({ name: rel, data: new Uint8Array(readFileSync(join(root, 'extension', rel))) });
['manifest.json', 'background.js', 'pagefossil.js'].forEach(add);
readdirSync(join(root, 'extension/icons')).filter(f => f.endsWith('.png')).sort().forEach(f => add('icons/' + f));

writeFileSync(join(root, 'dist/pagefossil-extension.zip'), globalThis.PageFossil.util.makeZip(files));
console.log('Wrote dist/pagefossil-extension.zip (' + files.length + ' files)');
