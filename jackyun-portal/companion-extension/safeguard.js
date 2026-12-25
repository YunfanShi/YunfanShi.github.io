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
  let desktopFocusShadow = null;
  let desktopFocusTickTimer = null;
  let desktopFocusEndsAt = null;
  let desktopFocusInitialSec = null;
  let desktopFocusKeyHandler = null;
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

  function formatCountdown(totalSeconds) {
    const sec = Math.max(0, Math.floor(Number(totalSeconds) || 0));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    const pad = (n) => String(n).padStart(2, '0');
    return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
  }

  function bumpInterceptCount(focusLabel) {
    const key = `jy_focus_intercepts:${new Date().toISOString().slice(0, 10)}:${String(focusLabel || 'focus').slice(0, 48)}`;
    try {
      const next = Math.max(0, Number(sessionStorage.getItem(key) || 0)) + 1;
      sessionStorage.setItem(key, String(next));
      return next;
    } catch {
      return 1;
    }
  }

  function computeEndsAt(focusState) {
    if (typeof focusState?.endsAt === 'number' && focusState.endsAt > Date.now()) {
      return focusState.endsAt;
    }
    if (typeof focusState?.remainingSec === 'number' && focusState.remainingSec > 0) {
      const syncedAt = typeof focusState.syncedAt === 'number' ? focusState.syncedAt : Date.now();
      return syncedAt + focusState.remainingSec * 1000;
    }
    return null;
  }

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
    shadow.innerHTML = `<style>
      :host{all:initial;position:fixed;right:20px;bottom:20px;z-index:2147483646}
      .toast{max-width:340px;padding:11px 15px;border-radius:10px;background:#111;border:1px solid rgba(255,255,255,.12);color:#e5e5e5;font:500 12.5px/1.45 -apple-system,BlinkMacSystemFont,"SF Pro Text","PingFang SC",sans-serif;box-shadow:0 12px 32px rgba(0,0,0,.45)}
    </style><div class="toast"></div>`;
    shadow.querySelector('.toast').textContent = message;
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
        :host{all:initial;position:fixed;inset:0;z-index:2147483647;color-scheme:dark}
        *{box-sizing:border-box}
        .screen{
          position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;
          padding:32px;background:#000;color:#fff;
          font-family:-apple-system,BlinkMacSystemFont,"SF Pro Display","PingFang SC","Helvetica Neue",sans-serif;
          -webkit-font-smoothing:antialiased;text-align:center;
        }
        .wrap{width:min(460px,92vw)}
        .meta{font-size:12px;color:rgba(255,255,255,.42);margin-bottom:20px;font-family:ui-monospace,"SF Mono",Menlo,monospace}
        h1{margin:0 0 14px;font-size:32px;font-weight:600;letter-spacing:-.03em;color:#fff}
        p{margin:0;color:rgba(255,255,255,.55);line-height:1.65;font-size:14px}
        .actions{display:flex;flex-wrap:wrap;justify-content:center;gap:12px;margin-top:34px}
        button{
          height:42px;padding:0 24px;border-radius:999px;border:1px solid rgba(255,255,255,.18);
          background:transparent;color:rgba(255,255,255,.82);font-size:13.5px;font-weight:500;cursor:pointer;
          transition:background .15s ease,color .15s ease,border-color .15s ease;
        }
        button:hover:not(:disabled){border-color:rgba(255,255,255,.45);color:#fff}
        button.primary{border-color:#fff;background:#fff;color:#000;font-weight:600}
        button.primary:hover:not(:disabled){background:#e5e5e5}
        button:disabled{cursor:not-allowed;opacity:.3}
        .hint{margin-top:20px;font-size:12px;color:rgba(255,255,255,.32)}
      </style>
      <div class="screen">
        <main class="wrap">
          <div class="meta" id="sg-meta"></div>
          <h1>先将此页面切换为英文</h1>
          <p>请开启浏览器翻译或沉浸式翻译，通过英文检测后自动放行。</p>
          <div class="actions">
            <button class="primary" id="translate">开始翻译检查</button>
            <button id="study">这是学习页面</button>
          </div>
          <p class="hint" id="study-hint"></p>
        </main>
      </div>`;
    shadow.querySelector('#sg-meta').textContent = `${hostname} · ${reason}`;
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
    clearInterval(desktopFocusTickTimer);
    desktopFocusTickTimer = null;
    if (desktopFocusKeyHandler) {
      window.removeEventListener('keydown', desktopFocusKeyHandler, true);
      desktopFocusKeyHandler = null;
    }
    desktopFocusOverlayHost?.remove();
    desktopFocusOverlayHost = null;
    desktopFocusShadow = null;
    desktopFocusEndsAt = null;
    desktopFocusInitialSec = null;
    if (!overlayHost) document.documentElement.style.removeProperty('overflow');
  }

  function updateDesktopFocusClock() {
    if (!desktopFocusShadow) return;
    const clockEl = desktopFocusShadow.querySelector('#focus-clock');
    const barEl = desktopFocusShadow.querySelector('#focus-bar-fill');
    if (!clockEl) return;

    if (desktopFocusEndsAt) {
      const remSec = Math.max(0, Math.ceil((desktopFocusEndsAt - Date.now()) / 1000));
      clockEl.textContent = formatCountdown(remSec);
      if (barEl && desktopFocusInitialSec && desktopFocusInitialSec > 0) {
        const pct = Math.max(0, Math.min(100, (remSec / desktopFocusInitialSec) * 100));
        barEl.style.width = `${pct.toFixed(2)}%`;
      }
      if (remSec === 0) {
        send({ type: 'DESKTOP_FOCUS_GET' }).then((latest) => {
          if (latest) applyDesktopFocusGuard(latest);
        }).catch(() => {});
      }
    } else {
      clockEl.textContent = '专注中';
      if (barEl) barEl.style.width = '100%';
    }
  }

  function showDesktopFocusOverlay(focusState, matchedRule) {
    const nextEndsAt = computeEndsAt(focusState);
    if (desktopFocusOverlayHost && desktopFocusShadow) {
      if (nextEndsAt) desktopFocusEndsAt = nextEndsAt;
      const missionEl = desktopFocusShadow.querySelector('#focus-mission');
      if (missionEl) missionEl.textContent = focusState.label || '专注时段';
      updateDesktopFocusClock();
      return;
    }

    removeOverlay();
    desktopFocusEndsAt = nextEndsAt;
    desktopFocusInitialSec = typeof focusState.totalSec === 'number' && focusState.totalSec > 0
      ? focusState.totalSec
      : (typeof focusState.remainingSec === 'number' && focusState.remainingSec > 0 ? Math.max(focusState.remainingSec, 2700) : 2700);

    const interceptCount = bumpInterceptCount(focusState.label);
    const isStrict = Boolean(focusState.strict);
    const missionLabel = focusState.label || '专注时段';

    desktopFocusOverlayHost = document.createElement('div');
    desktopFocusOverlayHost.id = 'jackyun-desktop-focus-overlay';
    const shadow = desktopFocusOverlayHost.attachShadow({ mode: 'closed' });
    desktopFocusShadow = shadow;

    shadow.innerHTML = `
      <style>
        :host{all:initial;position:fixed;inset:0;z-index:2147483647;color-scheme:dark}
        *{box-sizing:border-box}
        @keyframes fadeIn{from{opacity:0;transform:scale(.985)}to{opacity:1;transform:scale(1)}}
        @keyframes driftA{0%,100%{transform:translate3d(0,0,0) scale(1)}50%{transform:translate3d(34px,24px,0) scale(1.08)}}
        @keyframes driftB{0%,100%{transform:translate3d(0,0,0) scale(1)}50%{transform:translate3d(-32px,-26px,0) scale(1.06)}}
        @keyframes pulseDot{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.45;transform:scale(.82)}}
        .screen{
          position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;
          padding:40px 24px 72px;overflow:hidden;
          background:#09090d;
          color:#f5f5f7;
          font-family:-apple-system,BlinkMacSystemFont,"SF Pro Display","SF Pro Text","PingFang SC",sans-serif;
          -webkit-font-smoothing:antialiased;
          user-select:none;-webkit-user-select:none;
        }
        .orb{position:fixed;border-radius:9999px;pointer-events:none;filter:blur(110px);will-change:transform}
        .orb-a{width:min(620px,92vw);height:min(620px,92vw);left:-140px;top:-160px;background:radial-gradient(circle,rgba(79,70,229,.42),rgba(59,130,246,.14) 52%,transparent 74%);animation:driftA 18s ease-in-out infinite}
        .orb-b{width:min(640px,94vw);height:min(640px,94vw);right:-160px;bottom:-180px;background:radial-gradient(circle,rgba(124,58,237,.36),rgba(56,189,248,.12) 52%,transparent 74%);animation:driftB 22s ease-in-out infinite}
        .top-line{
          position:fixed;inset:0 0 auto;height:2.5px;background:rgba(255,255,255,.07);z-index:2;
        }
        .top-fill{
          height:100%;width:100%;
          background:linear-gradient(90deg,#60a5fa,#818cf8,#a78bfa);
          box-shadow:0 0 14px rgba(96,165,250,.55);
          transition:width .9s linear;
        }
        .card{
          position:relative;z-index:1;
          display:flex;flex-direction:column;align-items:center;text-align:center;
          width:min(540px,92vw);padding:46px 36px 40px;border-radius:32px;
          background:rgba(255,255,255,.052);
          backdrop-filter:blur(44px) saturate(175%);-webkit-backdrop-filter:blur(44px) saturate(175%);
          border:1px solid rgba(255,255,255,.11);
          box-shadow:0 32px 90px rgba(0,0,0,.62),inset 0 1px 0 rgba(255,255,255,.12);
          animation:fadeIn .28s cubic-bezier(.16,1,.3,1) both;
        }
        .mission{
          display:inline-flex;align-items:center;gap:8px;
          padding:6px 14px;border-radius:999px;
          background:rgba(96,165,250,.12);border:1px solid rgba(96,165,250,.24);
          font-size:12.5px;font-weight:600;letter-spacing:.01em;color:#bfdbfe;
          margin-bottom:22px;
        }
        .dot{
          width:7px;height:7px;border-radius:50%;background:#60a5fa;flex:none;
          box-shadow:0 0 8px rgba(96,165,250,.85);
          animation:pulseDot 2.2s ease-in-out infinite;
        }
        .clock{
          font-size:clamp(68px, 13vw, 116px);
          font-weight:600;
          line-height:1;
          letter-spacing:-.045em;
          font-variant-numeric:tabular-nums;
          color:#ffffff;
          margin:0;
        }
        .notice{
          margin-top:20px;
          font-size:14px;font-weight:400;letter-spacing:.01em;
          color:rgba(255,255,255,.56);
        }
        .notice .count{
          color:#93c5fd;font-weight:600;
        }
        .notice .host{
          display:inline-block;margin-left:4px;padding:2px 9px;border-radius:999px;
          background:rgba(255,255,255,.08);color:rgba(255,255,255,.88);
          font-family:ui-monospace,"SF Mono",Menlo,monospace;font-size:12.5px;
        }
        .back-btn{
          margin-top:34px;
          height:46px;padding:0 36px;border-radius:999px;border:none;
          background:#ffffff;color:#09090d;
          font-size:14px;font-weight:600;letter-spacing:.01em;cursor:pointer;
          box-shadow:0 10px 28px rgba(0,0,0,.35);
          transition:transform .2s cubic-bezier(.34,1.45,.64,1),opacity .15s ease;
        }
        .back-btn:hover{opacity:.92;transform:translateY(-1px)}
        .back-btn:active{transform:scale(.96)}
        .bottom{
          position:fixed;inset:auto 32px 24px;z-index:2;
          display:flex;align-items:center;justify-content:space-between;gap:16px;
          font-size:12px;color:rgba(255,255,255,.34);
        }
        .brand{
          display:inline-flex;align-items:center;gap:8px;font-weight:600;color:rgba(255,255,255,.52);
        }
        .brand-mark{
          display:inline-grid;place-items:center;width:20px;height:20px;border-radius:6px;
          background:rgba(255,255,255,.1);color:#fff;font-size:11px;font-weight:700;
        }
        .bottom-right{
          display:flex;align-items:center;gap:12px;
        }
        .text-btn{
          position:relative;padding:6px 12px;border-radius:999px;
          border:1px solid rgba(255,255,255,.09);background:rgba(255,255,255,.04);
          color:rgba(255,255,255,.58);font-size:12px;font-weight:500;cursor:pointer;
          overflow:hidden;transition:color .15s ease,background .15s ease;
        }
        .text-btn:hover{color:rgba(255,255,255,.92);background:rgba(255,255,255,.09)}
        .hold-line{
          position:absolute;left:0;bottom:0;height:2px;width:0%;
          background:linear-gradient(90deg,#60a5fa,#a78bfa);pointer-events:none;
        }
        @media (max-width: 540px){
          .card{padding:36px 24px 32px;border-radius:26px}
          .bottom{inset:auto 20px 20px;flex-direction:column;gap:10px}
        }
      </style>
      <div class="screen" role="dialog" aria-modal="true" aria-label="专注管控">
        <div class="orb orb-a"></div>
        <div class="orb orb-b"></div>
        <div class="top-line"><div class="top-fill" id="focus-bar-fill"></div></div>
        <main class="card">
          <div class="mission"><span class="dot"></span><span id="focus-mission"></span></div>
          <div class="clock" id="focus-clock">--:--</div>
          <div class="notice" id="focus-notice"></div>
          <button class="back-btn" id="go-back">返回专注</button>
        </main>
        <div class="bottom">
          <span class="brand"><span class="brand-mark">J</span>JackYun Focus</span>
          <div class="bottom-right">
            <button class="text-btn" id="open-focus-center">专注中心</button>
            <button class="text-btn" id="add-edu-allow" hidden>
              <span id="hold-label">长按 2 秒放行此站</span>
              <span class="hold-line" id="hold-fill"></span>
            </button>
          </div>
        </div>
      </div>`;

    shadow.querySelector('#focus-mission').textContent = missionLabel;
    const noticeEl = shadow.querySelector('#focus-notice');
    if (interceptCount > 1) {
      const countSpan = document.createElement('span');
      countSpan.className = 'count';
      countSpan.textContent = `第 ${interceptCount} 次分心`;
      const sep = document.createTextNode(' · 已拦截 ');
      const hostSpan = document.createElement('span');
      hostSpan.className = 'host';
      hostSpan.textContent = hostname;
      noticeEl.append(countSpan, sep, hostSpan);
    } else {
      const pre = document.createTextNode('已拦截 ');
      const hostSpan = document.createElement('span');
      hostSpan.className = 'host';
      hostSpan.textContent = hostname;
      noticeEl.append(pre, hostSpan);
    }

    const leaveDistraction = () => {
      if (history.length > 1) history.back();
      else window.close();
    };
    shadow.querySelector('#go-back').addEventListener('click', leaveDistraction);
    shadow.querySelector('#open-focus-center').addEventListener('click', () => {
      send({ type: 'OPEN_DESKTOP_APP', payload: { mode: 'main', path: '/focus' } }).catch(() => {});
    });

    desktopFocusKeyHandler = (e) => {
      if (e.key === 'Escape' || e.key === 'Enter') {
        e.preventDefault();
        leaveDistraction();
      }
    };
    window.addEventListener('keydown', desktopFocusKeyHandler, true);

    const allowBtn = shadow.querySelector('#add-edu-allow');
    const holdFill = shadow.querySelector('#hold-fill');
    const holdLabel = shadow.querySelector('#hold-label');
    if (!isStrict) {
      allowBtn.hidden = false;
      const HOLD_MS = 2000;
      let holdStart = 0;
      let holdRaf = 0;
      let holdDone = false;

      const cancelHold = () => {
        if (holdDone) return;
        holdStart = 0;
        if (holdRaf) cancelAnimationFrame(holdRaf);
        holdRaf = 0;
        holdFill.style.width = '0%';
        holdLabel.textContent = '长按 2 秒放行此站';
      };

      const stepHold = () => {
        if (!holdStart || holdDone) return;
        const elapsed = Date.now() - holdStart;
        const pct = Math.min(100, (elapsed / HOLD_MS) * 100);
        holdFill.style.width = `${pct.toFixed(1)}%`;
        const remain = Math.max(0.1, (HOLD_MS - elapsed) / 1000).toFixed(1);
        holdLabel.textContent = pct >= 100 ? '已放行' : `继续按住 ${remain}s`;
        if (elapsed >= HOLD_MS) {
          holdDone = true;
          const nextHosts = [...new Set([...(config.customEducationHosts || []), hostname])];
          send({ type: 'SAFEGUARD_SAVE_CONFIG', payload: { customEducationHosts: nextHosts } })
            .then((saved) => {
              config = saved;
              removeDesktopFocusOverlay();
              showStatus(`已将 ${hostname} 加入学习白名单`);
              setTimeout(removeStatus, 4000);
            })
            .catch(() => {
              holdDone = false;
              cancelHold();
            });
          return;
        }
        holdRaf = requestAnimationFrame(stepHold);
      };

      allowBtn.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || holdDone) return;
        holdStart = Date.now();
        holdRaf = requestAnimationFrame(stepHold);
      });
      allowBtn.addEventListener('pointerup', cancelHold);
      allowBtn.addEventListener('pointerleave', cancelHold);
      allowBtn.addEventListener('pointercancel', cancelHold);
      allowBtn.addEventListener('blur', cancelHold);
    }

    (document.documentElement || document).appendChild(desktopFocusOverlayHost);
    document.documentElement.style.setProperty('overflow', 'hidden', 'important');
    updateDesktopFocusClock();
    desktopFocusTickTimer = setInterval(updateDesktopFocusClock, 1000);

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
