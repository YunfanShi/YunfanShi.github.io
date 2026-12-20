(() => {
  'use strict';

  if (window.__JACKYUN_SEIUE_BRIDGE_INSTALLED__) return;
  window.__JACKYUN_SEIUE_BRIDGE_INSTALLED__ = true;

  let toastTimer = 0;

  function showToast(text, isError = false) {
    if (!document.documentElement) return;
    let host = document.getElementById('jy-companion-seiue-toast');
    if (!host) {
      host = document.createElement('div');
      host.id = 'jy-companion-seiue-toast';
      host.style.cssText =
        'position:fixed;right:16px;bottom:16px;z-index:2147483647;pointer-events:none;font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text",system-ui,sans-serif;';
      document.documentElement.appendChild(host);
    }
    host.textContent = text;
    host.style.padding = '9px 14px';
    host.style.borderRadius = '999px';
    host.style.fontSize = '12px';
    host.style.fontWeight = '600';
    host.style.color = '#ffffff';
    host.style.background = isError ? 'rgba(185,28,28,0.92)' : 'rgba(15,23,42,0.92)';
    host.style.border = isError ? '1px solid rgba(252,165,165,0.45)' : '1px solid rgba(52,211,153,0.45)';
    host.style.boxShadow = '0 10px 28px rgba(0,0,0,0.32)';
    host.style.opacity = '1';
    host.style.transition = 'opacity 220ms ease';

    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      if (host) host.style.opacity = '0';
    }, 3600);
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window || event.origin !== location.origin) return;
    const data = event.data;
    if (!data || data.source !== 'jackyun-seiue-hook' || data.type !== 'TOKEN_CAPTURED' || !data.bundle) return;

    chrome.runtime.sendMessage({ type: 'SEIUE_TOKEN_CAPTURED', bundle: data.bundle }, (response) => {
      if (chrome.runtime.lastError || !response) return;
      if (response.ok && response.result?.synced && !response.result?.skippedDuplicate) {
        const count = Number(response.result.syncedLessons || 0);
        showToast(
          count > 0
            ? `✓ JackYun Companion 已自动续期 SEIUE 并同步 ${count} 节课`
            : '✓ JackYun Companion 已自动更新 SEIUE Token',
        );
      }
    });
  });
})();
