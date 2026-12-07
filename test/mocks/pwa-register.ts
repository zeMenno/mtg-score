/** Test stand-in for vite-plugin-pwa's `virtual:pwa-register` (no service worker in jsdom). */
import { vi } from 'vitest';
import type { RegisterSWOptions } from 'vite-plugin-pwa/types';

export const updateSW = vi.fn((_reload?: boolean) => Promise.resolve());
export let lastOptions: RegisterSWOptions | undefined;

export const registerSW = vi.fn((options: RegisterSWOptions = {}) => {
  lastOptions = options;
  return updateSW;
});
