import { afterEach } from 'vitest';

const restores: (() => void)[] = [];

afterEach(() => {
  while (restores.length > 0) restores.pop()?.();
});

/**
 * Defines (or overrides) a property on the real jsdom `navigator` for one test, e.g. `wakeLock` or
 * `serviceWorker`, which jsdom lacks. Restored automatically after the test.
 */
export function stubNavigator(name: string, value: unknown): void {
  const previous = Object.getOwnPropertyDescriptor(navigator, name);
  Object.defineProperty(navigator, name, { configurable: true, value });
  restores.push(() => {
    if (previous) Object.defineProperty(navigator, name, previous);
    else Reflect.deleteProperty(navigator, name);
  });
}
