import React from 'react';
import { render } from 'react-dom';
import { createTheme, ThemeProvider } from '@mui/material/styles';
import './index.css';
import App from './App';
import { guestFrameKey } from './guestWaiverV2';
import 'bootstrap/dist/css/bootstrap.min.css';
import * as serviceWorker from './serviceWorker';
import Firebase, { FirebaseContext } from './components/Firebase';
import { HelmetProvider } from 'react-helmet-async';
import { AppearanceProvider } from './Appearance';
import './components/Pages/public-light-text.css';

const displayTypography = {
  fontFamily: 'var(--usaw-font-display)',
  fontWeight: 900,
};

const fieldTheme = createTheme({
  typography: {
    fontFamily: 'var(--usaw-font-body)',
    h1: displayTypography,
    h2: displayTypography,
    h3: displayTypography,
    h4: displayTypography,
    h5: displayTypography,
    h6: displayTypography,
  },
});

// Some hosts rewrite nested HTML requests to the SPA entry point. Keep
// verification separate from the authenticated site and all member routes.
if (window.location.pathname === '/companion-verify/guest/index.html' ||
    window.location.pathname === '/companion-verify/guest/') {
  showWaiverVerification(guestFrameKey());
} else if (window.location.pathname === '/companion-verify/index.html' ||
    window.location.pathname === '/companion-verify/') {
  showWaiverVerification((process.env.REACT_APP_RECAPTCHA_V3_SITE_KEY || '').trim());
} else {
  render(
    <React.StrictMode>
      <FirebaseContext.Provider value={new Firebase()}>
        <HelmetProvider>
          <AppearanceProvider>
            <ThemeProvider theme={fieldTheme}>
              <App />
            </ThemeProvider>
          </AppearanceProvider>
        </HelmetProvider>
      </FirebaseContext.Provider>
    </React.StrictMode>,
    document.getElementById("root")
  );
  serviceWorker.unregister();
}

function showWaiverVerification(sitekey) {
  document.title = 'Waiver verification | US Airsoft World';
  const root = document.getElementById('root');
  const status = document.createElement('p');
  status.id = 'status';
  status.setAttribute('role', 'status');
  status.textContent = sitekey ? 'Open your waiver in USAW Field Companion.' : 'Verification unavailable.';
  const badge = document.createElement('div');
  badge.id = 'badge';
  root.style.cssText = 'background:white;color:#102641;padding:16px 0;text-align:center;min-height:100vh';
  badge.style.cssText = 'display:flex;justify-content:center';
  root.replaceChildren(status, badge);
  if (window.parent === window) return;

  const parents = ['https://app.usairsoftfield.com', 'https://localhost', 'capacitor://localhost'];
  const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

  // Each frame handles one verification. Only the parent receives the result.
  function receive({ source, origin, data }) {
    if (source !== window.parent || !parents.includes(origin) || !data ||
        data.type !== 'usaw-waiver-request' || typeof data.id !== 'string' || !uuid.test(data.id)) return;
    window.removeEventListener('message', receive);
    status.textContent = 'Verifying your waiver…';
    let finished = false;
    const timer = setTimeout(() => finish(null), 90000);
    function finish(value) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      const token = typeof value === 'string' && value.trim() && value.length <= 8192 ? value : null;
      status.textContent = token ? 'Verification complete.' : 'Verification failed. Please try again.';
      source.postMessage({ type: 'usaw-waiver-result', id: data.id, token }, origin);
    }
    if (!sitekey) return finish(null);
    window.waiverApiReady = () => {
      if (finished) return;
      try {
        const widget = window.grecaptcha.render('badge', {
          sitekey, size: 'invisible', badge: 'inline', callback: finish,
          'expired-callback': () => finish(null),
          'error-callback': () => finish(null)
        });
        window.grecaptcha.execute(widget);
      } catch {
        finish(null);
      }
    };
    const script = document.createElement('script');
    script.src = 'https://www.google.com/recaptcha/api.js?onload=waiverApiReady&render=explicit';
    script.async = true;
    script.onerror = () => finish(null);
    document.head.appendChild(script);
  }

  window.addEventListener('message', receive);
  for (const origin of parents) {
    // Browsers without Capacitor reject its custom scheme as a target origin.
    try {
      window.parent.postMessage({ type: 'usaw-waiver-ready' }, origin);
    } catch (error) {
      if (error.name !== 'SyntaxError' || origin !== 'capacitor://localhost') throw error;
    }
  }
}
