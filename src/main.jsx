// First: the log catches errors from here on (see features/debug/debugLog.js).
import { debugSession, describeError } from './features/debug/debugLog.js';
import { createRoot } from 'react-dom/client';
import { initPlatform } from './platform/index.js';

// The app is imported after the platform is ready: some of its modules read window.API on import.
initPlatform()
  .then(() => import('./Root.jsx'))
  .then((mod) => {
    const Root = mod.default;
    createRoot(document.getElementById('root')).render(<Root />);
  })
  .catch((err) => {
    console.error("Startup failed", err);
    let crash = null;
    try {
      crash = debugSession.saveCrash({ title: "The client failed to start", error: describeError(err) });
    } catch {
      // the message below still shows
    }
    const root = document.getElementById('root');
    root.style.whiteSpace = 'pre-wrap';
    root.textContent = `Startup failed: ${err?.message ?? err}${crash ? `\n\nA crash report was saved in ${crash.dir}` : ''}`;
  });
