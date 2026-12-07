#!/usr/bin/env node
/**
 * Renders the app icons from code-defined SVGs (run with `npm run icons`, then commit the output).
 *
 * The mark: eight seat-coloured arcs around a table (the seats of a Commander pod) with a life
 * heart in the middle, on the dark canvas colour.
 *
 * Outputs
 *   assets/icon.svg, assets/icon-maskable.svg       – vector sources
 *   public/favicon.svg, public/favicon.ico          – browser tab icons (ICO holds 16/32/48 PNGs)
 *   public/apple-touch-icon.png                     – 180×180, opaque (iOS adds its own mask)
 *   public/icons/icon-192.png, icon-512.png         – manifest "any" icons
 *   public/icons/icon-maskable-512.png              – manifest "maskable" icon (content in the
 *                                                     central 80 % safe zone, full-bleed background)
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { SEAT_COLORS } from '../src/ui/theme/seats.ts';
import { THEME_COLOR } from '../vite-plugins/manifest.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SIZE = 512;
const C = SIZE / 2;

/**
 * Point on a circle around the centre; 0° = 12 o'clock, clockwise.
 * @param {number} radius
 * @param {number} degrees
 * @returns {[number, number]}
 */
function polar(radius, degrees) {
  const rad = ((degrees - 90) * Math.PI) / 180;
  return [C + radius * Math.cos(rad), C + radius * Math.sin(rad)];
}

/** @param {number} n */
const f = (n) => n.toFixed(2);

/**
 * The ring of seat arcs and the heart, scaled by `scale` around the centre.
 * @param {number} scale
 */
function mark(scale) {
  const radius = 150;
  const step = 360 / SEAT_COLORS.length;
  const gap = 15; // degrees, leaves room for the round caps
  const arcs = SEAT_COLORS.map((seat, i) => {
    const start = i * step - step / 2 + gap / 2;
    const [x1, y1] = polar(radius, start);
    const [x2, y2] = polar(radius, start + step - gap);
    return `<path d="M${f(x1)} ${f(y1)} A${radius} ${radius} 0 0 1 ${f(x2)} ${f(y2)}" stroke="${seat.hex}"/>`;
  }).join('');
  const heart =
    'M256 340C256 340 172 288 172 230C172 201 195 180 221 180C238 180 250 189 256 201C262 189 274 180 291 180C317 180 340 201 340 230C340 288 256 340 256 340Z';
  return [
    `<g transform="translate(${C} ${C}) scale(${scale}) translate(${-C} ${-C})">`,
    `<g fill="none" stroke-width="40" stroke-linecap="round">${arcs}</g>`,
    `<path d="${heart}" fill="#F3F5F9" transform="translate(0 -4)"/>`,
    '</g>',
  ].join('');
}

const gradient = `<defs><radialGradient id="glow" cx="50%" cy="42%" r="65%"><stop offset="0" stop-color="#1d2433"/><stop offset="1" stop-color="${THEME_COLOR}"/></radialGradient></defs>`;

/** Rounded-square icon for "any" purpose and favicons. */
const iconSvg = [
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SIZE} ${SIZE}" width="${SIZE}" height="${SIZE}">`,
  gradient,
  `<rect width="${SIZE}" height="${SIZE}" rx="112" fill="url(#glow)"/>`,
  mark(1.12),
  '</svg>',
].join('');

/** Full-bleed icon; the mark's outer edge (r = 170 × 1.0) stays inside the 80 % safe circle (r = 204.8). */
const maskableSvg = [
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SIZE} ${SIZE}" width="${SIZE}" height="${SIZE}">`,
  gradient,
  `<rect width="${SIZE}" height="${SIZE}" fill="url(#glow)"/>`,
  mark(1.0),
  '</svg>',
].join('');

/**
 * @param {string} svg
 * @param {number} size
 */
async function png(svg, size) {
  return sharp(Buffer.from(svg), { density: 300 })
    .resize(size, size)
    .png({ compressionLevel: 9 })
    .toBuffer();
}

/**
 * Packs PNG images into an .ico container (PNG-compressed entries, supported since Vista).
 * @param {{ size: number, data: Buffer }[]} images
 */
function ico(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(images.length, 4);
  const entries = [];
  let offset = 6 + 16 * images.length;
  for (const { size, data } of images) {
    const entry = Buffer.alloc(16);
    entry.writeUInt8(size >= 256 ? 0 : size, 0);
    entry.writeUInt8(size >= 256 ? 0 : size, 1);
    entry.writeUInt8(0, 2); // palette
    entry.writeUInt8(0, 3); // reserved
    entry.writeUInt16LE(1, 4); // planes
    entry.writeUInt16LE(32, 6); // bits per pixel
    entry.writeUInt32LE(data.length, 8);
    entry.writeUInt32LE(offset, 12);
    entries.push(entry);
    offset += data.length;
  }
  return Buffer.concat([header, ...entries, ...images.map((i) => i.data)]);
}

/**
 * @param {string} relPath
 * @param {string | Buffer} data
 */
function write(relPath, data) {
  const file = resolve(root, relPath);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, data);
  console.log(`wrote ${relPath} (${data.length} bytes)`);
}

write('assets/icon.svg', `${iconSvg}\n`);
write('assets/icon-maskable.svg', `${maskableSvg}\n`);
write('public/favicon.svg', `${iconSvg}\n`);
write('public/icons/icon-192.png', await png(iconSvg, 192));
write('public/icons/icon-512.png', await png(iconSvg, 512));
write('public/icons/icon-maskable-512.png', await png(maskableSvg, 512));
write('public/apple-touch-icon.png', await png(maskableSvg, 180));
write(
  'public/favicon.ico',
  ico(
    await Promise.all([16, 32, 48].map(async (size) => ({ size, data: await png(iconSvg, size) }))),
  ),
);
