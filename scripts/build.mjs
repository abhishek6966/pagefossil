// Concatenates src/*.js into one self-contained script and copies it where it is needed.
import { readFileSync, writeFileSync, readdirSync, copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

const parts = readdirSync(join(root, 'src')).filter(f => f.endsWith('.js')).sort();
let code = parts.map(f => readFileSync(join(root, 'src', f), 'utf8')).join('\n');
code = code.replaceAll('__VERSION__', pkg.version);

mkdirSync(join(root, 'dist'), { recursive: true });
writeFileSync(join(root, 'dist/pagefossil.js'), code);

// bookmarklet: the whole script, URL-encoded (works on pages whose CSP blocks loading remote scripts)
const bookmarklet = 'javascript:' + encodeURIComponent(code);
writeFileSync(join(root, 'dist/bookmarklet.txt'), bookmarklet);
writeFileSync(join(root, 'docs/bookmarklet.txt'), bookmarklet);
// Install links must work even before any site JavaScript fetch completes.
const landingPath = join(root, 'docs/index.html');
const landing = readFileSync(landingPath, 'utf8');
writeFileSync(landingPath, landing.replace(/(data-bookmarklet href=")[^"]*(")/g, (_, a, b) => a + bookmarklet + b));

// keep the extension's version in step with package.json
const manifestPath = join(root, 'extension/manifest.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
manifest.version = pkg.version;
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');

// copies for the extension and the GitHub Pages site
for (const dest of ['extension/pagefossil.js', 'docs/pagefossil.js']) {
  mkdirSync(dirname(join(root, dest)), { recursive: true });
  copyFileSync(join(root, 'dist/pagefossil.js'), join(root, dest));
}
console.log(`Built PageFossil v${pkg.version} from ${parts.length} files, ${(code.length / 1024).toFixed(1)} KB`);
