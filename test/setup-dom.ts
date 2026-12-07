import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// Captured up front: some tests stub or remove the global while they run.
const storage = window.localStorage;

afterEach(() => {
  cleanup();
  storage.clear();
  window.history.replaceState(null, '', '/');
});
