import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './app.css';
import './desktop.css';
import './editor-workspace.css';
import { installScrubbing } from './scrub';

// The OS draws its window buttons over the title bar: on the right on Windows/Linux, traffic lights on the left on macOS.
document.documentElement.dataset.platform = /Mac/.test(navigator.userAgent) ? 'mac' : 'win';
installScrubbing(document);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
