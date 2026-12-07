import { describe, expect, it } from 'vitest';
import { contrastRatio, hexToRgb, readableTextOn, relativeLuminance } from './color';

describe('color', () => {
  it('parses hex', () => {
    expect(hexToRgb('#FF0000')).toEqual([1, 0, 0]);
    expect(hexToRgb('#00ff00')).toEqual([0, 1, 0]);
    expect(() => hexToRgb('red')).toThrow(TypeError);
    expect(() => hexToRgb('#fff')).toThrow(TypeError);
  });

  it('computes luminance and WCAG contrast', () => {
    expect(relativeLuminance('#000000')).toBe(0);
    expect(relativeLuminance('#FFFFFF')).toBe(1);
    expect(contrastRatio('#000000', '#FFFFFF')).toBe(21);
    expect(contrastRatio('#FFFFFF', '#000000')).toBe(21);
    expect(contrastRatio('#777777', '#777777')).toBe(1);
    // Known value: #767676 on white is the classic 4.54:1.
    expect(contrastRatio('#767676', '#FFFFFF')).toBeCloseTo(4.54, 2);
  });

  it('picks readable text', () => {
    expect(readableTextOn('#FFF170')).toBe('#000000');
    expect(readableTextOn('#0B0D12')).toBe('#FFFFFF');
  });
});
