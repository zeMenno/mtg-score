import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { manifest } from '../vite-plugins/manifest';

const publicDir = resolve(import.meta.dirname, '../public');

/** Width/height from a PNG's IHDR chunk. */
function pngSize(data: Buffer): { width: number; height: number } {
  expect(data.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  expect(data.subarray(12, 16).toString('ascii')).toBe('IHDR');
  return { width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
}

describe('generated icons (npm run icons)', () => {
  it.each(manifest('/mtg-score/').icons ?? [])(
    'manifest icon $src exists with its size',
    (icon) => {
      const file = resolve(publicDir, icon.src);
      expect(existsSync(file)).toBe(true);
      const [w, h] = (icon.sizes as string).split('x').map(Number);
      expect(pngSize(readFileSync(file))).toEqual({ width: w, height: h });
    },
  );

  it('apple-touch-icon is 180×180', () => {
    expect(pngSize(readFileSync(resolve(publicDir, 'apple-touch-icon.png')))).toEqual({
      width: 180,
      height: 180,
    });
  });

  it.each([
    ['icons/icon-maskable-512.png', 255],
    ['apple-touch-icon.png', 255],
    ['icons/icon-512.png', 0],
  ])('%s has corner alpha %i (maskable/iOS full-bleed, "any" rounded)', async (name, alpha) => {
    const { data, info } = await sharp(resolve(publicDir, name))
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    expect(info.channels).toBe(4);
    expect(data[3]).toBe(alpha); // top-left pixel
    const centre = ((info.height >> 1) * info.width + (info.width >> 1)) * 4;
    expect(data[centre + 3]).toBe(255);
  });

  it('favicon.ico holds 16, 32 and 48 px PNG images', () => {
    const ico = readFileSync(resolve(publicDir, 'favicon.ico'));
    expect(ico.readUInt16LE(0)).toBe(0);
    expect(ico.readUInt16LE(2)).toBe(1);
    const count = ico.readUInt16LE(4);
    expect(count).toBe(3);
    const sizes = [];
    for (let i = 0; i < count; i++) {
      const entry = 6 + i * 16;
      const size = ico.readUInt8(entry);
      const length = ico.readUInt32LE(entry + 8);
      const offset = ico.readUInt32LE(entry + 12);
      const png = ico.subarray(offset, offset + length);
      expect(pngSize(png)).toEqual({ width: size, height: size });
      sizes.push(size);
    }
    expect(sizes).toEqual([16, 32, 48]);
  });

  it('favicon.svg is an SVG', () => {
    expect(readFileSync(resolve(publicDir, 'favicon.svg'), 'utf8')).toMatch(/^<svg [^>]*xmlns=/);
  });
});
