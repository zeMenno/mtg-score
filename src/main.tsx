import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { App } from './ui/App';
import { listenForInstallPrompt } from './ui/platform/install';
import { startPwa } from './ui/platform/pwa';

// Capture `beforeinstallprompt` as early as possible; it can fire before React renders.
listenForInstallPrompt(window);

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

startPwa();
