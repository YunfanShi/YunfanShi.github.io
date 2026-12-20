(function () {
  'use strict';

  const CORE_SELECTORS = [
    'ins.adsbygoogle',
    '[id="google_ads_iframe"]',
    '[id^="google_ads_iframe_"]',
    '[id^="div-gpt-ad-"]',
    '[data-ad-slot]',
    '[data-ad-client]',
    '[data-ad-unit]',
    '[aria-label="广告"]',
    '[aria-label="Advertisement"]',
    '[aria-label="Sponsored"]',
    '[class~="advertisement"]',
    '[class~="advertising"]',
    '[class~="sponsored-content"]',
    '[id="ad-container"]',
    '[id="ad-wrapper"]',
    '[class="ad-container"]',
    '[class="ad-wrapper"]',
    'iframe[src*="doubleclick.net"]',
    'iframe[src*="googlesyndication.com"]',
    'iframe[src*="cpro.baidu.com"]',
    'iframe[src*="pos.baidu.com"]',
  ];

  const EXTRA_SELECTORS = [
    '[data-advertisement]',
    '[data-advertiser]',
    '[data-sponsored]',
    '[data-testid="ad"]',
    '.ad-banner',
    '.ad-slot',
    '.ad-unit',
    '.ad-placeholder',
    '.advertisement-banner',
    '.sponsor-banner',
    '.sponsored-post',
    '.native-ad',
    '.promoted-link',
    '.taboola-widget',
    '.OUTBRAIN',
    '#taboola-below-article-thumbnails',
    'div[id^="taboola-"]',
  ];

  // EasyList China / CJX / anti-AD cosmetic selectors
  const CHINA_SELECTORS = [
    '#BAIDU_DUP_wrapper_u',
    '[id^="BAIDU_DUP_wrapper_"]',
    '[class^="ec-ad"]',
    '[class*=" ec-ad"]',
    '.ec_ad_results',
    '.ec_wise_ad',
    '#content_left > div[data-placeid]',
    '.csdn-toolbar-creative-mp',
    '.recommend-ad-box',
    '[id^="kp_box_"]',
    '.mediav_ad',
    '.TopstoryItem--advertCard',
    '.AdblockBanner',
    '.bili-dyn-item--ad',
    '.video-ad-creative-card',
    '.ad-report',
    '.pop-live-small-mode',
  ];

  // Non-blocking cookie banners only (never hide mandatory CMP consent dialogs
  // that freeze scrolling or gate page rendering when not consented).
  const ANNOYANCE_SELECTORS = [
    '#onetrust-banner-sdk',
    '.cc-window',
    '#cookie-law-info-bar',
    '.cookie-notice-container',
    '.osano-cm-window',
  ];

  const VIDEO_SELECTORS = [
    '.video-ads',
    '.ytp-ad-module',
    '.ytp-ad-overlay-container',
    '.ytp-ad-player-overlay',
    'ytd-display-ad-renderer',
    'ytd-promoted-sparkles-web-renderer',
    'ytd-ad-slot-renderer',
    'ytd-in-feed-ad-layout-renderer',
    'ytd-banner-promo-renderer',
    '#masthead-ad',
    '#player-ads',
  ];

  // Critical auth / CAPTCHA / anti-bot hosts where cosmetic CSS & DOM touches must stay off
  const COSMETIC_EXEMPT_HOSTS = [
    'challenges.cloudflare.com',
    'turnstile.cloudflare.com',
    'arkoselabs.com',
    'funcaptcha.com',
    'hcaptcha.com',
    'recaptcha.net',
    'accounts.google.com',
    'appleid.apple.com',
    'login.microsoftonline.com',
    'login.live.com',
  ];

  function normalizeHost(value) {
    return String(value || '').toLowerCase().replace(/^www\./, '');
  }

  function matchesAllowedHost(host, allowlist) {
    return allowlist.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
  }

  function parseCustomCosmeticRules(rulesText, host, { requireDomainScope = false } = {}) {
    const selectors = [];
    for (const rawLine of String(rulesText || '').split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('!') || line.startsWith('[')) continue;
      const hashIdx = line.indexOf('##');
      if (hashIdx === -1 || line.includes('#@#')) continue;
      const domainPart = line.slice(0, hashIdx).trim();
      const selector = line.slice(hashIdx + 2).trim();
      if (!selector || selector.startsWith('+js(')) continue;
      if (/placementtracking/i.test(selector)) continue;
      if (!domainPart) {
        if (!requireDomainScope) selectors.push(selector);
        continue;
      }
      const domains = domainPart.split(',').map((d) => d.trim().toLowerCase()).filter(Boolean);
      const excluded = domains.some((d) => d.startsWith('~') && (host === d.slice(1) || host.endsWith(`.${d.slice(1)}`)));
      if (excluded) continue;
      const positives = domains.filter((d) => !d.startsWith('~'));
      if (!positives.length) {
        if (!requireDomainScope) selectors.push(selector);
      } else if (positives.some((d) => host === d || host.endsWith(`.${d}`))) {
        selectors.push(selector);
      }
    }
    return selectors;
  }

  let cosmeticHits = 0;
  let reportedHits = 0;
  function reportHits(delta) {
    if (delta <= 0) return;
    cosmeticHits += delta;
    if (cosmeticHits - reportedHits >= 1) {
      reportedHits = cosmeticHits;
      chrome.runtime.sendMessage({ type: 'ADBLOCK_REPORT_COSMETIC', count: cosmeticHits }).catch(() => {});
    }
  }

  function installYouTubeAdSkipper() {
    if (!location.hostname.endsWith('youtube.com')) return;
    const handleAds = () => {
      const skipBtn = document.querySelector(
        '.ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button, button[id^="skip-button"]'
      );
      if (skipBtn instanceof HTMLElement) {
        skipBtn.click();
        reportHits(1);
      }
      const player = document.querySelector('#movie_player');
      const video = document.querySelector('video.html5-main-video');
      if (player?.classList.contains('ad-showing') && video instanceof HTMLVideoElement) {
        if (!video.muted) video.muted = true;
        if (Number.isFinite(video.duration) && video.duration > 0 && video.duration < 300) {
          video.currentTime = Math.max(video.currentTime, video.duration - 0.15);
        } else {
          video.playbackRate = 16;
        }
        reportHits(1);
      }
    };
    const observer = new MutationObserver(handleAds);
    const start = () => {
      handleAds();
      if (document.body) observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    };
    if (document.body) start();
    else document.addEventListener('DOMContentLoaded', start, { once: true });
  }

  function restoreCookieScrollLock() {
    const html = document.documentElement;
    const body = document.body;
    for (const el of [html, body]) {
      if (!el) continue;
      const cls = String(el.className || '');
      if (/\b(?:onetrust-pc-dark-filter|didomi-popup-open|qc-cmp2-showing|cookie-consent-open|cmp-open)\b/i.test(cls)) {
        el.style.setProperty('overflow', 'auto', 'important');
      }
    }
  }

  // Interactive Element Picker (uBO / QuietPage inspired)
  let pickerActive = false;
  function buildCssSelector(el) {
    if (!(el instanceof Element) || el === document.body || el === document.documentElement) return '';
    if (el.id && !/^\d/.test(el.id) && !el.id.includes(':')) return `#${CSS.escape(el.id)}`;
    const tag = el.tagName.toLowerCase();
    const classes = [...el.classList]
      .filter((c) => c && !c.startsWith('jy-') && !/^\d/.test(c) && c.length <= 40)
      .slice(0, 2)
      .map((c) => `.${CSS.escape(c)}`)
      .join('');
    if (classes && document.querySelectorAll(`${tag}${classes}`).length <= 8) return `${tag}${classes}`;
    const parent = el.parentElement;
    if (!parent || parent === document.documentElement) return tag + classes;
    const idx = [...parent.children].filter((c) => c.tagName === el.tagName).indexOf(el) + 1;
    const parentSel = parent.id ? `#${CSS.escape(parent.id)}` : parent.tagName.toLowerCase();
    return `${parentSel} > ${tag}${classes}:nth-of-type(${idx})`;
  }

  function startElementPicker() {
    if (pickerActive || !document.body) return;
    pickerActive = true;
    const host = normalizeHost(location.hostname);
    let targetEl = null;
    let currentSelector = '';

    const overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;pointer-events:none;z-index:2147483646;border:2px solid #16a34a;background:rgba(22,163,74,0.18);border-radius:4px;transition:all .06s ease;display:none';
    const panel = document.createElement('div');
    panel.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483647;width:320px;padding:12px;border-radius:14px;background:#111827;color:#f8fafc;border:1px solid rgba(255,255,255,.15);box-shadow:0 16px 40px rgba(0,0,0,.45);font:12px/1.45 system-ui,-apple-system,sans-serif';
    panel.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">
        <strong style="font-size:13px">JackYun 元素屏蔽选择器</strong>
        <button id="jy-pk-move" type="button" style="border:1px solid #334155;background:#1e293b;color:#cbd5e1;border-radius:6px;padding:2px 8px;cursor:pointer;font-size:11px">移动面板</button>
      </div>
      <div id="jy-pk-sel" style="padding:6px 8px;border-radius:8px;background:#0f172a;color:#86efac;font:11px ui-monospace,monospace;word-break:break-all;margin-bottom:8px">移动鼠标点击网页上的广告元素…</div>
      <div style="display:flex;gap:6px">
        <button id="jy-pk-parent" type="button" style="flex:1;padding:6px;border-radius:8px;border:1px solid #334155;background:#1e293b;color:#e2e8f0;cursor:pointer">扩大父级</button>
        <button id="jy-pk-save" type="button" style="flex:1;padding:6px;border-radius:8px;border:0;background:#16a34a;color:#fff;font-weight:700;cursor:pointer" disabled>屏蔽并保存</button>
        <button id="jy-pk-cancel" type="button" style="padding:6px 10px;border-radius:8px;border:1px solid #334155;background:#1e293b;color:#fca5a5;cursor:pointer">取消</button>
      </div>
    `;
    document.documentElement.append(overlay, panel);

    const selBox = panel.querySelector('#jy-pk-sel');
    const saveBtn = panel.querySelector('#jy-pk-save');
    const updateHighlight = (el) => {
      if (!el || panel.contains(el) || el === overlay) return;
      targetEl = el;
      const rect = el.getBoundingClientRect();
      overlay.style.display = 'block';
      overlay.style.left = `${rect.left}px`;
      overlay.style.top = `${rect.top}px`;
      overlay.style.width = `${rect.width}px`;
      overlay.style.height = `${rect.height}px`;
      currentSelector = buildCssSelector(el);
      selBox.textContent = currentSelector ? `${host}##${currentSelector}` : '无法生成选择器';
      saveBtn.disabled = !currentSelector;
    };

    const cleanup = () => {
      pickerActive = false;
      document.removeEventListener('mousemove', onMove, true);
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('keydown', onKey, true);
      overlay.remove();
      panel.remove();
    };
    const onMove = (e) => {
      if (panel.contains(e.target)) return;
      updateHighlight(e.target);
    };
    const onClick = (e) => {
      if (panel.contains(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
      updateHighlight(e.target);
    };
    const onKey = (e) => { if (e.key === 'Escape') cleanup(); };

    document.addEventListener('mousemove', onMove, true);
    document.addEventListener('click', onClick, true);
    document.addEventListener('keydown', onKey, true);

    panel.querySelector('#jy-pk-move').addEventListener('click', () => {
      const atBottom = panel.style.bottom === '16px';
      panel.style.bottom = atBottom ? 'auto' : '16px';
      panel.style.top = atBottom ? '16px' : 'auto';
    });
    panel.querySelector('#jy-pk-parent').addEventListener('click', () => {
      if (targetEl?.parentElement && targetEl.parentElement !== document.body) {
        updateHighlight(targetEl.parentElement);
      }
    });
    panel.querySelector('#jy-pk-cancel').addEventListener('click', cleanup);
    saveBtn.addEventListener('click', async () => {
      if (!currentSelector) return;
      const rule = `${host}##${currentSelector}`;
      await chrome.runtime.sendMessage({ type: 'ADBLOCK_ADD_CUSTOM_RULE', rule }).catch(() => {});
      const style = document.createElement('style');
      style.textContent = `${currentSelector} { display: none !important; }`;
      (document.head || document.documentElement).append(style);
      reportHits(1);
      cleanup();
    });
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === 'ADBLOCK_START_PICKER') {
      startElementPicker();
      sendResponse({ ok: true });
      return true;
    }
    return false;
  });

  // Anti-adblock wall detector: if scriptlets couldn't fully bypass a site's wall,
  // offer a non-intrusive one-click temporary pause or permanent allowlist.
  const ANTI_ADBLOCK_REGEX = /(?:disable\s+(?:your\s+)?ad[\s-]?block|turn\s+off\s+(?:your\s+)?ad[\s-]?block|ad[\s-]?blocker?\s+(?:detected|enabled|is\s+on)|whitelist\s+(?:this\s+)?(?:site|us|our\s+site)|pause\s+(?:your\s+)?ad[\s-]?block|using\s+an?\s+ad[\s-]?block|检测到.*?(?:广告拦截|广告屏蔽|屏蔽插件|adblock)|(?:关闭|暂停|停用|禁用).*?(?:广告拦截|广告屏蔽|去广告|拦截插件)|(?:广告拦截|广告屏蔽).*?(?:影响访问|无法访问|加入白名单|请关闭|请暂停))/i;
  const ANTI_ADBLOCK_SELECTOR = [
    '[role="dialog"]',
    '[role="alertdialog"]',
    '[aria-modal="true"]',
    'dialog[open]',
    '.fc-ab-root',
    '.fc-dialog-container',
    '[id*="adblock" i]',
    '[class*="adblock" i]',
    '[id*="anti-ad" i]',
    '[class*="anti-ad" i]',
    '[class*="modal" i]',
    '[class*="overlay" i]',
    '[class*="popup" i]',
  ].join(',');

  function showAntiAdblockToast(host) {
    if (document.getElementById('jackyun-antiadblock-toast') || !document.documentElement) return;
    const toast = document.createElement('div');
    toast.id = 'jackyun-antiadblock-toast';
    toast.style.cssText = 'position:fixed;right:18px;bottom:18px;z-index:2147483647;width:336px;max-width:calc(100vw - 32px);padding:14px 15px;border-radius:14px;background:rgba(15,23,42,0.96);backdrop-filter:blur(12px);color:#f8fafc;border:1px solid rgba(148,163,184,0.28);box-shadow:0 18px 44px rgba(0,0,0,0.48);font:12.5px/1.5 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;text-align:left';
    toast.innerHTML = `
      <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:10px;margin-bottom:6px">
        <div>
          <div style="font-size:11px;letter-spacing:.04em;color:#38bdf8;font-weight:700">JACKYUN 净网助手</div>
          <strong style="font-size:13.5px;color:#fff;display:block;margin-top:2px">检测到此网站存在反广告拦截提示</strong>
        </div>
        <button id="jy-aab-close" type="button" aria-label="忽略" style="border:0;background:transparent;color:#94a3b8;font-size:16px;line-height:1;cursor:pointer;padding:2px 4px">×</button>
      </div>
      <p style="margin:0 0 11px;color:#cbd5e1;font-size:12px">已尝试自动绕过，但 <span style="color:#fff;font-weight:600"></span> 仍弹出限制。你可以暂停一次以便正常访问（重启浏览器自动恢复）：</p>
      <div style="display:flex;gap:7px">
        <button id="jy-aab-once" type="button" style="flex:1.25;padding:7px 10px;border-radius:9px;border:0;background:#0ea5e9;color:#fff;font-weight:700;font-size:12px;cursor:pointer">在此网站暂停一次</button>
        <button id="jy-aab-perm" type="button" style="flex:1;padding:7px 9px;border-radius:9px;border:1px solid rgba(148,163,184,0.35);background:rgba(30,41,59,0.9);color:#e2e8f0;font-weight:600;font-size:12px;cursor:pointer">永久放行</button>
      </div>
    `;
    const hostSpan = toast.querySelector('p span');
    if (hostSpan) hostSpan.textContent = host;
    document.documentElement.append(toast);

    toast.querySelector('#jy-aab-close')?.addEventListener('click', () => toast.remove());
    toast.querySelector('#jy-aab-once')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = '正在暂停并刷新…';
      await chrome.runtime.sendMessage({ type: 'ADBLOCK_PAUSE_SITE_ONCE', hostname: host }).catch(() => {});
      location.reload();
    });
    toast.querySelector('#jy-aab-perm')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = '正在放行并刷新…';
      await chrome.runtime.sendMessage({ type: 'ADBLOCK_ALLOW_SITE_PERMANENT', hostname: host }).catch(() => {});
      location.reload();
    });
  }

  function looksLikeAntiAdblockOverlay(el) {
    if (!(el instanceof HTMLElement)) return false;
    if (el.id === 'jackyun-antiadblock-toast' || el.closest('#jackyun-antiadblock-toast')) return false;
    const text = (el.innerText || '').trim();
    if (text.length < 12 || text.length > 1500) return false;
    if (!ANTI_ADBLOCK_REGEX.test(text)) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width < 180 || rect.height < 80) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity || '1') < 0.1) return false;
    const isDialog = el.matches('[role="dialog"], [role="alertdialog"], [aria-modal="true"], dialog[open], .fc-ab-root, .fc-dialog-container');
    const zIndex = Number.parseInt(style.zIndex || '0', 10) || 0;
    const isFixedOverlay = (style.position === 'fixed' || style.position === 'sticky') && zIndex >= 10;
    const isExplicitAbBox = /adblock|anti-ad|fc-ab/i.test(`${el.id} ${el.className}`);
    return isDialog || isFixedOverlay || isExplicitAbBox;
  }

  function installAntiAdblockWallDetector(host) {
    if (window.top !== window || !host) return;
    let prompted = false;
    let scanTimer = null;

    const scan = () => {
      if (prompted || !document.body) return;
      const candidates = document.querySelectorAll(ANTI_ADBLOCK_SELECTOR);
      for (const el of candidates) {
        if (looksLikeAntiAdblockOverlay(el)) {
          prompted = true;
          observer.disconnect();
          showAntiAdblockToast(host);
          return;
        }
      }
      const bodyStyle = window.getComputedStyle(document.body);
      if (bodyStyle.overflow === 'hidden') {
        for (const child of document.body.children) {
          if (looksLikeAntiAdblockOverlay(child)) {
            prompted = true;
            observer.disconnect();
            showAntiAdblockToast(host);
            return;
          }
        }
      }
    };

    const scheduleScan = () => {
      if (prompted || scanTimer) return;
      scanTimer = setTimeout(() => {
        scanTimer = null;
        scan();
      }, 450);
    };

    const observer = new MutationObserver(scheduleScan);
    const start = () => {
      setTimeout(scan, 1600);
      setTimeout(scan, 4200);
      if (document.body) {
        observer.observe(document.body, { childList: true, subtree: true });
        setTimeout(() => observer.disconnect(), 16000);
      }
    };

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
    else start();
  }

  const host = normalizeHost(location.hostname);
  if (matchesAllowedHost(host, COSMETIC_EXEMPT_HOSTS)) {
    window.postMessage({ type: 'JY_ADBLOCK_SCRIPTLETS_STATE', enabled: false }, '*');
    return;
  }

  Promise.all([
    chrome.storage.local.get(['adblock']).catch(() => ({})),
    chrome.runtime.sendMessage({ type: 'ADBLOCK_GET_SITE_STATE', hostname: host }).catch(() => null),
  ]).then(([{ adblock }, siteResp]) => {
    const config = {
      enabled: true,
      privacy: true,
      cosmetic: true,
      chinaAds: true,
      annoyances: true,
      videoAds: true,
      antiAdblock: true,
      customRules: '',
      subscribedRules: '',
      ...(adblock || {}),
    };
    const allowlist = Array.isArray(config.siteAllowlist) ? config.siteAllowlist.map(normalizeHost) : [];
    const allowlisted = matchesAllowedHost(host, allowlist);
    const tempPaused = Boolean(siteResp?.ok && siteResp?.result?.tempPaused);
    const active = Boolean(config.enabled && !allowlisted && !tempPaused);

    // Notify MAIN-world scriptlets whether to stay active
    window.postMessage({ type: 'JY_ADBLOCK_SCRIPTLETS_STATE', enabled: active && config.antiAdblock !== false }, '*');
    if (!active) return;

    if (config.cosmetic) {
      const customSelectors = [
        ...parseCustomCosmeticRules(config.customRules, host),
        ...parseCustomCosmeticRules(config.subscribedRules, host, { requireDomainScope: true }),
      ];
      const allSelectors = [
        ...CORE_SELECTORS,
        ...(config.privacy ? EXTRA_SELECTORS : []),
        ...(config.chinaAds !== false ? CHINA_SELECTORS : []),
        ...(config.annoyances !== false ? ANNOYANCE_SELECTORS : []),
        ...(config.videoAds !== false ? VIDEO_SELECTORS : []),
        ...customSelectors,
      ];

      const style = document.createElement('style');
      style.id = 'jackyun-adblock-cosmetic';
      style.textContent = `${allSelectors.join(',')} { display: none !important; visibility: hidden !important; }`;
      (document.head || document.documentElement).append(style);

      // Hide matched ad containers via CSS instead of element.remove() so React / Next.js
      // SPAs (such as X.com) never crash with NotFoundError during virtual DOM reconciliation.
      const cleanDom = () => {
        let hidden = 0;
        for (const element of document.querySelectorAll('aside, ins, iframe, [role="complementary"]')) {
          if (!(element instanceof HTMLElement) || element.getAttribute('data-jy-ad-hidden') === '1') continue;
          const label = (element.getAttribute('aria-label') || element.getAttribute('title') || '').trim().toLowerCase();
          if (['广告', '推广', '赞助', 'advertisement', 'sponsored'].includes(label)) {
            element.style.setProperty('display', 'none', 'important');
            element.setAttribute('data-jy-ad-hidden', '1');
            hidden += 1;
          }
        }
        if (config.annoyances !== false) restoreCookieScrollLock();
        if (hidden > 0) reportHits(hidden);
      };

      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', cleanDom, { once: true });
      else cleanDom();
    }

    if (config.videoAds !== false) {
      installYouTubeAdSkipper();
    }

    if (config.antiAdblock !== false) {
      installAntiAdblockWallDetector(host);
    }
  }).catch(() => {});
})();
