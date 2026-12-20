(function () {
  'use strict';
  if (window.top !== window || !globalThis.JackYunSafeGuardRules) return;

  const rules = globalThis.JackYunSafeGuardRules;
  const hostname = rules.normalizeHost(location.hostname);
  const aiHosts = new Set(['chatgpt.com', 'chat.deepseek.com', 'claude.ai', 'gemini.google.com', 'chat.qwen.ai', 'perplexity.ai', 'notebooklm.google.com']);
  const localExemptHosts = new Set(['127.0.0.1', 'localhost']);
  let config = rules.normalizeConfig();
  let desktopFocus = null;
  let overlayHost = null;
  let desktopFocusOverlayHost = null;
  let statusHost = null;
  let translateTimer = null;
  let contentObserver = null;
  let eligibilityObserver = null;
  let eligibilityTimer = null;
  let lastReason = '';

  const send = (message) => chrome.runtime.sendMessage(message).then((response) => {
    if (!response?.ok) throw new Error(response?.error || 'SafeGuard operation failed');
    return response.result;
  });

  function pageStats() {
    const text = document.body?.innerText || document.documentElement?.innerText || '';
    return rules.languageStats(text, document.documentElement?.lang || '');
  }

  function visibleSubtitleText() {
    const selectors = [
      '[class*="subtitle" i]', '[class*="caption" i]', '[class*="danmaku" i]',
      '.ytp-caption-segment', '.bpx-player-subtitle-panel-text', '[class*="bilibili-player-video-subtitle"]',
    ];
    return [...document.querySelectorAll(selectors.join(','))]
      .filter((node) => node instanceof HTMLElement && node.offsetParent !== null)
      .map((node) => node.innerText || node.textContent || '').join(' ').slice(0, 20000);
  }

  function presentationAssessment() {
    return rules.presentationAssessment({
      pageText: document.body?.innerText || document.documentElement?.innerText || '',
      pageLang: document.documentElement?.lang || '',
      subtitleText: visibleSubtitleText(),
    });
  }

  function removeOverlay() {
    overlayHost?.remove();
    overlayHost = null;
    eligibilityObserver?.disconnect();
    eligibilityObserver = null;
    clearTimeout(eligibilityTimer);
    document.documentElement.style.removeProperty('overflow');
  }

  function removeStatus() {
    statusHost?.remove();
    statusHost = null;
  }

  function showStatus(message) {
    removeStatus();
    statusHost = document.createElement('div');
    statusHost.id = 'jackyun-safeguard-status';
    const shadow = statusHost.attachShadow({ mode: 'closed' });
    shadow.innerHTML = `<style>:host{all:initial;position:fixed;right:18px;bottom:18px;z-index:2147483646}div{max-width:340px;padding:12px 16px;border-radius:14px;background:#202124;color:#fff;font:500 13px/1.45 Arial,sans-serif;box-shadow:0 4px 18px #0005}</style><div></div>`;
    shadow.querySelector('div').textContent = message;
    (document.documentElement || document).appendChild(statusHost);
  }

  async function beginTranslation(existingSession = null) {
    const expiresAt = existingSession?.mode === 'translate' && existingSession.expiresAt > Date.now()
      ? existingSession.expiresAt
      : Date.now() + config.translationGraceMinutes * 60000;
    if (!existingSession) await send({ type: 'SAFEGUARD_SET_SESSION', payload: { hostname, mode: 'translate', expiresAt } });
    removeOverlay();
    showStatus(`SafeGuard: translate this page to English within ${config.translationGraceMinutes} minute(s). The visible text will be checked automatically.`);
    clearInterval(translateTimer);
    translateTimer = setInterval(async () => {
      const session = await send({ type: 'SAFEGUARD_GET_SESSION', hostname }).catch(() => null);
      if (!session) {
        clearInterval(translateTimer);
        removeStatus();
        return showOverlay('The page is still primarily Chinese after the translation window.', true);
      }
      if (session.mode !== 'translate') return clearInterval(translateTimer);
      const assessment = presentationAssessment();
      if (assessment.accepted) {
        clearInterval(translateTimer);
        const verifiedUntil = Date.now() + config.translatedSessionMinutes * 60000;
        await send({ type: 'SAFEGUARD_SET_SESSION', payload: { hostname, mode: 'translated', expiresAt: verifiedUntil } });
        showStatus(`${assessment.reason} This site is available for ${config.translatedSessionMinutes} minutes.`);
        setTimeout(removeStatus, 6000);
      } else if (Date.now() >= session.expiresAt) {
        clearInterval(translateTimer);
        removeStatus();
        showOverlay('The page is still primarily Chinese after the translation window.', true);
      }
    }, 3000);
  }

  async function beginStudySession(eligibility) {
    if (!eligibility.allowed) return;
    const expiresAt = Date.now() + config.studySessionMinutes * 60000;
    await send({ type: 'SAFEGUARD_SET_SESSION', payload: { hostname, mode: 'study', expiresAt } });
    removeOverlay();
    showStatus(`Study Purpose session active for ${config.studySessionMinutes} minutes. ${eligibility.reason}`);
    setTimeout(removeStatus, 7000);
  }

  function showOverlay(reason, force = false, allowBypass = true) {
    if (overlayHost && !force) return;
    removeOverlay();
    lastReason = reason;
    let eligibility = rules.studyEligibility({ hostname, title: document.title, path: location.pathname, text: document.body?.innerText || '', config });
    overlayHost = document.createElement('div');
    overlayHost.id = 'jackyun-safeguard-overlay';
    const shadow = overlayHost.attachShadow({ mode: 'closed' });
    shadow.innerHTML = `
      <style>
        :host{all:initial;position:fixed;inset:0;z-index:2147483647;color-scheme:light}
        *{box-sizing:border-box} .screen{position:fixed;inset:0;display:grid;place-items:center;padding:24px;background:#f8f9fa;color:#202124;font-family:Arial,"Noto Sans",sans-serif}
        .bar{position:absolute;inset:0 0 auto;height:60px;display:flex;align-items:center;gap:12px;padding:0 24px;background:#fff;border-bottom:1px solid #e0e0e0;color:#5f6368;font-weight:600}
        .logo{display:grid;width:28px;height:28px;place-items:center;border-radius:9px;background:#1a73e8;color:#fff}.card{width:min(560px,94vw);padding:42px;border-radius:28px;background:#fff;box-shadow:0 8px 32px #3c404326;text-align:center}
        .shield{display:grid;width:72px;height:72px;margin:0 auto 22px;place-items:center;border-radius:50%;background:#fce8e6;color:#c5221f;font-size:34px}h1{margin:0 0 14px;font-size:28px}p{margin:0;color:#5f6368;line-height:1.55}.reason{margin:22px 0;padding:11px;border-radius:10px;background:#f1f3f4;font:13px/1.45 ui-monospace,monospace;overflow-wrap:anywhere}
        .actions{display:grid;gap:10px;margin-top:20px}button{min-height:44px;padding:10px 18px;border:1px solid #dadce0;border-radius:22px;background:#fff;color:#1967d2;font-weight:700;cursor:pointer}button.primary{border-color:#0b57d0;background:#0b57d0;color:#fff}button:disabled{cursor:not-allowed;color:#9aa0a6;background:#f1f3f4}.hint{margin-top:14px;font-size:12px;color:#80868b}
      </style>
      <div class="screen"><div class="bar"><span class="logo">JY</span>JackYun Companion · English SafeGuard</div><main class="card"><div class="shield">🛡️</div><h1>先把页面变成英文</h1><p>此页面已暂停。请启动浏览器翻译或沉浸式翻译；Companion 会持续检查正文与字幕，通过后自动放行。</p><div class="reason"></div><div class="actions"><button class="primary" id="translate">开始强制翻译检查</button><button id="study">这是学习页面</button></div><p class="hint" id="study-hint"></p></main></div>`;
    shadow.querySelector('.reason').textContent = `${hostname} · ${reason}`;
    const study = shadow.querySelector('#study');
    shadow.querySelector('#translate').disabled = !allowBypass;
    const refreshStudyEligibility = () => {
      eligibility = rules.studyEligibility({ hostname, title: document.title, path: location.pathname, text: document.body?.innerText || '', config });
      study.disabled = !allowBypass || !eligibility.allowed;
      shadow.querySelector('#study-hint').textContent = allowBypass ? eligibility.reason : 'Category blocks cannot be bypassed with translation or Study Purpose.';
    };
    refreshStudyEligibility();
    if (allowBypass && document.readyState === 'loading') document.addEventListener('DOMContentLoaded', refreshStudyEligibility, { once: true });
    if (allowBypass) {
      setTimeout(refreshStudyEligibility, 2000);
      eligibilityObserver = new MutationObserver(() => {
        clearTimeout(eligibilityTimer);
        eligibilityTimer = setTimeout(refreshStudyEligibility, 500);
      });
      eligibilityObserver.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
    }
    shadow.querySelector('#translate').addEventListener('click', () => beginTranslation().catch(() => showOverlay(lastReason, true)));
    study.addEventListener('click', () => beginStudySession(eligibility).catch(() => {}));
    (document.documentElement || document).appendChild(overlayHost);
    document.documentElement.style.setProperty('overflow', 'hidden', 'important');
  }

  function matchesDesktopPattern(target, pattern, matchMode, isUrl = false) {
    if (!target || !pattern) return false;
    const t = String(target);
    const p = String(pattern).trim();
    const tLower = t.toLowerCase();
    const pLower = p.toLowerCase();
    if (matchMode === 'exact') return tLower === pLower;
    if (matchMode === 'prefix') return tLower.startsWith(pLower);
    if (matchMode === 'domain' && isUrl) {
      const cleanP = pLower.replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '');
      return hostname === cleanP || hostname.endsWith(`.${cleanP}`);
    }
    if (matchMode === 'regex') {
      try { return new RegExp(p, 'i').test(t); } catch { return false; }
    }
    return tLower.includes(pLower);
  }

  function evaluateDesktopFocusBlock(focusState) {
    if (!focusState?.active) return null;
    if (localExemptHosts.has(hostname) || hostname.endsWith('.seiue.com')) return null;
    const customEdu = Array.isArray(config.customEducationHosts) ? config.customEducationHosts : [];
    if (customEdu.some((allowed) => hostname === allowed || hostname.endsWith(`.${allowed}`))) return null;
    const currentUrl = location.href;
    const currentTitle = document.title || '';
    const allowedRules = Array.isArray(focusState.allowedRules) ? focusState.allowedRules : [];
    for (const rule of allowedRules) {
      if (matchesDesktopPattern(currentUrl, rule.pattern, rule.matchMode, true)) return null;
    }
    const blockedRules = Array.isArray(focusState.blockedRules) ? focusState.blockedRules : [];
    for (const rule of blockedRules) {
      if (rule.ruleType === 'url_block' && matchesDesktopPattern(currentUrl, rule.pattern, rule.matchMode, true)) return rule;
      if (rule.ruleType === 'title_block' && currentTitle && matchesDesktopPattern(currentTitle, rule.pattern, rule.matchMode, false)) return rule;
    }
    return null;
  }

  function removeDesktopFocusOverlay() {
    desktopFocusOverlayHost?.remove();
    desktopFocusOverlayHost = null;
    if (!overlayHost) document.documentElement.style.removeProperty('overflow');
  }

  function showDesktopFocusOverlay(focusState, matchedRule) {
    if (desktopFocusOverlayHost) return;
    removeOverlay();
    desktopFocusOverlayHost = document.createElement('div');
    desktopFocusOverlayHost.id = 'jackyun-desktop-focus-overlay';
    const shadow = desktopFocusOverlayHost.attachShadow({ mode: 'closed' });
    const remainingText = typeof focusState.remainingSec === 'number' && focusState.remainingSec > 0
      ? `剩余约 ${Math.max(1, Math.ceil(focusState.remainingSec / 60))} 分钟`
      : '专注进行中';
    shadow.innerHTML = `
      <style>
        :host{all:initial;position:fixed;inset:0;z-index:2147483647;color-scheme:light}
        *{box-sizing:border-box}
        .screen{position:fixed;inset:0;display:grid;place-items:center;padding:24px;background:#f8fafc;color:#0f172a;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Noto Sans SC",sans-serif}
        .bar{position:absolute;inset:0 0 auto;height:60px;display:flex;align-items:center;justify-content:space-between;padding:0 24px;background:#fff;border-bottom:1px solid #e2e8f0;color:#475569;font-weight:600;font-size:14px}
        .brand{display:flex;align-items:center;gap:10px}
        .logo{display:grid;width:28px;height:28px;place-items:center;border-radius:9px;background:#0f172a;color:#fff;font-size:12px;font-weight:700}
        .pill{padding:4px 10px;border-radius:999px;background:#ecfdf5;color:#047857;font-size:12px;font-weight:600}
        .card{width:min(540px,94vw);padding:40px 36px;border-radius:26px;background:#fff;box-shadow:0 12px 36px rgba(15,23,42,.12);text-align:center}
        .shield{display:grid;width:72px;height:72px;margin:0 auto 20px;place-items:center;border-radius:50%;background:#eff6ff;color:#1d4ed8;font-size:32px}
        h1{margin:0 0 12px;font-size:26px}
        p{margin:0;color:#475569;line-height:1.6;font-size:14px}
        .reason{margin:20px 0;padding:12px 14px;border-radius:12px;background:#f1f5f9;font:13px/1.5 ui-monospace,monospace;color:#334155;overflow-wrap:anywhere}
        .actions{display:flex;flex-wrap:wrap;justify-content:center;gap:10px;margin-top:20px}
        button{min-height:42px;padding:10px 18px;border:1px solid #cbd5e1;border-radius:999px;background:#fff;color:#0f172a;font-weight:600;font-size:13px;cursor:pointer}
        button.primary{border-color:#0f172a;background:#0f172a;color:#fff}
        .hint{margin-top:14px;font-size:12px;color:#64748b}
      </style>
      <div class="screen"><div class="bar"><div class="brand"><span class="logo">JY</span><span>JackYun Desktop · 专注网页拦截</span></div><span class="pill" id="focus-remaining"></span></div><main class="card"><div class="shield">🎯</div><h1>当前处于桌面端专注管控</h1><p id="focus-desc"></p><div class="reason" id="focus-rule"></div><div class="actions"><button class="primary" id="go-back">返回上一页</button><button id="add-edu-allow" hidden>加入学习白名单</button></div><p class="hint">由 JackYun Desktop 与 Companion 插件本地联动拦截，专注结束后自动恢复访问。</p></main></div>`;
    shadow.querySelector('#focus-remaining').textContent = remainingText;
    shadow.querySelector('#focus-desc').textContent = `正在执行「${focusState.label || '专注时段'}」，已为你拦截易分心网页，保持心流。`;
    shadow.querySelector('#focus-rule').textContent = `${hostname} · 命中规则：${matchedRule.label || matchedRule.pattern}`;
    shadow.querySelector('#go-back').addEventListener('click', () => {
      if (history.length > 1) history.back();
      else window.close();
    });
    const allowBtn = shadow.querySelector('#add-edu-allow');
    if (!focusState.strict) {
      allowBtn.hidden = false;
      allowBtn.addEventListener('click', async () => {
        try {
          const nextHosts = [...new Set([...(config.customEducationHosts || []), hostname])];
          config = await send({ type: 'SAFEGUARD_SAVE_CONFIG', payload: { customEducationHosts: nextHosts } });
          removeDesktopFocusOverlay();
        } catch {}
      });
    }
    (document.documentElement || document).appendChild(desktopFocusOverlayHost);
    document.documentElement.style.setProperty('overflow', 'hidden', 'important');
    send({
      type: 'DESKTOP_FOCUS_LOG_BLOCK',
      payload: { url: location.href, title: document.title || '', ruleLabel: matchedRule.label || matchedRule.pattern },
    }).catch(() => {});
  }

  function applyDesktopFocusGuard(focusState) {
    desktopFocus = focusState || null;
    const hit = evaluateDesktopFocusBlock(desktopFocus);
    if (hit) {
      showDesktopFocusOverlay(desktopFocus, hit);
      return true;
    }
    removeDesktopFocusOverlay();
    return false;
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.desktopFocus) {
      applyDesktopFocusGuard(changes.desktopFocus.newValue);
    }
  });

  async function inspect() {
    if (localExemptHosts.has(hostname) || hostname.endsWith('.seiue.com')) return;
    const [savedConfig, session, focusState] = await Promise.all([
      send({ type: 'SAFEGUARD_GET_CONFIG' }),
      send({ type: 'SAFEGUARD_GET_SESSION', hostname }),
      send({ type: 'DESKTOP_FOCUS_GET' }).catch(() => null),
    ]);
    config = rules.normalizeConfig(savedConfig);
    if (applyDesktopFocusGuard(focusState)) return;

    // AI chat pages routinely contain Chinese prompts and answers. Blocking or
    // translating them can break the Companion composer and response reader.
    if ([...aiHosts].some((host) => hostname === host || hostname.endsWith(`.${host}`))) return;
    if (!config.enabled) return;
    const category = rules.categoryReason(hostname, config);
    if (category) return showOverlay(`Blocked category: ${category}`, false, false);
    if (!config.blockChinese) return;
    const education = rules.studyEligibility({ hostname, title: document.title, path: location.pathname, text: document.body?.innerText || '', config });
    if (config.excludeEducation && education.allowed) return;
    if (session?.expiresAt > Date.now()) {
      if (session.mode === 'translate') beginTranslation(session).catch(() => {});
      return;
    }
    if (rules.isLikelyChineseHost(hostname)) return showOverlay('Chinese website detected');
    const detectContent = () => {
      if (!overlayHost && !desktopFocusOverlayHost && rules.isChineseContent(pageStats())) {
        contentObserver?.disconnect();
        showOverlay('Chinese page content detected');
      }
    };
    const watchContent = () => {
      detectContent();
      if (overlayHost || desktopFocusOverlayHost || contentObserver) return;
      let scanTimer = null;
      contentObserver = new MutationObserver(() => {
        clearTimeout(scanTimer);
        scanTimer = setTimeout(detectContent, 500);
      });
      contentObserver.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watchContent, { once: true });
    else watchContent();
  }

  inspect().catch(() => {});
})();
