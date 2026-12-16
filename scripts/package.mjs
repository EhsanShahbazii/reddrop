import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST_DIR = path.join(ROOT, 'dist');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
const archiveName = `reddrop-v${manifest.version}.zip`;
const outPath = path.join(DIST_DIR, archiveName);

fs.mkdirSync(DIST_DIR, { recursive: true });
if (fs.existsSync(outPath)) fs.unlinkSync(outPath);

const entries = ['manifest.json', 'icons', 'src', 'LICENSE', 'README.md'];
execFileSync('zip', ['-r', '-q', outPath, ...entries, '-x', '*.DS_Store'], { cwd: ROOT });

const stat = fs.statSync(outPath);
console.log(`Built ${path.relative(ROOT, outPath)} (${(stat.size / 1024).toFixed(1)} KB)`);
