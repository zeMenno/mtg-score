import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { listSourceFiles, scanCore, scanSource } from './scanCore';

const coreRoot = resolve(import.meta.dirname, '../../src/core');
const file = (name: string) => resolve(coreRoot, name);

describe('src/core purity (scanner over the real folder)', () => {
  it('has files to scan', () => {
    expect(listSourceFiles(coreRoot).length).toBeGreaterThan(0);
  });

  it('has no forbidden imports or globals', () => {
    expect(scanCore(coreRoot)).toEqual([]);
  });
});

describe('scanSource (the scanner catches violations)', () => {
  const scan = (source: string, name = 'rules/x.ts') =>
    scanSource(source, file(name), coreRoot).map((v) => v.message);

  it('allows relative imports inside core', () => {
    expect(scan(`import { a } from './y';\nexport * from '../ids/ulid';`)).toEqual([]);
  });

  it.each([
    `import React from 'react';`,
    `import { useState } from 'react';`,
    `import Dexie from 'dexie';`,
    `import { joinRoom } from 'trystero';`,
    `import { motion } from 'motion/react';`,
    `import { create } from 'zustand';`,
    `import fs from 'node:fs';`,
    `import x from 'vitest';`,
    `export { t } from '../../i18n/t';`,
    `import { Board } from '../../ui/Board';`,
    `const m = await import('dexie');`,
    `const m = await import(name);`,
    `import fs = require('fs');`,
    `type T = import('react').FC;`,
  ])('rejects %s in production code', (source) => {
    expect(scan(source)).toHaveLength(1);
  });

  it('allows test libraries in test files only', () => {
    const source = `import { it } from 'vitest';\nimport fc from 'fast-check';`;
    expect(scan(source, 'rules/x.test.ts')).toEqual([]);
    expect(scan(source, 'rules/x.ts')).toHaveLength(2);
  });

  it.each([
    ['window.addEventListener("x", f)', 'window'],
    ['const w = document.title', 'document'],
    ['navigator.vibrate(1)', 'navigator'],
    ['localStorage.getItem("k")', 'localStorage'],
    ['indexedDB.open("db")', 'indexedDB'],
    ['fetch("/x")', 'fetch'],
    ['setTimeout(f, 1)', 'setTimeout'],
    ['const g = { window }', 'window'],
    ['globalThis.foo', 'globalThis'],
  ])('rejects the global in %s', (source, name) => {
    expect(scan(source)).toEqual([`references browser/IO global "${name}"`]);
  });

  it('rejects Date.now() and Math.random()', () => {
    expect(scan('const a = Date.now(); const b = Math.random();')).toEqual([
      'uses non-deterministic Date.now()',
      'uses non-deterministic Math.random()',
    ]);
  });

  it('ignores property names, declarations and type positions that merely share a name', () => {
    const source = [
      'const state = { document: 1, window: 2 };',
      'state.document;',
      'type S = { navigator: string; location(): void };',
      'function f(history: number[]) { return history; }',
      'class C { fetch = 1; get self() { return 1; } set self(v: number) {} crypto() {} }',
      'enum E { window }',
      'interface I { document: Document; performance(): void }',
      'let p: Performance | undefined;',
      'const { location: loc } = { location: 1 };',
      'Math.floor(Date.UTC(2020, 1));',
    ].join('\n');
    expect(scan(source)).toEqual([]);
  });

  it('reports the line number', () => {
    const [violation] = scanSource('const a = 1;\nwindow.alert(a);', file('a.ts'), coreRoot);
    expect(violation?.line).toBe(2);
  });
});
