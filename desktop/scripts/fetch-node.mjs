#!/usr/bin/env node
/**
 * Puts the Node runtime the bundled Screenplay Studio server needs where Tauri
 * expects a sidecar: shell/binaries/node-<target triple>[.exe].
 *
 *   node desktop/scripts/fetch-node.mjs [--target <rust triple>]
 *
 * Downloads the official build from nodejs.org and checks it against the
 * published SHASUMS256.txt before keeping it.
 */
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const NODE = 'v22.20.0';
const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, '..', 'shell', 'binaries');

const argTarget = process.argv.indexOf('--target');
const triple = argTarget > 0 ? process.argv[argTarget + 1] : execSync('rustc -vV').toString().match(/host: (\S+)/)[1];

const map = {
  'x86_64-unknown-linux-gnu': ['linux-x64', 'tar.xz'],
  'aarch64-unknown-linux-gnu': ['linux-arm64', 'tar.xz'],
  'x86_64-apple-darwin': ['darwin-x64', 'tar.gz'],
  'aarch64-apple-darwin': ['darwin-arm64', 'tar.gz'],
  'x86_64-pc-windows-msvc': ['win-x64', 'zip'],
  'aarch64-pc-windows-msvc': ['win-arm64', 'zip'],
};
if (!map[triple]) throw new Error(`No Node build mapped for ${triple}`);
const [plat, ext] = map[triple];
const name = `node-${NODE}-${plat}`;
const base = `https://nodejs.org/dist/${NODE}`;

const get = async (url) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
};

const sums = (await get(`${base}/SHASUMS256.txt`)).toString();
const archive = await get(`${base}/${name}.${ext}`);
const want = sums.split('\n').find((l) => l.endsWith(`  ${name}.${ext}`))?.split(' ')[0];
const got = createHash('sha256').update(archive).digest('hex');
if (!want || want !== got) throw new Error(`Checksum mismatch for ${name}.${ext}`);

const tmp = mkdtempSync(path.join(tmpdir(), 'node-'));
const file = path.join(tmp, `${name}.${ext}`);
writeFileSync(file, archive);
execSync(ext === 'zip' ? `tar -xf "${file}"` : `tar -xf "${file}"`, { cwd: tmp });
const win = triple.includes('windows');
const bin = win ? path.join(tmp, name, 'node.exe') : path.join(tmp, name, 'bin', 'node');
mkdirSync(out, { recursive: true });
const dest = path.join(out, `node-${triple}${win ? '.exe' : ''}`);
copyFileSync(bin, dest);
if (!win) chmodSync(dest, 0o755);
console.log(`Node ${NODE} for ${triple} -> ${path.relative(process.cwd(), dest)}`);

