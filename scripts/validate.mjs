import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function fail(message) {
  console.error(`Validation failed: ${message}`);
  process.exit(1);
}

function readPngDimensions(filePath) {
  const buf = fs.readFileSync(filePath);
  const sig = buf.subarray(0, 8);
  const expectedSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (!sig.equals(expectedSig)) fail(`${filePath} is not a valid PNG`);
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

const manifestPath = path.join(ROOT, 'manifest.json');
const pkgPath = path.join(ROOT, 'package.json');
if (!fs.existsSync(manifestPath)) fail('manifest.json missing');
if (!fs.existsSync(pkgPath)) fail('package.json missing');

const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));

if (manifest.manifest_version !== 3) fail('manifest_version must be 3');
if (manifest.version !== pkg.version) {
  fail(`Version mismatch: manifest.json (${manifest.version}) !== package.json (${pkg.version})`);
}
if (manifest.host_permissions.includes('<all_urls>')) {
  fail('Overly broad <all_urls> host permission is disallowed');
}

const requiredFiles = [
  manifest.action.default_popup,
  manifest.background.service_worker,
  'src/offscreen/offscreen.html',
  'src/offscreen/offscreen.js',
  'src/dashboard/dashboard.html',
  'src/dashboard/dashboard.css',
  'src/dashboard/dashboard.js',
  'src/styles/liquid-glass.css',
  'src/lib/media-resolver.js',
  'src/lib/mp4-remuxer.js',
  'src/lib/dedupe.js',
  'src/lib/handle-store.js'
];
for (const cs of manifest.content_scripts) {
  requiredFiles.push(...cs.js, ...(cs.css || []));
}
for (const rel of requiredFiles) {
  if (!fs.existsSync(path.join(ROOT, rel))) fail(`Referenced file missing: ${rel}`);
}

for (const [sizeStr, relPath] of Object.entries(manifest.icons)) {
  const abs = path.join(ROOT, relPath);
  if (!fs.existsSync(abs)) fail(`Icon file missing: ${relPath}`);
  const { width, height } = readPngDimensions(abs);
  const expected = Number(sizeStr);
  if (width !== expected || height !== expected) {
    fail(`Icon ${relPath} expected ${expected}x${expected}, got ${width}x${height}`);
  }
}

const htmlFiles = ['src/popup/popup.html', 'src/offscreen/offscreen.html', 'src/dashboard/dashboard.html'];
for (const rel of htmlFiles) {
  const html = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  if (/<script(?![^>]*\bsrc=)[^>]*>/i.test(html)) fail(`Inline <script> found in ${rel}`);
  if (/\son[a-z]+\s*=/i.test(html)) fail(`Inline event handler found in ${rel}`);
}

const jsFiles = [
  'src/lib/media-resolver.js',
  'src/lib/mp4-remuxer.js',
  'src/lib/dedupe.js',
  'src/lib/handle-store.js',
  'src/offscreen/offscreen.js',
  'src/background/service-worker.js',
  'src/content/content.js',
  'src/popup/popup.js',
  'src/dashboard/dashboard.js',
  'scripts/validate.mjs',
  'scripts/package.mjs'
];
for (const rel of jsFiles) {
  const abs = path.join(ROOT, rel);
  execFileSync(process.execPath, ['--check', abs], { stdio: 'inherit' });
  const src = fs.readFileSync(abs, 'utf8');
  if (rel.startsWith('src/')) {
    if (/\.then\s*\(/.test(src)) fail(`Use async/await instead of .then() in ${rel}`);
    if (/\beval\s*\(/.test(src)) fail(`eval() disallowed in ${rel}`);
    if (/new\s+Function\s*\(/.test(src)) fail(`new Function() disallowed in ${rel}`);
  }
}

// Verify no stray non-ASCII Persian/Arabic script leaked into source or docs
const checkTextFiles = [
  'manifest.json',
  'package.json',
  'README.md',
  'CHANGELOG.md',
  'src/popup/popup.html',
  'src/popup/popup.js',
  'src/popup/popup.css',
  'src/content/content.js',
  'src/content/content.css',
  'src/background/service-worker.js',
  'src/lib/media-resolver.js',
  'src/lib/mp4-remuxer.js',
  'src/lib/dedupe.js',
  'src/lib/handle-store.js',
  'src/offscreen/offscreen.js',
  'src/dashboard/dashboard.html',
  'src/dashboard/dashboard.css',
  'src/dashboard/dashboard.js'
];
for (const rel of checkTextFiles) {
  const abs = path.join(ROOT, rel);
  if (!fs.existsSync(abs)) continue;
  const content = fs.readFileSync(abs, 'utf8');
  if (/[\u0600-\u06FF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(content)) {
    fail(`Unexpected RTL script characters found in ${rel}`);
  }
}

console.log(`Validated Reddrop v${manifest.version} successfully (${jsFiles.length} JS files, ${Object.keys(manifest.icons).length} icons).`);
