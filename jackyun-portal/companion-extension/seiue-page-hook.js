(() => {
  'use strict';

  if (window.__JACKYUN_SEIUE_HOOK_INSTALLED__) return;
  if (location.protocol !== 'https:') return;
  const host = location.hostname.toLowerCase();
  if (!host.endsWith('.seiue.com') || host === 'api.seiue.com' || host === 'passport.seiue.com') return;
  window.__JACKYUN_SEIUE_HOOK_INSTALLED__ = true;

  const API_ORIGIN = 'https://api.seiue.com';
  const ID_PATH_RE = /\/(?:personals|executors)\/([A-Za-z0-9_-]{1,200})\//;
  let lastSignature = '';

  function toHeaders(value) {
    try { return new Headers(value); } catch { return new Headers(); }
  }

  function isSeiueApiUrl(rawUrl) {
    try {
      const url = new URL(String(rawUrl || ''), location.href);
      return url.origin === API_ORIGIN;
    } catch {
      return false;
    }
  }

  function inspectRequest(rawUrl, headers) {
    if (!isSeiueApiUrl(rawUrl)) return;
    let url;
    try { url = new URL(String(rawUrl || ''), location.href); } catch { return; }

    const auth = headers.get('authorization') || '';
    const token = /^Bearer\s+(.+)$/i.exec(auth)?.[1]?.trim() || '';
    if (!token || token.length < 16 || token.length > 4000) return;

    const pathId = ID_PATH_RE.exec(url.pathname)?.[1] || '';
    const reflectionId = (headers.get('x-reflection-id') || pathId || '').trim();
    const schoolId = (headers.get('x-school-id') || '').trim();
    const role = (headers.get('x-role') || 'student').trim().toLowerCase();

    if (role && role !== 'student') return;
    if (!/^[A-Za-z0-9_-]{1,200}$/.test(reflectionId) || !/^[A-Za-z0-9_-]{1,200}$/.test(schoolId)) return;

    const sig = `${token}|${reflectionId}|${schoolId}`;
    if (sig === lastSignature) return;
    lastSignature = sig;

    window.postMessage(
      {
        source: 'jackyun-seiue-hook',
        type: 'TOKEN_CAPTURED',
        bundle: {
          version: 1,
          role: 'student',
          token,
          reflectionId,
          schoolId,
          schoolSite: `${location.origin}/`,
        },
      },
      location.origin,
    );
  }

  const origFetch = window.fetch;
  if (typeof origFetch === 'function') {
    window.fetch = function (input, init) {
      try {
        const rawUrl = typeof input === 'string' || input instanceof URL ? String(input) : input?.url;
        if (isSeiueApiUrl(rawUrl)) {
          const headers = toHeaders(input instanceof Request ? input.headers : undefined);
          if (init?.headers) {
            toHeaders(init.headers).forEach((v, k) => headers.set(k, v));
          }
          inspectRequest(rawUrl, headers);
        }
      } catch {
        // Never interfere with SEIUE network requests
      }
      return origFetch.apply(this, arguments);
    };
  }

  const xhrMeta = new WeakMap();
  const proto = XMLHttpRequest.prototype;
  const origOpen = proto.open;
  const origSetHeader = proto.setRequestHeader;
  const origSend = proto.send;

  proto.open = function (method, url) {
    try {
      xhrMeta.set(this, { url: String(url || ''), headers: new Headers() });
    } catch {
      // ignore
    }
    return origOpen.apply(this, arguments);
  };

  proto.setRequestHeader = function (name, value) {
    try {
      const meta = xhrMeta.get(this);
      if (meta && isSeiueApiUrl(meta.url)) {
        meta.headers.set(String(name), String(value));
      }
    } catch {
      // ignore
    }
    return origSetHeader.apply(this, arguments);
  };

  proto.send = function () {
    try {
      const meta = xhrMeta.get(this);
      if (meta) inspectRequest(meta.url, meta.headers);
      xhrMeta.delete(this);
    } catch {
      // ignore
    }
    return origSend.apply(this, arguments);
  };
})();
