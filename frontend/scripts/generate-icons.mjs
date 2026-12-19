#!/usr/bin/env node
/**
 * Generates every Lighthouse icon file from Frameer's suite marks (icons/suiteMark.ts, the file list in icons/suiteIconFiles.ts; the same code the in-app mark uses, so they never differ):
 * the SVGs and PNGs in public/icons, and public/favicon.svg.
 * Run with `npm run icons` (Node 22.18+ reads the .ts directly). Paths are relative to this file, not the cwd.
 */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { suiteMarkSvg } from '../src/frameer/src/icons/suiteMark.ts';
import { suiteIconPngs, suiteIconSvgs } from '../src/frameer/src/icons/suiteIconFiles.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const iconsDir = join(root, 'public/icons');

const write = (path, text) => writeFileSync(path, text);
const png = async (svg, size, out) => {
  console.log(`  ${out.replace(`${root}/`, '').replace(`${root}\\`, '')} (${size}px)`);
  await sharp(Buffer.from(svg)).resize(size, size).png().toFile(out);
};

const noBackdrop = (size) => suiteMarkSvg('lighthouse', 'full', 'ic', { size });
const mono = (size) => suiteMarkSvg('lighthouse', 'mono', 'ic', { size });

// --- SVG files -------------------------------------------------------------
// The suite's list (Frameer's icons/suiteIconFiles.ts); the favicon is also kept at public/favicon.svg.
for (const [name, svg] of Object.entries(suiteIconSvgs('lighthouse'))) write(join(iconsDir, name), svg);
write(join(root, 'public/favicon.svg'), suiteIconSvgs('lighthouse')['favicon.svg']);
console.log('SVGs written');

// --- Web PNGs --------------------------------------------------------------
console.log('Web PNGs');
for (const [file, svg, size] of suiteIconPngs('lighthouse')) await png(svg, size, join(iconsDir, file));
// Plateless artwork for the `purpose: "any"` manifest icons, and the outline.
const sizes = [72, 96, 128, 144, 152, 167, 180, 192, 384, 512];
for (const size of sizes) await png(noBackdrop(size), size, join(iconsDir, `icon-no-backdrop-${size}.png`));
for (const size of [192, 512]) await png(mono(size), size, join(iconsDir, `icon-outline-${size}.png`));

console.log('Done! All icons generated.');
