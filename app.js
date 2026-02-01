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

  cloakFrame.src = url;
  lastKnownUrl = url;
  try { initialOrigin = new URL(url).origin } catch(e){ initialOrigin = null; }
  setStatus('Loaded (sandboxed)');
}

 // Helper: show a tray overlay when external/cross-origin content is blocked
function showBlockedOverlay(message, openUrlFallback) {
  // remove existing overlay if any
  const existing = document.getElementById('cloakOverlay');
  if (existing) existing.remove();

  const overlay = document.createElement('div');
  overlay.id = 'cloakOverlay';
  overlay.style.position = 'absolute';
  overlay.style.inset = '12px';
  overlay.style.borderRadius = '10px';
  overlay.style.background = 'linear-gradient(180deg, rgba(0,0,0,0.6), rgba(0,0,0,0.5))';
  overlay.style.display = 'flex';
  overlay.style.flexDirection = 'column';
  overlay.style.justifyContent = 'center';
  overlay.style.alignItems = 'center';
  overlay.style.gap = '12px';
  overlay.style.color = '#e6eef0';
  overlay.style.fontFamily = 'system-ui, Arial';
  overlay.style.padding = '20px';
  overlay.style.zIndex = '20';
  overlay.style.textAlign = 'center';
  overlay.innerHTML = `
    <div style="font-size:15px;max-width:680px">${message}</div>
  `;

  const btnRow = document.createElement('div');
  btnRow.style.display = 'flex';
  btnRow.style.gap = '8px';

  const openBtn = document.createElement('button');
  openBtn.textContent = 'Open in new tab';
  openBtn.style.padding = '8px 12px';
  openBtn.style.borderRadius = '8px';
  openBtn.style.border = '1px solid rgba(255,255,255,0.06)';
  openBtn.style.background = 'transparent';
  openBtn.style.color = 'inherit';
  openBtn.addEventListener('click', () => {
    // honor allowExternal: if not allowed, confirm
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
  });

  const closeBtn = document.createElement('button');
  closeBtn.textContent = 'Continue (stay)';
  closeBtn.style.padding = '8px 12px';
  closeBtn.style.borderRadius = '8px';
  closeBtn.style.border = '1px solid rgba(255,255,255,0.06)';
  closeBtn.style.background = 'transparent';
  closeBtn.style.color = 'inherit';
  closeBtn.addEventListener('click', () => {
    // simply remove overlay and keep iframe as-is
    overlay.remove();
    setStatus('Kept in tray (navigation blocked).');
  });

  btnRow.appendChild(openBtn);
  btnRow.appendChild(closeBtn);
  overlay.appendChild(btnRow);

  // ensure frameWrap is positioned to contain overlay
  frameWrap.style.position = 'relative';
  frameWrap.appendChild(overlay);
}

// Remove any existing overlay
function removeBlockedOverlay() {
  const existing = document.getElementById('cloakOverlay');
  if (existing) existing.remove();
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
    if (allowExternal.checked) {
      setStatus('External content loaded (cannot inspect). You allowed external navigation.');
      removeBlockedOverlay();
    } else {
      setStatus('External or cross-origin content loaded and blocked from top navigation.');
      showBlockedOverlay('External or cross-origin content loaded and top-level navigation is blocked to protect the container. You can open this page in a new tab if you trust it.', lastKnownUrl);
    }
  } else {
    // Same-origin: compare origins
    if (initialOrigin && currentOrigin !== initialOrigin) {
      if (allowExternal.checked) {
        setStatus('Navigated to external origin inside iframe (allowed).');
        removeBlockedOverlay();
      } else {
        setStatus('Navigated to a different origin inside iframe (external navigation).');
        showBlockedOverlay('The iframe navigated to a different origin and top-level navigation is disallowed. Open in a new tab if needed.', currentHref || lastKnownUrl);
      }
    } else {
      setStatus('Navigation within origin.');
      removeBlockedOverlay();
    }
    // update lastKnownUrl when readable
    lastKnownUrl = currentHref || lastKnownUrl;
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