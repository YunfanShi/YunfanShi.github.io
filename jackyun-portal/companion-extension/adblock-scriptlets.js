(function () {
  'use strict';

  // Skip MAIN-world window property injection on major SPAs, auth, payment, and
  // anti-bot/CAPTCHA hosts (e.g. X.com, Cloudflare Turnstile, Arkose Labs) where
  // modifying window globals at document_start can break hydration or trigger WAF checks.
  const SKIP_SCRIPTLET_HOSTS = [
    'x.com',
    'twitter.com',
    'twimg.com',
    'cloudflare.com',
    'arkoselabs.com',
    'funcaptcha.com',
    'hcaptcha.com',
    'recaptcha.net',
    'accounts.google.com',
    'apple.com',
    'icloud.com',
    'microsoft.com',
    'live.com',
    'microsoftonline.com',
    'github.com',
    'stripe.com',
    'paypal.com',
    'discord.com',
    'reddit.com',
    'pinterest.com',
    'openai.com',
    'chatgpt.com',
    'claude.ai',
    'bilibili.com',
    'zhihu.com',
    'seiue.com',
    'localhost',
    '127.0.0.1',
  ];

  const host = String(location.hostname || '').toLowerCase().replace(/^www\./, '');
  if (!host || SKIP_SCRIPTLET_HOSTS.some((safe) => host === safe || host.endsWith(`.${safe}`))) {
    return;
  }

  let disabled = false;
  const definedProps = [];

  const cleanupDefinedProps = () => {
    for (const prop of definedProps) {
      try { delete window[prop]; } catch {}
    }
    definedProps.length = 0;
  };

  const neutralizeAntiAdblock = () => {
    if (disabled) return;
    try {
      const noop = () => {};
      const falseFn = () => false;

      // Common global flags probed by anti-adblock scripts
      const defineConst = (prop, val) => {
        try {
          if (Object.prototype.hasOwnProperty.call(window, prop)) return;
          Object.defineProperty(window, prop, {
            configurable: true,
            get: () => (disabled ? undefined : val),
            set: () => {},
          });
          definedProps.push(prop);
        } catch {}
      };
      defineConst('canRunAds', true);
      defineConst('isAdBlockActive', false);
      defineConst('adblockDetected', false);
      defineConst('adBlockEnabled', false);

      // FuckAdBlock / BlockAdBlock stub
      const createFabStub = () => {
        const stub = {
          onDetected: () => stub,
          onNotDetected: (cb) => { if (!disabled && typeof cb === 'function') setTimeout(cb, 0); return stub; },
          on: (detected, cb) => { if (!disabled && !detected && typeof cb === 'function') setTimeout(cb, 0); return stub; },
          check: falseFn,
          emitEvent: () => stub,
          clearEvent: noop,
          setOption: () => stub,
        };
        return stub;
      };
      if (!window.fuckAdBlock) defineConst('fuckAdBlock', createFabStub());
      if (!window.blockAdBlock) defineConst('blockAdBlock', createFabStub());
      if (!window.sniffAdBlock) defineConst('sniffAdBlock', createFabStub());
      if (!window.FuckAdBlock) window.FuckAdBlock = function () { return createFabStub(); };
      if (!window.BlockAdBlock) window.BlockAdBlock = function () { return createFabStub(); };

      // Prevent YouTube video players from loading ad slots
      if (host === 'youtube.com' || host.endsWith('.youtube.com')) {
        const origParse = JSON.parse;
        JSON.parse = function (text, reviver) {
          const data = origParse.call(this, text, reviver);
          if (!disabled && data && typeof data === 'object') {
            try {
              if (Array.isArray(data.adPlacements)) data.adPlacements = [];
              if (Array.isArray(data.playerAds)) data.playerAds = [];
              if (Array.isArray(data.adSlots)) data.adSlots = [];
            } catch {}
          }
          return data;
        };
      }
    } catch {}
  };

  window.addEventListener('message', (event) => {
    if (event.source !== window || !event.data || typeof event.data !== 'object') return;
    if (event.data.type === 'JY_ADBLOCK_SCRIPTLETS_STATE') {
      disabled = event.data.enabled === false;
      if (disabled) cleanupDefinedProps();
    }
  });

  neutralizeAntiAdblock();
})();
