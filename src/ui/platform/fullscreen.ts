/**
 * Fullscreen helpers. iPhone Safari has no Fullscreen API for documents, so callers hide the
 * toggle when `isFullscreenSupported()` is false (an installed PWA is fullscreen-ish anyway).
 */

export type FullscreenDoc = Pick<
  Document,
  'fullscreenEnabled' | 'fullscreenElement' | 'exitFullscreen' | 'documentElement'
>;

// The DOM typings say these always exist; older Safari and test DOMs leave them undefined.
export function isFullscreenSupported(doc: FullscreenDoc = document): boolean {
  return (
    (doc.fullscreenEnabled as boolean | undefined) === true &&
    typeof doc.documentElement.requestFullscreen === 'function'
  );
}

export function isFullscreen(doc: FullscreenDoc = document): boolean {
  return Boolean(doc.fullscreenElement as Element | null | undefined);
}

/**
 * Enters or leaves fullscreen. Must be called from a user gesture. Resolves to whether the
 * document is fullscreen afterwards; failures (denied, unsupported) resolve to the current state.
 */
export async function toggleFullscreen(doc: FullscreenDoc = document): Promise<boolean> {
  try {
    if (isFullscreen(doc)) await doc.exitFullscreen();
    else await doc.documentElement.requestFullscreen({ navigationUI: 'hide' });
  } catch {
    // Denied or unsupported: keep the current state.
  }
  return isFullscreen(doc);
}
