#!/usr/bin/env node
/**
 * render-icons.mjs — render icon PNGs from the source SVGs (ADR §3.10, §7.3).
 *
 * Idempotent: regenerates public/icons/{icon-192,icon-512,icon-maskable-512}.png
 * from scripts/icon-source.svg and scripts/icon-maskable-source.svg using sharp.
 * Wired as the `prebuild` step so `npm run build` always ships current icons.
 *
 * Swap path: drop replacement PNGs into public/icons/ with the same filenames,
 * or replace the SVGs here and re-run `node scripts/render-icons.mjs`.
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const ICONS_DIR = resolve(ROOT, 'public', 'icons');

let sharp;
try {
  sharp = (await import('sharp')).default;
} catch {
  console.warn('[render-icons] sharp is not installed; skipping icon regeneration.');
  console.warn('[render-icons] Run `npm install` then `npm run render-icons`.');
  process.exit(0);
}

const SOURCES = {
  'icon-192.png': { svg: 'icon-source.svg', size: 192 },
  'icon-512.png': { svg: 'icon-source.svg', size: 512 },
  'icon-maskable-512.png': { svg: 'icon-maskable-source.svg', size: 512 },
};

await mkdir(ICONS_DIR, { recursive: true });

for (const [outName, { svg, size }] of Object.entries(SOURCES)) {
  const svgBuf = await readFile(resolve(__dirname, svg));
  const png = await sharp(svgBuf, { density: 384 }).resize(size, size).png().toBuffer();
  await writeFile(resolve(ICONS_DIR, outName), png);
  console.log(`[render-icons] wrote public/icons/${outName} (${size}x${size})`);
}
