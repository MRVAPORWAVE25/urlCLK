const urlInput = document.getElementById('urlInput');
const loadBtn = document.getElementById('loadBtn');
const frameWrap = document.getElementById('frameWrap');
const framePlaceholder = document.getElementById('framePlaceholder');
let cloakFrame = null;
const allowExternal = document.getElementById('allowExternal');
const openExternal = document.getElementById('openExternal');
const fullscreenBtn = document.getElementById('fullscreenBtn');
const status = document.getElementById('status');

let initialOrigin = null;
let lastKnownUrl = null;
// keep a reference to the previous (readable) URL so we can restore it if an extension/script tries to redirect to a blocked URL
let prevKnownUrl = null;

// monitor interval/state for detecting aggressive/instant redirects
let redirectMonitor = null;
let redirectEvents = []; // timestamps of recent navigations

function ensureFrame() {
  if (cloakFrame) return;
  cloakFrame = document.createElement('iframe');
  cloakFrame.id = 'cloakFrame';
  cloakFrame.title = 'urlCLK cloaked site';
  cloakFrame.style.width = '100%';
  cloakFrame.style.height = '100%';
  cloakFrame.style.border = '0';
  // Allow same-origin and downloads so the cloaked site can make requests and save files
  cloakFrame.setAttribute('sandbox', 'allow-forms allow-scripts allow-popups allow-popups-to-escape-sandbox allow-same-origin allow-downloads allow-top-navigation-by-user-activation allow-modals');
  // permit common capabilities so embedded sites can fetch and use media/files as expected
  cloakFrame.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture; clipboard-write; geolocation; microphone; camera');
  // attach load handler
  cloakFrame.addEventListener('load', handleFrameLoad);
  // replace placeholder if present
  if (framePlaceholder && framePlaceholder.parentNode === frameWrap) {
    frameWrap.replaceChild(cloakFrame, framePlaceholder);
  } else {
    frameWrap.appendChild(cloakFrame);
  }
}

// Normalize provided URL (add scheme if missing)
function normalizeUrl(raw) {
  try {
    if (!/^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(raw)) raw = 'https://' + raw;
    return new URL(raw).toString();
  } catch (e) {
    return null;
  }
}

// Set status text briefly
function setStatus(txt, timeout = 3000) {
  status.textContent = txt || '';
  if (timeout) {
    setTimeout(() => {
      if (status.textContent === txt) status.textContent = '';
    }, timeout);
  }
}

// Load a URL into the iframe with sandbox protections
function loadUrl(raw) {
  const url = normalizeUrl(raw);
  if (!url) {
    setStatus('Invalid URL');
    return;
  }

  // Use strict sandbox by default to prevent top-level navigation
  // We keep allow-popups to let legitimate popups appear in new windows if needed.
  // ensure iframe element exists in the tray and has sandbox attributes
  ensureFrame();
  // Use a sandbox that permits same-origin script activity and downloads for the cloaked site's origin,
  // while still preventing top-level navigation (no allow-top-navigation).
  cloakFrame.setAttribute('sandbox', 'allow-forms allow-scripts allow-popups allow-popups-to-escape-sandbox allow-same-origin allow-downloads allow-top-navigation-by-user-activation allow-modals');
  cloakFrame.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture; clipboard-write; geolocation; microphone; camera');

  // update prevKnown before navigation so we can restore if needed
  prevKnownUrl = lastKnownUrl || url;
  cloakFrame.src = url;
  lastKnownUrl = url;
  try { initialOrigin = new URL(url).origin } catch(e){ initialOrigin = null; }
  setStatus('Loaded (sandboxed)');

  // start redirect monitor for this session
  startRedirectMonitor();
}

 // Helper: show a compact top-left notification when external/cross-origin content is blocked
function showBlockedOverlay(message, openUrlFallback) {
  // remove existing notification if any
  const existing = document.getElementById('cloakNotify');
  if (existing) existing.remove();

  const notify = document.createElement('div');
  notify.id = 'cloakNotify';
  notify.style.position = 'fixed';
  notify.style.left = '12px';
  notify.style.top = '12px';
  notify.style.maxWidth = 'min(360px, calc(100% - 32px))';
  notify.style.padding = '10px 12px';
  notify.style.borderRadius = '10px';
  notify.style.background = 'linear-gradient(180deg, rgba(18,20,22,0.95), rgba(12,14,16,0.95))';
  notify.style.boxShadow = '0 6px 18px rgba(0,0,0,0.6)';
  notify.style.color = '#e6eef0';
  notify.style.fontFamily = 'system-ui, Arial';
  notify.style.fontSize = '13px';
  notify.style.zIndex = '9999';
  notify.style.display = 'flex';
  notify.style.flexDirection = 'column';
  notify.style.gap = '8px';
  notify.style.alignItems = 'flex-start';

  const title = document.createElement('div');
  title.style.fontWeight = '600';
  title.style.marginBottom = '2px';
  title.textContent = 'Just so you know...';

  const body = document.createElement('div');
  body.style.color = '#bfcad0';
  body.style.lineHeight = '1.2';
  body.textContent = 'This is a link that is blacklisted by your domain or extension, as it recently tried sending and redirecting you to a blocked page link';

  const actions = document.createElement('div');
  actions.style.display = 'flex';
  actions.style.gap = '8px';
  actions.style.marginTop = '4px';
  actions.style.alignItems = 'center';

  const openBtn = document.createElement('button');
  openBtn.textContent = 'Open in new tab';
  openBtn.style.padding = '6px 8px';
  openBtn.style.borderRadius = '8px';
  openBtn.style.border = '1px solid rgba(255,255,255,0.06)';
  openBtn.style.background = 'transparent';
  openBtn.style.color = 'inherit';
  openBtn.addEventListener('click', () => {
    if (!allowExternal.checked) {
      if (!confirm('External navigation is currently disallowed. Open this page in a new tab?')) return;
    }
    const openUrl = openUrlFallback || lastKnownUrl || '';
    if (!openUrl) {
      setStatus('No URL available to open.');
      return;
    }
    const cloakedFile = `${location.origin}${location.pathname.replace(/\/[^/]*$/, '/') }cloaked.html?url=${encodeURIComponent(openUrl)}`;
    window.open(cloakedFile, '_blank', 'noopener');
    // remove notification after action
    notify.remove();
  });

  const closeBtn = document.createElement('button');
  closeBtn.textContent = 'Dismiss';
  closeBtn.style.padding = '6px 8px';
  closeBtn.style.borderRadius = '8px';
  closeBtn.style.border = '1px solid rgba(255,255,255,0.06)';
  closeBtn.style.background = 'transparent';
  closeBtn.style.color = 'inherit';
  closeBtn.addEventListener('click', () => {
    notify.remove();
    setStatus('Kept in tray (navigation blocked).');
  });

  actions.appendChild(openBtn);
  actions.appendChild(closeBtn);

  notify.appendChild(title);
  notify.appendChild(body);
  notify.appendChild(actions);

  document.body.appendChild(notify);

  // auto-dismiss after 20s to avoid lingering UI
  setTimeout(() => {
    const el = document.getElementById('cloakNotify');
    if (el) el.remove();
  }, 20000);
}

 // Remove any existing notification
function removeBlockedOverlay() {
  const existing = document.getElementById('cloakNotify');
  if (existing) existing.remove();
}

// Utility: reset redirect monitor
function startRedirectMonitor() {
  stopRedirectMonitor();
  redirectEvents = [];
  // sample every 400ms to detect fast/extension-driven redirects
  redirectMonitor = setInterval(() => {
    if (!cloakFrame) return;
    let href = null;
    try {
      href = cloakFrame.contentWindow.location.href;
    } catch (e) {
      // cross-origin: we can't inspect; skip monitoring in that case
      return;
    }
    if (!href) return;
    const now = Date.now();
    // if href differs from lastKnownUrl, record event
    if (href !== lastKnownUrl) {
      redirectEvents.push(now);
      // keep short history (2 seconds)
      redirectEvents = redirectEvents.filter(t => now - t < 2000);
      // detect patterns that look like blockers/whitelists/extension redirects
      const blockedPattern = /(blocked|whitelist|interrup|intercept|extension_redirect|ad_redirect|interstitial|safe-browsing)/i;
      if (blockedPattern.test(href) || redirectEvents.length >= 3) {
        // probable unwanted redirect: revert to prevKnownUrl (if available)
        const restore = prevKnownUrl || lastKnownUrl;
        setStatus('Detected and blocked an interrupting redirect; restoring previous page.');
        showBlockedOverlay('An attempt to redirect the session was blocked and the previous page was restored. Open externally if needed.', href);
        // restore by forcing iframe src to previous known URL
        try {
          // set prevKnownUrl as the new src to restore state
          cloakFrame.src = restore;
          lastKnownUrl = restore;
        } catch (e) {
          console.warn('Restore attempt failed', e);
        }
        // stop monitor until next explicit navigation
        stopRedirectMonitor();
      } else {
        // update prevKnownUrl to the last readable URL before change
        prevKnownUrl = lastKnownUrl;
        lastKnownUrl = href;
      }
    }
  }, 400);
}

function stopRedirectMonitor() {
  if (redirectMonitor) {
    clearInterval(redirectMonitor);
    redirectMonitor = null;
    redirectEvents = [];
  }
}

// Attempt to detect cross-origin navigation when the iframe finishes loading.
// If the iframe navigated to a different origin and external navigation is disallowed,
// show an in-tray blocked overlay and provide an explicit open action.
function handleFrameLoad() {
  // If there is no lastKnownUrl, nothing to do
  if (!lastKnownUrl) return;

  // Try to read iframe's current location origin.
  let currentOrigin = null;
  let currentHref = null;
  try {
    currentHref = cloakFrame.contentWindow.location.href;
    currentOrigin = new URL(currentHref).origin;
  } catch (e) {
    // Cross-origin access denied — assume navigated to different origin OR same-origin but flagged unique origin.
    currentOrigin = 'cross-origin';
  }

  if (currentOrigin === 'cross-origin') {
    // stop monitor if we can't inspect (avoid noisy loops)
    stopRedirectMonitor();
    // For cross-origin navigations we cannot reliably inspect the destination.
    // Only give a neutral status; do not show the blocked overlay unless the redirect monitor previously flagged an event.
    if (allowExternal.checked) {
      setStatus('External content loaded (cannot inspect). You allowed external navigation.');
    } else {
      setStatus('External or cross-origin content loaded; top-level navigation remains blocked.');
    }
    // ensure any previous alert is cleared (but don't create a new alert for normal cross-origin loads)
    removeBlockedOverlay();
  } else {
    // Same-origin: compare origins
    if (initialOrigin && currentOrigin !== initialOrigin) {
      // If we can read the destination, only show the overlay when it looks like a blocked/blacklist/interstitial page.
      const blockedPattern = /(blocked|whitelist|interrup|intercept|extension_redirect|ad_redirect|interstitial|safe-browsing)/i;
      const suspect = (currentHref && blockedPattern.test(currentHref)) || (lastKnownUrl && blockedPattern.test(lastKnownUrl));
      if (suspect && !allowExternal.checked) {
        setStatus('Detected a blocker/interstitial; navigation was intercepted and blocked.');
        showBlockedOverlay('This link appears to be blocked or intercepted; navigation was stopped to protect your session.', currentHref || lastKnownUrl);
        // restore to previous page if possible
        try {
          const restore = prevKnownUrl || lastKnownUrl;
          if (restore && cloakFrame) {
            cloakFrame.src = restore;
            lastKnownUrl = restore;
          }
        } catch (e) {
          console.warn('Restore attempt failed', e);
        }
        // stop monitor until next explicit navigation
        stopRedirectMonitor();
      } else {
        // Normal external navigation that's readable: respect allowExternal and present neutral status
        if (allowExternal.checked) {
          setStatus('Navigated to external origin inside iframe (allowed).');
        } else {
          setStatus('Navigated to a different origin inside iframe (external navigation). Use "Open in new tab" to view.');
        }
        removeBlockedOverlay();
      }
    } else {
      setStatus('Navigation within origin.');
      removeBlockedOverlay();
    }
    // update prev and lastKnownUrl when readable
    prevKnownUrl = lastKnownUrl || currentHref;
    lastKnownUrl = currentHref || lastKnownUrl;

    // restart monitor after a successful readable navigation
    startRedirectMonitor();
  }
}

// Load button
loadBtn.addEventListener('click', () => {
  loadUrl(urlInput.value.trim());
});

// Allow pressing Enter in the input
urlInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') loadBtn.click();
});

// Open external button: explicit user action to open current page in a new tab/window.
// If iframe content is cross-origin we cannot get its URL; fallback to lastKnownUrl.
openExternal.addEventListener('click', () => {
  let openUrl = lastKnownUrl;
  try {
    const href = cloakFrame && cloakFrame.contentWindow && cloakFrame.contentWindow.location.href;
    if (href) openUrl = href;
  } catch (e) {
    // ignore: cross-origin
  }
  if (!openUrl) {
    setStatus('No URL available to open.');
    return;
  }
  // If user hasn't allowed external navigation, warn and require confirmation
  if (!allowExternal.checked) {
    const ok = confirm('External navigation is currently disallowed. Open this page in a new tab?');
    if (!ok) return;
  }
  // Open a simple standalone cloaked file (cloaked.html) located in the repo root.
  // This keeps the cloaked page as a single file usable on GitHub Pages.
  const cloakedFile = `${location.origin}${location.pathname.replace(/\/[^/]*$/, '/') }cloaked.html?url=${encodeURIComponent(openUrl)}`;
  window.open(cloakedFile, '_blank', 'noopener');
});

// Fullscreen control for the iframe (user gesture required)
if (fullscreenBtn) {
  fullscreenBtn.addEventListener('click', async () => {
    ensureFrame();
    if (!cloakFrame) return;
    try {
      if (document.fullscreenElement === cloakFrame) {
        await document.exitFullscreen();
        fullscreenBtn.textContent = 'Enter fullscreen';
      } else {
        // Prefer requesting fullscreen on the iframe element
        if (cloakFrame.requestFullscreen) {
          await cloakFrame.requestFullscreen();
        } else if (cloakFrame.webkitRequestFullscreen) {
          cloakFrame.webkitRequestFullscreen();
        } else {
          // fallback to container
          await frameWrap.requestFullscreen();
        }
        fullscreenBtn.textContent = 'Exit fullscreen';
      }
    } catch (e) {
      console.warn('Fullscreen request failed', e);
      setStatus('Fullscreen request failed');
    }
  });

  // Keep the button label in sync if user exits fullscreen via ESC
  document.addEventListener('fullscreenchange', () => {
    const isFS = !!document.fullscreenElement;
    fullscreenBtn.textContent = isFS ? 'Exit fullscreen' : 'Enter fullscreen';
  });
}

 // Initial sample
urlInput.value = '';
setStatus('Ready');

// Auto-load a cloaked URL when provided via ?cloak=<url>
(function autoLoadFromQuery() {
  try {
    const params = new URLSearchParams(location.search);
    const cloak = params.get('cloak');
    if (cloak) {
      // decode and load; don't overwrite the visible input until after normalization
      const decoded = decodeURIComponent(cloak);
      urlInput.value = decoded;
      loadUrl(decoded);
      setStatus('Loaded cloaked URL from link');
    }
  } catch (e) {
    // ignore malformed params
  }
})();