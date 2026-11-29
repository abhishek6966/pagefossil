// Unit tests: pure helpers (ZIP writer, CRC, CSV). No browser needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

globalThis.__PAGEFOSSIL_NO_UI = true;            // load the API without opening the panel
await import('../dist/pagefossil.js');
const { util, version, defaults } = globalThis.PageFossil;

// Minimal ZIP reader, independent from the writer, so the test proves the file is valid.
function readZip(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let eocd = -1;
  for (let i = u8.length - 22; i >= 0; i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  assert.ok(eocd >= 0, 'end of central directory record found');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out = {};
  for (let n = 0; n < count; n++) {
    assert.equal(dv.getUint32(p, true), 0x02014b50, 'central header signature');
    const crc = dv.getUint32(p + 16, true), size = dv.getUint32(p + 24, true);
    const nameLen = dv.getUint16(p + 28, true), extraLen = dv.getUint16(p + 30, true), cmtLen = dv.getUint16(p + 32, true);
    const lho = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nameLen));
    const lnLen = dv.getUint16(lho + 26, true), leLen = dv.getUint16(lho + 28, true);
    const data = u8.subarray(lho + 30 + lnLen + leLen, lho + 30 + lnLen + leLen + size);
    assert.equal(util.crc32(data), crc, 'CRC matches for ' + name);
    out[name] = new TextDecoder().decode(data);
    p += 46 + nameLen + extraLen + cmtLen;
  }
  return out;
}

test('exposes version and defaults', () => {
  const pkg = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../package.json'), 'utf8'));
  assert.equal(version, pkg.version);
  assert.equal(defaults.output, 'zip');
  assert.equal(defaults.redactValues, false);
});

test('crc32 matches the published check value', () => {
  assert.equal(util.crc32(new TextEncoder().encode('123456789')), 0xCBF43926);
});

test('makeZip round-trips text, unicode names and binary data', () => {
  const bin = new Uint8Array([0, 1, 2, 253, 254, 255]);
  const zip = util.makeZip([
    { name: 'a/page.html', data: '<h1>Héllo ✓</h1>' },
    { name: 'données.json', data: '{"ok":true}' },
    { name: 'empty.txt', data: '' },
    { name: 'bin.dat', data: bin },
  ]);
  const files = readZip(zip);
  assert.deepEqual(Object.keys(files), ['a/page.html', 'données.json', 'empty.txt', 'bin.dat']);
  assert.equal(files['a/page.html'], '<h1>Héllo ✓</h1>');
  assert.equal(files['données.json'], '{"ok":true}');
  assert.equal(files['empty.txt'], '');
});

test('toCsv quotes commas, quotes and newlines, and starts with a BOM', () => {
  const csv = util.toCsv([{ a: 'x,y', b: 'say "hi"', c: 'line1\nline2' }], ['a', 'b', 'c']);
  assert.ok(csv.startsWith('\ufeff'));
  assert.ok(csv.includes('"x,y","say ""hi""","line1\nline2"'));
});

test('fieldsToCsv lists options joined with a pipe', () => {
  const csv = util.fieldsToCsv([{ index: 1, frame: '', section: 'S', label: 'Country', type: 'select', required: true,
    name: 'c', id: 'c', placeholder: '', options: ['France', 'Spain'] }]);
  assert.ok(csv.includes('"Country"'));
  assert.ok(csv.includes('"France | Spain"'));
  assert.ok(csv.includes('"yes"'));
});

test('looksLikeAction flags buttons that DO something, not menus', () => {
  const el = (label, type) => ({ getAttribute: n => (n === 'aria-label' ? label : n === 'type' ? (type || null) : null), innerText: '', textContent: '' });
  const { looksLikeAction } = util;
  for (const label of ['Close case', 'Delete', 'Save changes', 'Sign out', 'Log out', 'Run report', 'Start', 'Submit application', 'Approve', 'Merge pull request', 'Refresh'])
    assert.equal(looksLikeAction(el(label)), true, label);
  for (const label of ['Help', 'English', 'Language', 'Menu', 'More', 'Filters', 'Sort by', 'Options', 'Settings', 'Actions'])
    assert.equal(looksLikeAction(el(label)), false, label);
  assert.equal(looksLikeAction(el('Go', 'submit')), true, 'type=submit is always an action');
  assert.equal(looksLikeAction(null), false);
});

test('safe defaults', () => {
  assert.equal(defaults.guardNetwork, 'writes');
  assert.equal(defaults.blockDialogs, true);
  assert.equal(defaults.reviewCandidates, false);
  assert.deepEqual(defaults.excludeSelectors, []);
});
