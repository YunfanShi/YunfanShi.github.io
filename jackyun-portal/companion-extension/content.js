(function () {
  'use strict';
  if (globalThis.__jackyunCompanionContentLoaded) return;
  globalThis.__jackyunCompanionContentLoaded = true;
  const host = location.hostname.toLowerCase().replace(/^www\./, '');
  const isDesktopPortal = host === '127.0.0.1' || host === 'localhost';
  const aiHosts = new Set(['chatgpt.com', 'claude.ai', 'gemini.google.com', 'chat.deepseek.com', 'chat.qwen.ai', 'perplexity.ai', 'notebooklm.google.com']);
  const isAiPage = [...aiHosts].some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
  const rules = [
    ['AI 助手', ['chatgpt.com', 'claude.ai', 'gemini.google.com', 'chat.deepseek.com', 'chat.qwen.ai', 'perplexity.ai', 'notebooklm.google.com']],
    ['考试资料', ['bestexamhelp.com', 'znotes.org', 'papacambridge.com', 'revisiontown.com', 'savemyexams.com', 'physicsandmathstutor.com', 'cambridgeinternational.org', 'pearson.com', 'ielts.org', 'chinaielts.org']],
    ['编程学习', ['luogu.com.cn', 'w3schools.com', 'freecodecamp.org', 'ocw.mit.edu', 'github.com']],
    ['课程平台', ['khanacademy.org', 'edx.org', 'coursera.org', 'youtube.com']],
    ['语言学习', ['bbc.co.uk', 'dictionary.cambridge.org', 'youglish.com', 'ankiweb.net']],
    ['数理工具', ['wolframalpha.com', 'geogebra.org', 'phet.colorado.edu']],
    ['研究阅读', ['scholar.google.com', 'arxiv.org', 'wikipedia.org', 'archive.org']],
    ['JackYun Desktop', ['127.0.0.1', 'localhost']],
  ];
  const category = rules.find(([, hosts]) => hosts.some((allowed) => host === allowed || host.endsWith(`.${allowed}`)))?.[0];
  if (!category) return;
  let visitSent = false;
  function active() { return !document.hidden && document.hasFocus(); }
  function send(seconds, visits = 0) {
    try {
      chrome.runtime.sendMessage({ type: 'ACTIVITY', payload: { hostname: host, category, seconds, visits } })?.catch?.(() => {});
    } catch { /* A bridge update must not fail because activity tracking is temporarily unavailable. */ }
  }
  window.addEventListener('focus', () => {
    if (!visitSent) { send(0, 1); visitSent = true; }
  });
  if (document.hasFocus()) { send(0, 1); visitSent = true; }
  window.setInterval(() => { if (active()) send(15, 0); }, 15000);

  let automationOverlay = null;
  function removeAutomationOverlay() {
    if (!automationOverlay) return;
    clearInterval(automationOverlay.timer);
    clearTimeout(automationOverlay.hideTimer);
    automationOverlay.host.remove();
    automationOverlay = null;
  }

  function ensureAutomationOverlay() {
    if (automationOverlay) return automationOverlay;
    const overlayHost = document.createElement('div');
    overlayHost.id = 'jackyun-ai-automation-overlay';
    overlayHost.setAttribute('aria-live', 'polite');
    const shadow = overlayHost.attachShadow({ mode: 'closed' });
    shadow.innerHTML = `
      <style>
        :host { all: initial; }
        .screen { position: fixed; inset: 0; z-index: 2147483647; display: grid; place-items: center; overflow: hidden; color: #f7fbff; background: radial-gradient(circle at 50% 15%, rgba(38, 130, 255, .2), transparent 34%), linear-gradient(145deg, #050a12 0%, #081528 52%, #06101d 100%); font-family: Inter, ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
        .screen::before { content: ''; position: absolute; inset: 0; opacity: .18; background-image: linear-gradient(rgba(116, 181, 255, .08) 1px, transparent 1px), linear-gradient(90deg, rgba(116, 181, 255, .08) 1px, transparent 1px); background-size: 52px 52px; mask-image: linear-gradient(to bottom, black, transparent 78%); }
        .glow { position: absolute; width: 34rem; height: 34rem; border-radius: 999px; background: #1976ff; filter: blur(150px); opacity: .12; animation: breathe 4s ease-in-out infinite; }
        .panel { position: relative; width: min(680px, calc(100vw - 48px)); box-sizing: border-box; padding: 38px; border: 1px solid rgba(147, 197, 253, .2); border-radius: 28px; background: rgba(7, 16, 30, .84); box-shadow: 0 30px 100px rgba(0, 0, 0, .48), inset 0 1px rgba(255, 255, 255, .06); backdrop-filter: blur(28px); }
        .brand { display: flex; align-items: center; justify-content: space-between; gap: 24px; }
        .mark { display: flex; align-items: center; gap: 12px; color: #b9dcff; font-size: 13px; font-weight: 720; letter-spacing: .16em; text-transform: uppercase; }
        .orb { width: 12px; height: 12px; border-radius: 50%; background: #5ab4ff; box-shadow: 0 0 0 7px rgba(90, 180, 255, .1), 0 0 24px #329bff; animation: pulse 1.8s ease-in-out infinite; }
        .elapsed { color: #8fa8c4; font: 650 13px/1 ui-monospace, SFMono-Regular, Menlo, monospace; letter-spacing: .06em; }
        h1 { margin: 42px 0 10px; color: #fff; font-size: clamp(30px, 5vw, 46px); line-height: 1.05; letter-spacing: -.045em; }
        .status { min-height: 25px; margin: 0; color: #9fc5e8; font-size: 16px; line-height: 1.55; }
        .track { position: relative; height: 2px; margin: 36px 0 28px; overflow: hidden; border-radius: 99px; background: rgba(159, 197, 232, .14); }
        .bar { height: 100%; width: var(--progress, 8%); border-radius: inherit; background: linear-gradient(90deg, #2c8cff, #7bc8ff); box-shadow: 0 0 16px #2c8cff; transition: width .45s cubic-bezier(.2,.8,.2,1); }
        .steps { display: grid; grid-template-columns: repeat(5, 1fr); gap: 8px; }
        .step { display: grid; gap: 9px; color: #52677f; font-size: 11px; font-weight: 680; letter-spacing: .04em; }
        .step i { display: block; width: 7px; height: 7px; border-radius: 50%; background: #26374b; box-shadow: 0 0 0 5px rgba(38,55,75,.18); }
        .step.done, .step.active { color: #bfe1ff; }
        .step.done i, .step.active i { background: #59b5ff; box-shadow: 0 0 0 5px rgba(89,181,255,.1), 0 0 16px rgba(89,181,255,.65); }
        .step.active i { animation: pulse 1.35s ease-in-out infinite; }
        .privacy { margin-top: 34px; color: #5f7894; font-size: 12px; line-height: 1.5; }
        .dismiss { display: none; margin-top: 24px; border: 1px solid rgba(147,197,253,.25); border-radius: 12px; padding: 10px 16px; color: #d9ecff; background: rgba(82,139,197,.12); font: 650 13px/1 inherit; cursor: pointer; }
        .screen.error .orb { background: #ff667a; box-shadow: 0 0 0 7px rgba(255,102,122,.1), 0 0 24px rgba(255,102,122,.7); animation: none; }
        .screen.error .dismiss { display: inline-flex; }
        @keyframes pulse { 50% { opacity: .5; transform: scale(.78); } }
        @keyframes breathe { 50% { opacity: .18; transform: scale(1.08); } }
        @media (max-width: 560px) { .panel { width: calc(100vw - 28px); padding: 28px 22px; border-radius: 22px; } .steps { gap: 4px; } .step { font-size: 9px; } h1 { margin-top: 32px; } }
        @media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation: none !important; transition: none !important; } }
      </style>
      <main class="screen" role="status">
        <div class="glow"></div>
        <section class="panel">
          <div class="brand"><div class="mark"><span class="orb"></span> JackYun Desktop Bridge</div><div class="elapsed">00:00</div></div>
          <h1>AI IN PROGRESS</h1>
          <p class="status">Connecting to your AI workspace…</p>
          <div class="track"><div class="bar"></div></div>
          <div class="steps">
            <span class="step"><i></i>OPEN</span><span class="step"><i></i>SEND</span><span class="step"><i></i>WAIT</span><span class="step"><i></i>RECEIVE</span><span class="step"><i></i>RETURN</span>
          </div>
          <p class="privacy">Your request is handled locally via JackYun Desktop. Keep this tab open.</p>
          <button class="dismiss" type="button">Dismiss</button>
        </section>
      </main>`;
    (document.documentElement || document.body).appendChild(overlayHost);
    const startedAt = Date.now();
    const state = { host: overlayHost, shadow, startedAt, timer: 0, hideTimer: 0 };
    const updateElapsed = () => {
      const seconds = Math.max(0, Math.floor((Date.now() - state.startedAt) / 1000));
      const elapsed = shadow.querySelector('.elapsed');
      if (elapsed) elapsed.textContent = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
    };
    shadow.querySelector('.dismiss')?.addEventListener('click', removeAutomationOverlay);
    updateElapsed();
    state.timer = window.setInterval(updateElapsed, 1000);
    automationOverlay = state;
    return state;
  }

  function renderAutomationOverlay(message) {
    if (!isAiPage) return;
    const stages = ['opening', 'filling', 'waiting', 'receiving', 'complete'];
    const copy = {
      opening: 'Opening and connecting to your AI workspace…',
      filling: 'Preparing and sending your request…',
      waiting: 'Waiting for the model to respond…',
      receiving: 'Receiving and formatting the response…',
      complete: 'Response ready. Returning to JackYun Desktop…',
      error: 'Automation needs attention. Return to JackYun Desktop for details.',
    };
    const state = ensureAutomationOverlay();
    if (Number(message.startedAt) > 0) state.startedAt = Number(message.startedAt);
    const stage = stages.includes(message.stage) ? message.stage : message.stage === 'error' ? 'error' : 'opening';
    const activeIndex = stage === 'error' ? -1 : stages.indexOf(stage);
    const screen = state.shadow.querySelector('.screen');
    screen?.classList.toggle('error', stage === 'error');
    const title = state.shadow.querySelector('h1');
    if (title) title.textContent = stage === 'complete' ? 'AI COMPLETE' : stage === 'error' ? 'ACTION REQUIRED' : 'AI IN PROGRESS';
    const status = state.shadow.querySelector('.status');
    if (status) status.textContent = copy[stage];
    const bar = state.shadow.querySelector('.bar');
    if (bar) bar.style.setProperty('--progress', `${stage === 'error' ? 100 : [10, 32, 58, 82, 100][activeIndex]}%`);
    [...state.shadow.querySelectorAll('.step')].forEach((step, index) => {
      step.classList.toggle('done', activeIndex > index);
      step.classList.toggle('active', activeIndex === index);
    });
    clearTimeout(state.hideTimer);
    if (stage === 'complete') state.hideTimer = window.setTimeout(removeAutomationOverlay, 1800);
  }

  // JackYun Desktop (127.0.0.1 / localhost) → Companion bridge. Never binds to cloud websites.
  if (isDesktopPortal) {
    const portalStatus = (payload) => window.postMessage({
      type: 'JACKYUN_COMPANION_AI_STATUS', ...payload,
    }, location.origin);
    window.addEventListener('message', (event) => {
      if (event.source !== window || event.origin !== location.origin) return;
      if (event.data?.type === 'JACKYUN_COMPANION_PING') {
        window.postMessage({ type: 'JACKYUN_COMPANION_READY', version: chrome.runtime.getManifest().version }, location.origin);
        return;
      }
      if (event.data?.type === 'JACKYUN_COMPANION_LIST_CONVERSATIONS') {
        const requestId = String(event.data.requestId || '');
        chrome.runtime.sendMessage({ type: 'AI_LIST_CONVERSATIONS', provider: String(event.data.provider || '') }).then((response) => {
          const result = response?.ok && response.result && typeof response.result === 'object' ? response.result : {};
          window.postMessage({ type: 'JACKYUN_COMPANION_CONVERSATIONS', requestId, conversations: Array.isArray(result.conversations) ? result.conversations : [], providerOpen: result.providerOpen === true }, location.origin);
        }).catch(() => window.postMessage({ type: 'JACKYUN_COMPANION_CONVERSATIONS', requestId, conversations: [] }, location.origin));
        return;
      }
      if (event.data?.type === 'JACKYUN_COMPANION_LIST_MODELS') {
        const requestId = String(event.data.requestId || '');
        chrome.runtime.sendMessage({ type: 'AI_LIST_MODELS', provider: String(event.data.provider || '') }).then((response) => {
          window.postMessage({ type: 'JACKYUN_COMPANION_MODELS', requestId, models: response?.ok && Array.isArray(response.result) ? response.result : [], error: response?.ok ? '' : String(response?.error || '') }, location.origin);
        }).catch((error) => window.postMessage({ type: 'JACKYUN_COMPANION_MODELS', requestId, models: [], error: error?.message || String(error) }, location.origin));
        return;
      }
      if (event.data?.type !== 'JACKYUN_COMPANION_AI_PROMPT') return;
      const requestId = String(event.data.requestId || '');
      portalStatus({ requestId, stage: 'opening', detail: 'Companion 已接收来自 JackYun Desktop 的请求，正在连接…' });
      chrome.runtime.sendMessage({ type: 'AI_WEB_PROMPT', payload: {
        requestId, provider: String(event.data.provider || ''), prompt: String(event.data.prompt || ''),
        conversationMode: String(event.data.conversationMode || 'new'), conversationUrl: String(event.data.conversationUrl || ''), model: String(event.data.model || ''),
      } }).catch((error) => {
        console.error('[Desktop/BrowserAI] Companion automation failed', error);
        portalStatus({ requestId, stage: 'error', detail: 'Companion 后台未能处理请求。', error: error?.message || String(error) });
      });
    });
    chrome.runtime.onMessage.addListener((message) => {
      if (message.type !== 'AI_AUTOMATION_STATUS') return false;
      window.postMessage({
        type: 'JACKYUN_COMPANION_AI_STATUS', requestId: String(message.requestId || ''),
        stage: String(message.stage || ''), detail: String(message.detail || ''),
        reply: typeof message.reply === 'string' ? message.reply : undefined,
        error: typeof message.error === 'string' ? message.error : undefined,
      }, location.origin);
      return false;
    });
    window.postMessage({ type: 'JACKYUN_COMPANION_READY', version: chrome.runtime.getManifest().version }, location.origin);
  }

  function setNativeValue(element, value) {
    element.focus();
    if (element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement) {
      const prototype = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(element, value);
    } else {
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(element);
      selection?.removeAllRanges();
      selection?.addRange(range);
      if (!document.execCommand('insertText', false, value)) element.textContent = value;
    }
    element.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, inputType: 'insertText', data: value }));
    element.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: value }));
    element.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function composerValue(element) {
    return element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement ? element.value : element.textContent || '';
  }

  function enabledControl(control) {
    return Boolean(control && control.getAttribute('aria-disabled') !== 'true' && !control.disabled && !control.classList.contains('ds-button--disabled') && control.getClientRects().length);
  }

  function providerSubmitControl(composer) {
    const scopedRoot = composer.closest('form') || composer.closest('[data-composer-body]') || composer.parentElement?.parentElement || document;
    const controls = [...scopedRoot.querySelectorAll('button, [role="button"]'), ...document.querySelectorAll('button, [role="button"]')];
    if (host === 'chatgpt.com') {
      return [...document.querySelectorAll(
        '[data-testid="send-button"], [data-testid="composer-submit-button"], [data-composer-trailing-controls] button[aria-label="Send" i], [data-composer-body] button[aria-label="Send" i], button[aria-label="Send" i], button[aria-label*="Send prompt" i], button[aria-label="发送"]',
      )]
        .filter(enabledControl).at(-1) || null;
    }
    if (host === 'gemini.google.com') {
      return [...document.querySelectorAll(
        'button.send-button, button.send-icon, button[aria-label*="Send message" i], button[aria-label="Send" i], button[aria-label="发送"], .send-button-container button',
      )]
        .filter(enabledControl).at(-1) || null;
    }
    if (host === 'chat.deepseek.com') {
      return controls.filter((control) => enabledControl(control) && control.matches('.ds-button--primary[role="button"]')).at(-1) || null;
    }
    if (host === 'chat.qwen.ai') {
      return [...document.querySelectorAll('.message-input-right-button-send')].filter(enabledControl).at(-1) || null;
    }
    return controls.find((button) => {
      const label = `${button.getAttribute('aria-label') || ''} ${button.getAttribute('data-testid') || ''} ${button.getAttribute('title') || ''} ${button.textContent || ''}`.toLowerCase();
      return enabledControl(button) && (button.type === 'submit' || /(send|submit|发送|提交)/.test(label));
    }) || null;
  }

  async function submitPrompt(composer) {
    const deadline = Date.now() + (host === 'chatgpt.com' ? 4500 : 1200);
    do {
      const submit = providerSubmitControl(composer);
      if (submit) {
        submit.click();
        return host === 'chatgpt.com' ? 'chatgpt-button' : 'button';
      }
      await new Promise((resolve) => setTimeout(resolve, 60));
    } while (Date.now() < deadline);

    if (host === 'chatgpt.com' && composer.id === 'pending-conversation-input') {
      composer.dispatchEvent(new Event('pending-input-submit', { cancelable: true }));
    }
    const form = composer.closest('form');
    if (form && typeof form.requestSubmit === 'function') { form.requestSubmit(); return 'form'; }
    const eventOptions = { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true };
    composer.dispatchEvent(new KeyboardEvent('keydown', eventOptions));
    composer.dispatchEvent(new KeyboardEvent('keypress', eventOptions));
    composer.dispatchEvent(new KeyboardEvent('keyup', eventOptions));
    return 'keyboard';
  }

  function aiComposer() {
    const selectors = [
      '#pending-conversation-input', '[data-composer-input] textarea', '[data-composer-body] textarea',
      '[data-composer-input] [contenteditable="true"]',
      '.initial-input-area-container textarea', 'rich-textarea .ql-editor[contenteditable="true"]',
      'rich-textarea div[contenteditable="true"]',
      '#prompt-textarea', 'textarea[data-testid*="composer"]', 'textarea[placeholder]',
      'div[contenteditable="true"][role="textbox"]', 'div[contenteditable="true"][data-lexical-editor="true"]',
      'textarea', 'div[contenteditable="true"]',
    ];
    for (const selector of selectors) {
      const element = [...document.querySelectorAll(selector)].find((item) => item.getClientRects().length && !item.closest('[aria-hidden="true"]'));
      if (element) return element;
    }
    return null;
  }

  let lastFilledPromptNorm = '';

  function normalizeCompareText(value) {
    return String(value || '').replace(/\s+/g, ' ').trim();
  }

  function cleanElementText(element) {
    if (!element) return '';
    const clone = element.cloneNode(true);
    clone.querySelectorAll?.('button, svg, style, script, [role="toolbar"], [aria-hidden="true"], .jackyun-spoiler-shield').forEach((n) => n.remove());
    return String(clone.innerText || clone.textContent || '').trim();
  }

  function isExcludedChatGptNode(el) {
    if (!el || !(el instanceof Element)) return true;
    return Boolean(el.closest(
      '[data-composer-body], [data-thread-scroll-footer], #app-shell-sidebar, .app-shell-left-panel, '
      + '[data-app-shell-titlebar], [data-app-shell-main-titlebar], [data-app-shell-header-slot], '
      + '[data-message-author-role="user"], [data-turn-role="user"], '
      + 'nav, aside, header, form, #jackyun-ai-automation-overlay, #jackyun-chatgpt-cue-hud, #jackyun-cue-curtain'
    ));
  }

  function looksLikeUserPrompt(text) {
    const norm = normalizeCompareText(text);
    if (!norm) return true;
    if (!lastFilledPromptNorm) return false;
    if (norm === lastFilledPromptNorm) return true;
    if (lastFilledPromptNorm.length >= 16 && (lastFilledPromptNorm.includes(norm) || norm.includes(lastFilledPromptNorm))) {
      return norm.length <= lastFilledPromptNorm.length + 24;
    }
    return false;
  }

  function dedupeNestedElements(elements) {
    const unique = [...new Set(elements)];
    return unique.filter((el) => !unique.some((other) => other !== el && other.contains(el)));
  }

  function chatGptAssistantResponses() {
    // Layer 1: Classic & semantic assistant attributes
    const semantic = [...document.querySelectorAll(
      '[data-message-author-role="assistant"] .markdown, [data-message-author-role="assistant"], '
      + '[data-turn-role="assistant"] .markdown, [data-turn-role="assistant"], '
      + 'article[data-turn="assistant"] .markdown, article[data-turn="assistant"], '
      + '[data-message-role="assistant"] .markdown, [data-message-role="assistant"], '
      + '[data-testid*="assistant"] .markdown, [data-testid*="assistant"]'
    )].filter((el) => el.getClientRects().length && !isExcludedChatGptNode(el) && cleanElementText(el));
    if (semantic.length) return dedupeNestedElements(semantic);

    const root = document.querySelector('[data-thread-user-message-navigation-content="true"], [data-app-shell-main-pane], main') || document.body;
    if (!root) return [];

    // Layer 2: Markdown / prose blocks in the main thread pane (excluding user bubbles & chrome)
    const markdownBlocks = [...root.querySelectorAll('.markdown, .prose, [class*="markdown"], [class*="prose"]')]
      .filter((el) => el.getClientRects().length && !isExcludedChatGptNode(el))
      .filter((el) => {
        const text = cleanElementText(el);
        return Boolean(text) && !looksLikeUserPrompt(text);
      });
    if (markdownBlocks.length) return dedupeNestedElements(markdownBlocks);

    // Layer 3: Assistant action-bar anchor (Copy / Good response / Bad response / Regenerate / Read aloud / Switch model)
    const actionButtons = [...root.querySelectorAll('button, [role="button"]')].filter((btn) => {
      if (!btn.getClientRects().length || isExcludedChatGptNode(btn)) return false;
      const label = `${btn.getAttribute('aria-label') || ''} ${btn.getAttribute('data-testid') || ''} ${btn.getAttribute('title') || ''}`.toLowerCase();
      return /(good response|bad response|read aloud|switch model|try again|regenerate|copy-turn-action|^copy$|^复制$|重新生成|朗读|赞|踩)/.test(label);
    });
    const anchored = [];
    for (const btn of actionButtons) {
      let cur = btn.parentElement;
      for (let depth = 0; depth < 6 && cur && cur !== root; depth += 1) {
        const text = cleanElementText(cur);
        if (text && !looksLikeUserPrompt(text)) {
          // Prefer a child element that holds the prose rather than the whole turn with buttons
          const proseChild = cur.querySelector('.markdown, .prose, p, pre, ol, ul')?.parentElement;
          const candidate = proseChild && cur.contains(proseChild) && !proseChild.contains(btn) && cleanElementText(proseChild)
            ? proseChild
            : cur;
          if (!looksLikeUserPrompt(cleanElementText(candidate))) {
            anchored.push(candidate);
            break;
          }
        }
        cur = cur.parentElement;
      }
    }
    if (anchored.length) return dedupeNestedElements(anchored);

    // Layer 4: New visible turn-block DOM-diff fallback inside main pane
    const freshBlocks = [...root.querySelectorAll('article, section, [role="article"], [data-turn], [data-message-id], div > p')]
      .map((el) => (el.tagName === 'P' ? el.parentElement : el))
      .filter((el) => el && el !== root && el.getClientRects().length && !isExcludedChatGptNode(el))
      .filter((el) => el.dataset.jackyunAiBaseline !== 'true')
      .filter((el) => {
        const text = cleanElementText(el);
        return text.length >= 1 && !looksLikeUserPrompt(text);
      });
    return dedupeNestedElements(freshBlocks);
  }

  function assistantResponses() {
    if (host === 'chatgpt.com') return chatGptAssistantResponses();
    const selectors = {
      'claude.ai': '[data-is-streaming="false"], .font-claude-response',
      'gemini.google.com': 'message-content .markdown, model-response .markdown, .model-response-text .markdown, message-content',
      'chat.deepseek.com': '.ds-markdown',
      'chat.qwen.ai': '.qwen-markdown, [class*="response-content"]',
      'perplexity.ai': '[data-testid="answer"] .prose, [data-testid="answer"]',
    };
    const selector = selectors[host] || '[data-message-author-role="assistant"], [data-testid="answer"]';
    return [...document.querySelectorAll(selector)].filter((element) => element.getClientRects().length && element.textContent?.trim());
  }

  function responseMarkdown(element) {
    const escapeText = (value) => String(value || '').replace(/\\/g, '\\\\').replace(/([`*_{}\[\]<>])/g, '\\$1');
    const walk = (node, listDepth = 0) => {
      if (node.nodeType === Node.TEXT_NODE) return escapeText(node.nodeValue);
      if (!(node instanceof Element)) return '';
      const tag = node.tagName.toLowerCase();
      if (['button', 'svg', 'style', 'script', 'noscript'].includes(tag) || node.getAttribute('role') === 'toolbar' || node.getAttribute('aria-hidden') === 'true') {
        return '';
      }
      const children = () => [...node.childNodes].map((child) => walk(child, listDepth)).join('');
      if (tag === 'br') return '\n';
      if (/^h[1-6]$/.test(tag)) return `${'#'.repeat(Number(tag[1]))} ${children().trim()}\n\n`;
      if (tag === 'strong' || tag === 'b') return `**${children()}**`;
      if (tag === 'em' || tag === 'i') return `*${children()}*`;
      if (tag === 'del' || tag === 's') return `~~${children()}~~`;
      if (tag === 'a') return `[${children().trim()}](${node.getAttribute('href') || ''})`;
      if (tag === 'blockquote') return `${children().trim().split('\n').map((line) => `> ${line}`).join('\n')}\n\n`;
      if (tag === 'pre') {
        const code = node.querySelector('code');
        const language = code?.className.match(/language-([\w-]+)/)?.[1] || '';
        return `\n\`\`\`${language}\n${String(code?.textContent || node.textContent || '').replace(/\n$/, '')}\n\`\`\`\n\n`;
      }
      if (tag === 'code') return `\`${String(node.textContent || '').replace(/`/g, '\\`')}\``;
      if (tag === 'ul' || tag === 'ol') return `${[...node.children].map((child, index) => `${tag === 'ol' ? `${index + 1}.` : '-'} ${walk(child, listDepth + 1).trim()}`).join('\n')}\n\n`;
      if (tag === 'li') return children();
      if (tag === 'table') {
        const rows = [...node.querySelectorAll('tr')].map((row) => [...row.querySelectorAll('th,td')].map((cell) => String(cell.textContent || '').trim().replace(/\|/g, '\\|')));
        if (!rows.length) return '';
        const width = Math.max(...rows.map((row) => row.length));
        const normalized = rows.map((row) => [...row, ...Array(Math.max(0, width - row.length)).fill('')]);
        return `${normalized.map((row, index) => `${index === 1 ? `| ${Array(width).fill('---').join(' | ')} |\n` : ''}| ${row.join(' | ')} |`).join('\n')}\n\n`;
      }
      const value = children();
      return ['p', 'div', 'section', 'article'].includes(tag) ? `${value.trim()}\n\n` : value;
    };
    return walk(element).replace(/\n{3,}/g, '\n\n').trim() || element.textContent?.trim() || '';
  }

  function generationBusy() {
    if (document.querySelector('[data-is-streaming="true"], [data-thread-streaming="true"]')) {
      return true;
    }
    const stopControls = document.querySelectorAll(
      '[data-testid="stop-button"], [data-composer-trailing-controls] button[aria-label*="Stop" i], '
      + 'button.stop, .stop-icon, mat-icon[data-mat-icon-name="stop"]'
    );
    if ([...stopControls].some(visible)) {
      return true;
    }
    return [...document.querySelectorAll('button')].some((button) => {
      if (!visible(button)) return false;
      const aria = String(button.getAttribute('aria-label') || '').trim().toLowerCase();
      if (aria === 'stop' || aria === 'stop streaming') return true;
      const label = `${aria} ${button.getAttribute('data-testid') || ''} ${button.textContent || ''}`.toLowerCase();
      return /(stop generating|stop streaming|stop response|停止生成|停止回答|停止响应|cancel generation)/.test(label);
    });
  }

  function visible(element) {
    return Boolean(element && element.getClientRects().length && element.getAttribute('aria-hidden') !== 'true');
  }

  function modelLabel(element) {
    const lines = String(element?.innerText || element?.textContent || element?.getAttribute('aria-label') || '').split('\n').map((line) => line.trim()).filter(Boolean);
    const useful = lines.find((line) => !/^(selected|new)$/i.test(line)) || '';
    if (host === 'gemini.google.com') return useful.match(/^(?:\d+(?:\.\d+)+\s+(?:Flash-Lite|Flash|Pro)|Extended thinking)/i)?.[0] || useful;
    return useful.replace(/^Selected\s+/i, '').trim();
  }

  function pickerOpen(trigger) {
    return trigger?.getAttribute('aria-expanded') === 'true' || trigger?.getAttribute('data-state') === 'open';
  }

  function isChatGptModelLabel(value) {
    return /^(?:Instant|Auto|Fast|Thinking(?: effort)?|Light|Standard|Medium|Heavy|Extended|Pro|ChatGPT|GPT[-\s]?\d|o\d)\b/i.test(String(value || '').replace(/\s+/g, ' ').trim());
  }

  function chatGptModelTrigger() {
    const composer = aiComposer();
    const form = composer?.closest('form') || composer?.closest('[data-composer-body]') || composer?.closest('[data-thread-scroll-footer]');
    const scope = form || composer?.parentElement?.parentElement || document;
    const candidates = [...scope.querySelectorAll('button, [role="button"]')].filter((element) => {
      if (!visible(element)) return false;
      const label = `${element.getAttribute('aria-label') || ''} ${element.textContent || ''}`.replace(/\s+/g, ' ').trim();
      if (/switch model|切换模型/i.test(label)) return false;
      return isChatGptModelLabel(label)
        || /(?:select|choose) model|model selector|选择模型/i.test(label);
    });
    if (!candidates.length) return null;
    if (!composer) return candidates.at(-1);
    const composerBox = composer.getBoundingClientRect();
    return candidates.sort((left, right) => {
      const leftBox = left.getBoundingClientRect();
      const rightBox = right.getBoundingClientRect();
      return Math.abs(leftBox.top - composerBox.top) + Math.abs(leftBox.left - composerBox.right)
        - Math.abs(rightBox.top - composerBox.top) - Math.abs(rightBox.left - composerBox.right);
    })[0];
  }

  function visibleModelOptions() {
    const selectors = '[role="menuitemradio"], [role="menuitem"], [role="option"], [role="radio"], [data-radix-collection-item], [data-testid*="model-option" i]';
    const semantic = [...document.querySelectorAll(selectors)].filter(visible);
    const filtered = host === 'chatgpt.com'
      ? semantic.filter((element) => !element.hasAttribute('aria-haspopup') && isChatGptModelLabel(modelLabel(element)))
      : semantic;
    if (filtered.length) return filtered;
    const openContainers = [...document.querySelectorAll('[role="menu"], [role="listbox"], [data-state="open"]')].filter(visible);
    return openContainers.flatMap((container) => [...container.querySelectorAll('button, [role="button"]')].filter((element) => visible(element) && (host !== 'chatgpt.com' || isChatGptModelLabel(modelLabel(element)))));
  }

  async function openModelPicker() {
    let trigger = null;
    if (host === 'chatgpt.com') {
      trigger = chatGptModelTrigger();
    } else if (host === 'gemini.google.com') {
      trigger = document.querySelector('[data-test-id="bard-mode-menu-button"], [data-test-id*="mode-picker"], bard-mode-switcher button, button[aria-label^="Open mode picker"]');
    } else {
      trigger = [...document.querySelectorAll('button, [role="button"]')].find((button) => visible(button) && /(model|模型|模式)/i.test(`${button.getAttribute('aria-label') || ''} ${button.textContent || ''}`)) || null;
    }
    if (!trigger) throw new Error('找不到模型选择按钮；请确认已登录，或让网站使用默认模型');
    if (trigger && !pickerOpen(trigger)) {
      trigger.click();
    }
    for (let attempt = 0; attempt < 25; attempt += 1) {
      if (visibleModelOptions().length) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return trigger;
  }

  async function listWebModels(keepOpen = false) {
    const trigger = await openModelPicker();
    let options = [];
    if (host === 'chatgpt.com') options = visibleModelOptions();
    else if (host === 'gemini.google.com') options = [...document.querySelectorAll('[role="menu"] [role="menuitem"]')];
    else if (host === 'chat.deepseek.com') options = [...document.querySelectorAll('[role="radio"], input[type="radio"]')];
    else options = [...document.querySelectorAll('[role="menuitemradio"], [role="menu"] [role="menuitem"], [role="option"], [role="radio"]')];
    const models = options.filter(visible).map((element) => {
      const label = modelLabel(element);
      const selected = element.getAttribute('aria-checked') === 'true' || element.getAttribute('aria-selected') === 'true' || element.checked === true || Boolean(element.querySelector?.('[aria-label="Selected"], [data-icon="check"]'));
      return { id: label, label, selected };
    }).filter((model) => model.label && model.label.length <= 100);
    const uniqueModels = [...new Map(models.map((model) => [model.id, model])).values()];
    if (!keepOpen && pickerOpen(trigger)) trigger.click();
    if (!uniqueModels.length) throw new Error('模型菜单已打开，但没有读取到可选模型；请确认账号已登录');
    return { models: uniqueModels, trigger, options };
  }

  async function selectWebModel(requested) {
    const model = String(requested || '').trim();
    if (!model) return { ok: true, selected: '' };
    const result = await listWebModels(true);
    const normalizedModel = model.toLocaleLowerCase().replace(/\s+/g, ' ');
    const option =
      result.options.find((element) => modelLabel(element).toLocaleLowerCase().replace(/\s+/g, ' ') === normalizedModel) ||
      result.options.find((element) => modelLabel(element).toLocaleLowerCase().replace(/\s+/g, ' ').includes(normalizedModel)) ||
      result.options.find((element) => normalizedModel.includes(modelLabel(element).toLocaleLowerCase().replace(/\s+/g, ' ')));
    if (!option) {
      if (pickerOpen(result.trigger)) result.trigger.click();
      throw new Error(`当前账号没有模型“${model}”`);
    }
    if (option.getAttribute('aria-checked') !== 'true' && option.getAttribute('aria-selected') !== 'true' && option.getAttribute('data-state') !== 'checked' && option.checked !== true) option.click();
    else if (pickerOpen(result.trigger)) result.trigger.click();
    await new Promise((resolve) => setTimeout(resolve, 180));
    return { ok: true, selected: model };
  }

  async function selectWebThinkingEffort(requestedEffort) {
    const effort = String(requestedEffort || '').trim().toLowerCase();
    if (!['off', 'low', 'medium', 'high'].includes(effort)) return { ok: true, skipped: true };
    const wantThinking = effort !== 'off';

    // DeepSeek: toggle DeepThink (R1) / 深度思考 pill
    if (host === 'chat.deepseek.com') {
      const btn = [...document.querySelectorAll('button, [role="button"]')].find((el) =>
        visible(el) && /(deepthink|深度思考|r1)/i.test(`${el.textContent || ''} ${el.getAttribute('aria-label') || ''}`)
      );
      if (btn) {
        const active = btn.getAttribute('aria-pressed') === 'true' || btn.getAttribute('data-active') === 'true' || /active|selected|checked|rgb\(77,\s*107,\s*254\)/i.test(`${btn.className || ''} ${getComputedStyle(btn).color || ''}`);
        if (wantThinking !== active) btn.click();
        await new Promise((r) => setTimeout(r, 120));
        return { ok: true, effort };
      }
      return { ok: true, skipped: true };
    }

    // Claude: toggle Extended thinking button if present
    if (host === 'claude.ai') {
      const btn = [...document.querySelectorAll('button, [role="button"]')].find((el) =>
        visible(el) && /(extended thinking|thinking|深度思考)/i.test(`${el.textContent || ''} ${el.getAttribute('aria-label') || ''}`)
      );
      if (btn) {
        const active = btn.getAttribute('aria-pressed') === 'true' || btn.getAttribute('data-state') === 'on' || btn.getAttribute('aria-checked') === 'true';
        if (wantThinking !== active) btn.click();
        await new Promise((r) => setTimeout(r, 120));
        return { ok: true, effort };
      }
      return { ok: true, skipped: true };
    }

    // ChatGPT: try composer thinking/effort pill or slider if visible
    if (host === 'chatgpt.com') {
      const targetWords =
        effort === 'off'
          ? /(instant|off|fast|极速)/i
          : effort === 'low'
            ? /(low|light|standard|轻度)/i
            : effort === 'medium'
              ? /(medium|standard|balanced|中度)/i
              : /(high|extended|heavy|pro|深度)/i;
      const trigger = [...document.querySelectorAll('button, [role="button"]')].find((el) =>
        visible(el) && el.closest('form') && /(instant|thinking|light|standard|extended|heavy|low|medium|high|思考)/i.test(`${el.textContent || ''} ${el.getAttribute('aria-label') || ''}`)
      );
      if (trigger) {
        if (!targetWords.test(trigger.textContent || '')) {
          trigger.click();
          await new Promise((r) => setTimeout(r, 220));
          const choice = [...document.querySelectorAll('[role="menuitem"], [role="menuitemradio"], [role="option"], button')].find((el) =>
            visible(el) && el !== trigger && targetWords.test(`${el.textContent || ''} ${el.getAttribute('aria-label') || ''}`)
          );
          if (choice) {
            choice.click();
            await new Promise((r) => setTimeout(r, 150));
          } else {
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          }
        }
        return { ok: true, effort };
      }
    }
    return { ok: true, skipped: true };
  }

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.type === 'FOCUS_COMPLETE_REMINDER') {
      void window.JackyunDialog.alert(String(message.message || '专注已完成'), { title: '专注完成', confirmLabel: '知道了' });
      sendResponse({ ok: true }); return false;
    }
    if (message.type === 'AI_AUTOMATION_STATUS' && isAiPage) {
      renderAutomationOverlay(message);
      sendResponse({ ok: true });
      return false;
    }
    if (message.type === 'AI_PAGE_STATUS') {
      sendResponse({ ok: true, provider: host, url: location.href });
      return true;
    }
    if (message.type === 'AI_LIST_MODELS') {
      listWebModels().then(({ models }) => sendResponse({ ok: true, models })).catch((error) => sendResponse({ ok: false, error: error.message || String(error) }));
      return true;
    }
    if (message.type === 'AI_SELECT_MODEL') {
      selectWebModel(message.model).then(sendResponse).catch((error) => sendResponse({ ok: false, error: error.message || String(error) }));
      return true;
    }
    if (message.type === 'AI_SELECT_THINKING') {
      selectWebThinkingEffort(message.effort).then(sendResponse).catch((error) => sendResponse({ ok: false, error: error.message || String(error) }));
      return true;
    }
    if (message.type === 'AI_READ_RESPONSE') {
      const responses = assistantResponses();
      const newResponses = responses.filter((element) => element.dataset.jackyunAiBaseline !== 'true');
      const latest = newResponses.at(-1) || responses.at(-1);
      const codeBlocks = latest ? [...latest.querySelectorAll('pre')].map((element) => String(element.querySelector('code')?.textContent || element.textContent || '').trim()).filter(Boolean) : [];
      const rawText = latest ? cleanElementText(latest) : '';
      sendResponse({ ok: true, count: responses.length, newCount: newResponses.length, text: latest ? responseMarkdown(latest) : '', rawText, codeBlocks, busy: generationBusy() });
      return true;
    }
    if (message.type === 'CUE_QUIZ_INJECT' && host === 'chatgpt.com') {
      (async () => {
        const job = message.job || {};
        const idxLabel = `${(Number(job.index) || 0) + 1}/${Math.max(1, Number(job.total) || 1)}`;
        // Immediately raise anti-spoiler curtain BEFORE touching the composer so the user never sees the hidden answer
        showCuePrivacyCurtain(`正在将第 ${idxLabel} 题发给 ChatGPT 拆解讲解…`, '已遮挡内部参考答案与得分点，等 ChatGPT 给出题意拆解后自动显示');
        lastFilledPromptNorm = normalizeCompareText(job.promptText || '');
        const baselineResponses = assistantResponses();
        const baselineCount = baselineResponses.length;
        baselineResponses.forEach((element) => { element.dataset.jackyunAiBaseline = 'true'; });
        const mainRoot = document.querySelector('[data-thread-user-message-navigation-content="true"], [data-app-shell-main-pane], main');
        mainRoot?.querySelectorAll('article, section, [role="article"], [data-turn], [data-message-id], div > p').forEach((el) => {
          const target = el.tagName === 'P' ? el.parentElement : el;
          if (target && target !== mainRoot && !isExcludedChatGptNode(target)) target.dataset.jackyunAiBaseline = 'true';
        });
        const deadline = Date.now() + 7000;
        let composer = aiComposer();
        while (!composer && Date.now() < deadline) {
          await new Promise((r) => setTimeout(r, 150));
          composer = aiComposer();
        }
        if (!composer) {
          hideCuePrivacyCurtain();
          throw new Error('未找到 ChatGPT 输入框，请确认已登录并处于对话页');
        }
        setNativeValue(composer, String(job.promptText || ''));
        composer.focus();
        if (!composerValue(composer).trim()) {
          hideCuePrivacyCurtain();
          throw new Error('ChatGPT 输入框未接受内容');
        }
        const submittedBy = await submitPrompt(composer);
        setCueHudBusy(false);
        showChatGptCueHud({
          active: true,
          cueId: job.cueId || '',
          subjectName: job.subjectName || '',
          unit: job.unit || '',
          index: Number(job.index) || 0,
          total: Number(job.total) || 0,
          cardPrompt: job.cardPrompt || '',
        }, `已发送第 ${idxLabel} 题，等待 ChatGPT 提问…`);
        sendResponse({ ok: true, submittedBy });
        // Mask the spoiler user bubble and wait until ChatGPT finishes asking the question before lifting the curtain
        void waitForChatGptQuestionThenReveal(baselineCount, idxLabel);
      })().catch((error) => {
        hideCuePrivacyCurtain();
        setCueHudBusy(false);
        sendResponse({ ok: false, error: error.message || String(error) });
      });
      return true;
    }
    if (message.type !== 'AI_FILL_PROMPT') return false;
    (async () => {
      lastFilledPromptNorm = normalizeCompareText(message.prompt || '');
      const baselineResponses = assistantResponses();
      const baselineCount = baselineResponses.length;
      const baselineText = baselineResponses.at(-1) ? responseMarkdown(baselineResponses.at(-1)) : '';
      baselineResponses.forEach((element) => { element.dataset.jackyunAiBaseline = 'true'; });
      if (host === 'chatgpt.com') {
        const root = document.querySelector('[data-thread-user-message-navigation-content="true"], [data-app-shell-main-pane], main');
        root?.querySelectorAll('article, section, [role="article"], [data-turn], [data-message-id], div > p').forEach((el) => {
          const target = el.tagName === 'P' ? el.parentElement : el;
          if (target && target !== root && !isExcludedChatGptNode(target)) target.dataset.jackyunAiBaseline = 'true';
        });
      }
      const composer = aiComposer();
      if (!composer) throw new Error('找不到 AI 输入框，网页结构可能已更新');
      setNativeValue(composer, String(message.prompt || ''));
      composer.focus();
      if (!composerValue(composer).trim()) throw new Error('已找到输入框，但网页没有接受 Prompt');
      const submittedBy = message.submit ? await submitPrompt(composer) : 'none';
      sendResponse({ ok: true, baselineCount, baselineText, submittedBy });
    })().catch((error) => sendResponse({ ok: false, error: error.message || String(error) }));
    return true;
  });

  /* ================= Dedicated ChatGPT CUE Quiz HUD & Anti-Spoiler Shield ================= */
  let cueHudHost = null;
  let cueHudShadow = null;
  let cueHudState = null;
  let cueHudMinimized = false;
  let cueHudDismissed = false;
  let cueHudToastTimer = 0;
  let cueHudBusy = false;
  let cueCurtainHost = null;
  let cueCurtainShadow = null;
  let cueCurtainWatchToken = 0;

  function isChatGptDarkTheme() {
    const html = document.documentElement;
    if (html.classList.contains('dark') || html.dataset.theme === 'dark') return true;
    if (html.classList.contains('light') || html.dataset.theme === 'light') return false;
    try {
      const bg = window.getComputedStyle(document.body).backgroundColor;
      const m = bg.match(/\d+/g);
      if (m && m.length >= 3) {
        const lum = (Number(m[0]) * 299 + Number(m[1]) * 587 + Number(m[2]) * 114) / 1000;
        return lum < 128;
      }
    } catch { /* ignore */ }
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches === true;
  }

  function maskSpoilerMessagesInChatGpt() {
    if (host !== 'chatgpt.com') return;
    const isSpoilerText = (raw) => raw.includes('【JackYun CUE') || raw.includes('--- 内部判分依据');
    const isUnsafeContainer = (el) => {
      if (!el || !(el instanceof Element)) return true;
      if (el.matches('body, html, main, [data-app-shell-main-pane], [data-app-shell-frame], [data-thread-user-message-navigation-content], [data-mcp-app-scroll-host], [data-request-input-activity-root], [data-composer-body], [data-thread-scroll-footer], #jackyun-chatgpt-cue-hud, #jackyun-cue-curtain, #jackyun-ai-automation-overlay')) {
        return true;
      }
      if (el.querySelector('[data-composer-body], [data-thread-scroll-footer], [data-thread-user-message-navigation-content], [data-mcp-app-scroll-host], textarea, form, main')) {
        return true;
      }
      return false;
    };

    const candidates = new Set([
      ...document.querySelectorAll('[data-message-author-role="user"], [data-turn-role="user"], [data-message-role="user"], article[data-turn="user"]'),
    ]);

    // Fallback for ChatGPT codex-web where user bubbles don't carry data-message-author-role="user"
    const mainPane = document.querySelector('[data-app-shell-main-pane], main');
    if (mainPane) {
      const walker = document.createTreeWalker(mainPane, NodeFilter.SHOW_TEXT);
      let node = walker.nextNode();
      while (node) {
        const val = String(node.nodeValue || '');
        if (isSpoilerText(val)) {
          let container = node.parentElement;
          if (container && !container.closest('[data-composer-body], #jackyun-chatgpt-cue-hud, #jackyun-cue-curtain, #jackyun-ai-automation-overlay, [data-jackyun-spoiler-masked="1"]')) {
            // Only climb at most 2 levels from inline/leaf element to the immediate user-message text wrapper,
            // and NEVER climb into a layout/thread/turn-list container.
            for (let depth = 0; depth < 2 && container; depth += 1) {
              const parent = container.parentElement;
              if (!parent || isUnsafeContainer(parent)) break;
              const tag = container.tagName;
              const isInlineOrLeaf = ['SPAN', 'P', 'STRONG', 'EM', 'CODE', 'PRE', 'LI'].includes(tag);
              const curText = String(container.textContent || '');
              const parentText = String(parent.textContent || '');
              const parentHasBothMarkers = parentText.includes('【JackYun CUE') && parentText.includes('--- 内部判分依据');
              const curHasBothMarkers = curText.includes('【JackYun CUE') && curText.includes('--- 内部判分依据');
              if (!isInlineOrLeaf && curHasBothMarkers) break;
              if (!isInlineOrLeaf && !parentHasBothMarkers) break;
              if (parentText.length > curText.length + 1200) break;
              container = parent;
            }
            if (container && !isUnsafeContainer(container)) {
              candidates.add(container);
            }
          }
        }
        node = walker.nextNode();
      }
    }

    candidates.forEach((bubble) => {
      if (!bubble || isUnsafeContainer(bubble) || bubble.dataset.jackyunSpoilerMasked === '1') return;
      if (bubble.closest('[data-jackyun-spoiler-masked="1"]')) return;
      const raw = String(bubble.textContent || '');
      if (!isSpoilerText(raw)) return;
      bubble.dataset.jackyunSpoilerMasked = '1';
      const titleMatch = raw.match(/\[第\s*\d+\/\d+\s*题\][^\n]*/);
      const label = titleMatch ? titleMatch[0].trim() : 'JackYun CUE 考官题面';
      const dark = isChatGptDarkTheme();
      const hiddenNodes = [];
      for (const child of [...bubble.childNodes]) {
        if (child.nodeType === Node.ELEMENT_NODE) {
          if (child.classList?.contains('jackyun-spoiler-shield')) continue;
          child.style.display = 'none';
          hiddenNodes.push(child);
        } else if (child.nodeType === Node.TEXT_NODE && String(child.nodeValue || '').trim()) {
          const wrap = document.createElement('span');
          wrap.textContent = child.nodeValue;
          wrap.style.display = 'none';
          bubble.replaceChild(wrap, child);
          hiddenNodes.push(wrap);
        }
      }
      const shield = document.createElement('div');
      shield.className = 'jackyun-spoiler-shield';
      shield.style.cssText = [
        'display:inline-flex;align-items:center;gap:8px;padding:6px 11px;border-radius:10px;font-size:12px;font-weight:600;line-height:1.35;max-width:100%;height:auto;align-self:flex-start;',
        dark
          ? 'background:rgba(30,41,59,0.92);color:#e2e8f0;border:1px solid rgba(148,163,184,0.28);'
          : 'background:#f1f5f9;color:#1e293b;border:1px solid #cbd5e1;',
      ].join('');
      const textSpan = document.createElement('span');
      textSpan.textContent = `已发题：${label}（参考答案已隐藏防剧透）`;
      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.textContent = '查看原文';
      toggleBtn.style.cssText = [
        'border:none;border-radius:6px;padding:2px 7px;font-size:11px;font-weight:600;cursor:pointer;flex-shrink:0;',
        dark ? 'background:rgba(148,163,184,0.2);color:#f8fafc;' : 'background:#e2e8f0;color:#0f172a;',
      ].join('');
      let revealed = false;
      toggleBtn.addEventListener('click', () => {
        revealed = !revealed;
        hiddenNodes.forEach((node) => { node.style.display = revealed ? '' : 'none'; });
        toggleBtn.textContent = revealed ? '收起防剧透' : '查看原文';
      });
      shield.append(textSpan, toggleBtn);
      bubble.appendChild(shield);
    });
  }

  function showCuePrivacyCurtain(titleText, subText) {
    if (host !== 'chatgpt.com') return;
    if (!cueCurtainHost) {
      cueCurtainHost = document.createElement('div');
      cueCurtainHost.id = 'jackyun-cue-curtain';
      cueCurtainShadow = cueCurtainHost.attachShadow({ mode: 'closed' });
      const dark = isChatGptDarkTheme();
      cueCurtainShadow.innerHTML = `
        <style>
          :host { all: initial; }
          .curtain {
            position: fixed; inset: 0; z-index: 2147483630;
            display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px;
            background: ${dark ? 'rgba(13, 17, 23, 0.96)' : 'rgba(248, 250, 252, 0.97)'};
            color: ${dark ? '#f1f5f9' : '#0f172a'};
            backdrop-filter: blur(22px);
            font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", sans-serif;
            text-align: center; padding: 24px;
          }
          .ring {
            width: 32px; height: 32px; border-radius: 999px;
            border: 3px solid ${dark ? 'rgba(148,163,184,0.25)' : 'rgba(15,23,42,0.12)'};
            border-top-color: #2563eb; animation: spin .85s linear infinite;
          }
          @keyframes spin { to { transform: rotate(360deg); } }
          .t { font-size: 16px; font-weight: 700; }
          .s { font-size: 13px; color: ${dark ? '#94a3b8' : '#475569'}; max-width: 420px; line-height: 1.6; }
          .reveal-btn {
            margin-top: 8px; border-radius: 10px; padding: 7px 14px; font-size: 12px; font-weight: 600; cursor: pointer;
            border: 1px solid ${dark ? 'rgba(148,163,184,0.3)' : '#cbd5e1'};
            background: ${dark ? 'rgba(255,255,255,0.08)' : '#ffffff'};
            color: ${dark ? '#e2e8f0' : '#1e293b'};
          }
        </style>
        <div class="curtain" role="status" aria-live="polite">
          <div class="ring"></div>
          <div class="t"></div>
          <div class="s"></div>
          <button type="button" class="reveal-btn">立即显示页面</button>
        </div>
      `;
      cueCurtainShadow.querySelector('.reveal-btn')?.addEventListener('click', () => {
        maskSpoilerMessagesInChatGpt();
        hideCuePrivacyCurtain();
      });
      (document.documentElement || document.body).appendChild(cueCurtainHost);
    }
    const tEl = cueCurtainShadow?.querySelector('.t');
    const sEl = cueCurtainShadow?.querySelector('.s');
    if (tEl) tEl.textContent = titleText || '正在出题，已遮挡参考答案…';
    if (sEl) sEl.textContent = subText || '等 ChatGPT 提出题目后自动显示';
  }

  function hideCuePrivacyCurtain() {
    cueCurtainWatchToken += 1;
    cueCurtainHost?.remove();
    cueCurtainHost = null;
    cueCurtainShadow = null;
  }

  async function waitForChatGptQuestionThenReveal(baselineCount, idxLabel) {
    const token = ++cueCurtainWatchToken;
    const deadline = Date.now() + 25_000;
    let sawNewAssistant = false;
    let stableCount = 0;
    let lastText = '';
    while (Date.now() < deadline && token === cueCurtainWatchToken) {
      maskSpoilerMessagesInChatGpt();
      const responses = assistantResponses();
      const newResponses = responses.filter((el) => el.dataset.jackyunAiBaseline !== 'true');
      if (newResponses.length > 0 || responses.length > baselineCount) {
        sawNewAssistant = true;
        const latest = newResponses.at(-1) || responses.at(-1);
        const curText = cleanElementText(latest);
        const busy = generationBusy();
        if (curText.length >= 6 && !busy) {
          stableCount = curText === lastText ? stableCount + 1 : 0;
          lastText = curText;
          if (stableCount >= 1) {
            maskSpoilerMessagesInChatGpt();
            hideCuePrivacyCurtain();
            setCueHudToast(`第 ${idxLabel} 题已由 ChatGPT 拆解，可以开始作答`);
            latest?.scrollIntoView?.({ behavior: 'smooth', block: 'end' });
            return;
          }
        } else if (curText.length > 0) {
          showCuePrivacyCurtain(`ChatGPT 正在拆解第 ${idxLabel} 题…`, '内部参考答案已隐藏，拆解完成后立即显示');
        }
      }
      await new Promise((r) => setTimeout(r, sawNewAssistant ? 450 : 350));
    }
    if (token === cueCurtainWatchToken) {
      maskSpoilerMessagesInChatGpt();
      hideCuePrivacyCurtain();
      setCueHudToast(`第 ${idxLabel} 题已发送`);
    }
  }

  if (host === 'chatgpt.com') {
    const spoilerObserver = new MutationObserver(() => {
      maskSpoilerMessagesInChatGpt();
    });
    const startSpoilerObserver = () => {
      if (document.body) {
        maskSpoilerMessagesInChatGpt();
        spoilerObserver.observe(document.body, { childList: true, subtree: true });
      }
    };
    if (document.body) startSpoilerObserver();
    else window.addEventListener('DOMContentLoaded', startSpoilerObserver, { once: true });
  }

  async function quickSendInChatGpt(text) {
    const composer = aiComposer();
    if (!composer) {
      setCueHudToast('未找到 ChatGPT 输入框');
      return;
    }
    setNativeValue(composer, text);
    composer.focus();
    await submitPrompt(composer);
  }

  function setCueHudToast(msg) {
    if (!cueHudShadow) return;
    const el = cueHudShadow.querySelector('.toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.toggle('show', Boolean(msg));
    clearTimeout(cueHudToastTimer);
    if (msg) {
      cueHudToastTimer = window.setTimeout(() => {
        el.classList.remove('show');
      }, 3600);
    }
  }

  let cueHudBusyTimer = 0;

  function setCueHudBusy(busy) {
    cueHudBusy = busy;
    if (!busy && cueHudBusyTimer) {
      clearTimeout(cueHudBusyTimer);
      cueHudBusyTimer = 0;
    }
    if (!cueHudShadow) return;
    cueHudShadow.querySelectorAll('[data-rate], [data-nav], [data-send-current]').forEach((el) => {
      el.disabled = busy;
    });
  }

  function sendCueHudCommand(payload, toastText, expectNextQuestion = false) {
    if (cueHudBusy) return;
    if (expectNextQuestion) {
      setCueHudBusy(true);
      const isSendCurrent = payload?.type === 'send-current';
      showCuePrivacyCurtain(
        isSendCurrent ? '正在发送本题给 ChatGPT…' : '正在切换下一题…',
        isSendCurrent
          ? '已先遮挡参考答案与得分点，等 ChatGPT 拆解题意后自动显示'
          : '已先遮挡屏幕防止剧透，等待桌面端推送新题并由 ChatGPT 提问',
      );
      clearTimeout(cueHudBusyTimer);
      cueHudBusyTimer = window.setTimeout(() => {
        // Safety release in case Desktop is already at the last card or offline
        if (cueHudBusy) {
          setCueHudBusy(false);
          hideCuePrivacyCurtain();
          setCueHudToast('推送超时未收到响应，请确认 JackYun Desktop 处于 CUE 学习页后重试');
        }
      }, 10_000);
    }
    setCueHudToast(toastText || '正在同步到 JackYun Desktop…');
    chrome.runtime.sendMessage({ type: 'CUE_QUIZ_COMMAND', payload }).then((resp) => {
      if (!resp?.ok) {
        setCueHudBusy(false);
        hideCuePrivacyCurtain();
        setCueHudToast(resp?.error || '同步失败，请确认桌面端处于 CUE 学习页');
      }
    }).catch(() => {
      setCueHudBusy(false);
      hideCuePrivacyCurtain();
      setCueHudToast('无法连接 JackYun Companion');
    });
  }

  function syncCueHudTheme() {
    if (!cueHudShadow) return;
    const wrap = cueHudShadow.querySelector('.wrap');
    if (!wrap) return;
    wrap.classList.toggle('dark', isChatGptDarkTheme());
  }

  let cueHudPendingRate = null;

  function renderCueHudPendingRate() {
    if (!cueHudShadow) return;
    cueHudShadow.querySelectorAll('[data-rate]').forEach((btn) => {
      const isSelected = Boolean(
        cueHudPendingRate
        && btn.getAttribute('data-rate') === cueHudPendingRate.status
        && Number(btn.getAttribute('data-grade')) === cueHudPendingRate.grade
      );
      btn.classList.toggle('selected', isSelected);
    });
    const confirmRow = cueHudShadow.querySelector('.confirm-row');
    const confirmSendBtn = cueHudShadow.querySelector('.confirm-send-btn');
    const confirmOnlyBtn = cueHudShadow.querySelector('.confirm-only-btn');
    if (!confirmRow || !confirmSendBtn || !confirmOnlyBtn) return;
    if (!cueHudPendingRate) {
      confirmRow.classList.remove('show');
      return;
    }
    const isLast = cueHudState && Number(cueHudState.index) + 1 >= Number(cueHudState.total || 1);
    confirmSendBtn.textContent = isLast
      ? `确认「${cueHudPendingRate.label}」完成`
      : `确认「${cueHudPendingRate.label}」并发下一题 →`;
    confirmOnlyBtn.textContent = '仅记录';
    confirmRow.classList.add('show');
  }

  function ensureChatGptCueHud() {
    if (cueHudHost && cueHudShadow) {
      syncCueHudTheme();
      return;
    }
    cueHudHost = document.createElement('div');
    cueHudHost.id = 'jackyun-chatgpt-cue-hud';
    cueHudShadow = cueHudHost.attachShadow({ mode: 'closed' });
    cueHudShadow.innerHTML = `
      <style>
        :host { all: initial; }
        /* Sleek top-right floating capsule/card — never blocks composer or center chat */
        .wrap {
          position: fixed; top: 14px; right: 18px; z-index: 2147483640;
          width: 276px; max-width: calc(100vw - 28px);
          border-radius: 16px; border: 1px solid rgba(15, 23, 42, 0.1);
          background: rgba(255, 255, 255, 0.88); color: #0f172a;
          box-shadow: 0 10px 32px rgba(15, 23, 42, 0.12), 0 1px 2px rgba(15, 23, 42, 0.06);
          backdrop-filter: blur(20px) saturate(160%);
          font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", sans-serif;
          font-size: 12px; line-height: 1.4; overflow: hidden;
          transition: width .18s ease, box-shadow .18s ease;
        }
        .wrap.min { width: auto; border-radius: 999px; }
        .wrap.min .body { display: none; }
        .hdr { display: flex; align-items: center; gap: 7px; padding: 8px 10px; border-bottom: 1px solid rgba(15, 23, 42, 0.07); cursor: pointer; user-select: none; }
        .wrap.min .hdr { border-bottom: none; padding: 6px 11px; }
        .dot { width: 7px; height: 7px; border-radius: 999px; background: #10b981; box-shadow: 0 0 0 3px rgba(16, 185, 129, 0.18); flex-shrink: 0; }
        .title { font-weight: 650; font-size: 11.5px; color: #0f172a; flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .badge { font-size: 10.5px; font-weight: 700; padding: 1.5px 7px; border-radius: 999px; background: rgba(37, 99, 235, 0.1); color: #1d4ed8; font-variant-numeric: tabular-nums; }
        .icon-btn { border: none; background: transparent; color: #64748b; width: 22px; height: 22px; border-radius: 999px; cursor: pointer; font-size: 13px; display: grid; place-items: center; flex-shrink: 0; }
        .icon-btn:hover { background: rgba(15, 23, 42, 0.08); color: #0f172a; }
        .body { padding: 9px 10px 10px; display: flex; flex-direction: column; gap: 7px; }
        .sub { font-size: 10.5px; font-weight: 500; color: #64748b; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .prompt-box { padding: 7px 9px; border-radius: 10px; background: rgba(15, 23, 42, 0.04); border: 1px solid rgba(15, 23, 42, 0.06); color: #0f172a; font-size: 11.5px; font-weight: 550; line-height: 1.45; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; word-break: break-word; }
        .grid4 { display: grid; grid-template-columns: repeat(4, 1fr); gap: 5px; }
        .nav-row { display: grid; grid-template-columns: auto auto auto 1fr; gap: 5px; }
        .confirm-row { display: none; grid-template-columns: 1fr auto; gap: 5px; }
        .confirm-row.show { display: grid; }
        .chips { display: flex; flex-wrap: wrap; gap: 4px; }
        .btn { border: 1px solid rgba(15, 23, 42, 0.1); background: rgba(15, 23, 42, 0.04); color: #1e293b; border-radius: 9px; padding: 5px 7px; font-size: 11px; font-weight: 600; cursor: pointer; text-align: center; transition: background .12s, border-color .12s, transform .08s, box-shadow .12s; white-space: nowrap; }
        .btn:hover:not(:disabled) { background: rgba(15, 23, 42, 0.09); }
        .btn:active:not(:disabled) { transform: scale(0.97); }
        .btn:disabled { opacity: 0.45; cursor: not-allowed; }
        .btn.r1 { border-color: rgba(225, 29, 72, 0.25); background: rgba(244, 63, 94, 0.08); color: #be123c; }
        .btn.r2 { border-color: rgba(217, 119, 6, 0.25); background: rgba(245, 158, 11, 0.09); color: #b45309; }
        .btn.r3 { border-color: rgba(5, 150, 105, 0.25); background: rgba(16, 185, 129, 0.09); color: #047857; }
        .btn.r4 { border-color: rgba(2, 132, 199, 0.25); background: rgba(14, 165, 233, 0.09); color: #0369a1; }
        .btn.selected { box-shadow: 0 0 0 2px currentColor; transform: translateY(-0.5px); }
        .btn.confirm-send-btn { background: #10b981; border-color: #059669; color: #ffffff; font-weight: 700; }
        .btn.confirm-send-btn:hover:not(:disabled) { background: #059669; }
        .btn.send-cur { background: rgba(37, 99, 235, 0.1); border-color: rgba(37, 99, 235, 0.28); color: #1d4ed8; }
        .btn.send-cur:hover:not(:disabled) { background: rgba(37, 99, 235, 0.18); }
        .btn.chip { padding: 3.5px 8px; border-radius: 999px; font-size: 10.5px; font-weight: 550; }
        .btn.suggested { box-shadow: 0 0 0 2px #10b981, 0 0 12px rgba(16, 185, 129, 0.45); position: relative; }
        .btn.suggested::after { content: 'AI'; position: absolute; top: -6px; right: -4px; font-size: 8px; font-weight: 800; padding: 0.5px 3.5px; border-radius: 999px; background: #10b981; color: #fff; }
        .upgrade-row { display: none; }
        .upgrade-row.show { display: flex; }
        .btn.upgrade-pts-btn { width: 100%; background: rgba(139, 92, 246, 0.14); border-color: rgba(139, 92, 246, 0.36); color: #6d28d9; font-size: 10.5px; }
        .btn.upgrade-pts-btn:hover:not(:disabled) { background: rgba(139, 92, 246, 0.24); }
        .toast { display: none; padding: 5px 8px; border-radius: 8px; background: rgba(16, 185, 129, 0.12); color: #065f46; border: 1px solid rgba(16, 185, 129, 0.28); font-size: 10.5px; font-weight: 600; }
        .toast.show { display: block; }

        /* Dark theme */
        .wrap.dark { background: rgba(20, 24, 33, 0.86); color: #f1f5f9; border-color: rgba(255, 255, 255, 0.12); box-shadow: 0 14px 40px rgba(0, 0, 0, 0.45); }
        .wrap.dark .hdr { border-bottom-color: rgba(255, 255, 255, 0.08); }
        .wrap.dark .title { color: #f8fafc; }
        .wrap.dark .badge { background: rgba(59, 130, 246, 0.22); color: #93c5fd; }
        .wrap.dark .icon-btn { color: #94a3b8; }
        .wrap.dark .icon-btn:hover { background: rgba(255, 255, 255, 0.1); color: #ffffff; }
        .wrap.dark .sub { color: #94a3b8; }
        .wrap.dark .prompt-box { background: rgba(255, 255, 255, 0.05); border-color: rgba(255, 255, 255, 0.08); color: #f1f5f9; }
        .wrap.dark .btn { border-color: rgba(255, 255, 255, 0.12); background: rgba(255, 255, 255, 0.06); color: #e2e8f0; }
        .wrap.dark .btn:hover:not(:disabled) { background: rgba(255, 255, 255, 0.13); }
        .wrap.dark .btn.r1 { border-color: rgba(244, 63, 94, 0.4); background: rgba(244, 63, 94, 0.15); color: #fda4af; }
        .wrap.dark .btn.r2 { border-color: rgba(245, 158, 11, 0.4); background: rgba(245, 158, 11, 0.15); color: #fcd34d; }
        .wrap.dark .btn.r3 { border-color: rgba(16, 185, 129, 0.4); background: rgba(16, 185, 129, 0.15); color: #6ee7b7; }
        .wrap.dark .btn.r4 { border-color: rgba(56, 189, 248, 0.4); background: rgba(56, 189, 248, 0.15); color: #7dd3fc; }
        .wrap.dark .btn.confirm-send-btn { background: #10b981; border-color: #34d399; color: #052e16; }
        .wrap.dark .btn.send-cur { background: rgba(59, 130, 246, 0.2); border-color: rgba(59, 130, 246, 0.4); color: #93c5fd; }
        .wrap.dark .btn.upgrade-pts-btn { background: rgba(139, 92, 246, 0.22); border-color: rgba(167, 139, 250, 0.42); color: #ddd6fe; }
        .wrap.dark .toast { background: rgba(16, 185, 129, 0.16); color: #6ee7b7; border-color: rgba(16, 185, 129, 0.32); }
      </style>
      <section class="wrap" role="region" aria-label="JackYun CUE 联动">
        <header class="hdr" title="点击折叠或展开">
          <span class="dot"></span>
          <span class="title">JackYun CUE</span>
          <span class="badge">1/1</span>
          <button class="icon-btn min-btn" type="button" title="折叠为胶囊">—</button>
          <button class="icon-btn close-btn" type="button" title="关闭">×</button>
        </header>
        <div class="body">
          <div class="sub"></div>
          <div class="prompt-box"></div>
          <div class="grid4">
            <button type="button" class="btn r1" data-rate="unclear" data-grade="1">忘了</button>
            <button type="button" class="btn r2" data-rate="partial" data-grade="2">模糊</button>
            <button type="button" class="btn r3" data-rate="stable" data-grade="3">想起</button>
            <button type="button" class="btn r4" data-rate="stable" data-grade="4">秒过</button>
          </div>
          <div class="confirm-row">
            <button type="button" class="btn confirm-send-btn"></button>
            <button type="button" class="btn confirm-only-btn">仅记录</button>
          </div>
          <div class="nav-row">
            <button type="button" class="btn" data-nav="prev" title="切换到上一题（不自动发题）">←</button>
            <button type="button" class="btn" data-nav="skip" title="本轮稍后跳过（不自动发题）">跳过</button>
            <button type="button" class="btn" data-nav="next" title="切换到下一题（不自动发题）">→</button>
            <button type="button" class="btn send-cur" data-send-current="1">发本题给 AI</button>
          </div>
          <div class="chips">
            <button type="button" class="btn chip" data-followup="grade">实质批改</button>
            <button type="button" class="btn chip" data-followup="example">通俗例子</button>
            <button type="button" class="btn chip" data-followup="pitfall">易错点</button>
          </div>
          <div class="upgrade-row">
            <button type="button" class="btn upgrade-pts-btn"></button>
          </div>
          <div class="toast" role="status"></div>
        </div>
      </section>
    `;

    syncCueHudTheme();

    const toggleMin = () => {
      cueHudMinimized = !cueHudMinimized;
      cueHudShadow.querySelector('.wrap')?.classList.toggle('min', cueHudMinimized);
    };
    cueHudShadow.querySelector('.min-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleMin();
    });
    cueHudShadow.querySelector('.hdr')?.addEventListener('click', (e) => {
      if (e.target instanceof Element && e.target.closest('button')) return;
      toggleMin();
    });
    cueHudShadow.querySelector('.close-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      cueHudDismissed = true;
      cueHudPendingRate = null;
      cueHudHost?.remove();
      cueHudHost = null;
      cueHudShadow = null;
    });

    const commitPendingRate = (autoSendNext) => {
      if (!cueHudPendingRate) return;
      const { status, grade, label } = cueHudPendingRate;
      const isLast = cueHudState && Number(cueHudState.index) + 1 >= Number(cueHudState.total || 1);
      cueHudPendingRate = null;
      renderCueHudPendingRate();
      sendCueHudCommand(
        { type: 'rate', cueId: cueHudState?.cueId || '', status, grade, autoSendNext: autoSendNext && !isLast, advanceAfter: true },
        isLast ? `已记录「${label}」（本组最后一题）` : autoSendNext ? `已记录「${label}」，正在发下一题…` : `已记录「${label}」，已切到下一题`,
        autoSendNext && !isLast,
      );
    };

    // 2-step rating: 1st click selects status, 2nd click on same button (or confirm button) sends!
    cueHudShadow.querySelectorAll('[data-rate]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const status = btn.getAttribute('data-rate');
        const grade = Number(btn.getAttribute('data-grade'));
        const label = String(btn.textContent || '').trim();
        if (cueHudPendingRate && cueHudPendingRate.status === status && cueHudPendingRate.grade === grade) {
          commitPendingRate(true);
          return;
        }
        cueHudPendingRate = { status, grade, label };
        renderCueHudPendingRate();
        setCueHudToast(`已选「${label}」，再点一次或点下方绿色按钮确认发送`);
      });
    });
    cueHudShadow.querySelector('.confirm-send-btn')?.addEventListener('click', () => commitPendingRate(true));
    cueHudShadow.querySelector('.confirm-only-btn')?.addEventListener('click', () => commitPendingRate(false));

    // Navigation only switches Desktop card & HUD preview — never auto-sends to ChatGPT
    cueHudShadow.querySelectorAll('[data-nav]').forEach((btn) => {
      btn.addEventListener('click', () => {
        cueHudPendingRate = null;
        renderCueHudPendingRate();
        const nav = btn.getAttribute('data-nav');
        const label = nav === 'prev' ? '上一题' : nav === 'skip' ? '稍后跳过' : '下一题';
        sendCueHudCommand(
          { type: nav, cueId: cueHudState?.cueId || '', autoSendNext: false },
          `已切换到${label}（未自动发题）`,
          false,
        );
      });
    });

    // Explicit button to send current card to ChatGPT when user wants it
    cueHudShadow.querySelector('[data-send-current]')?.addEventListener('click', () => {
      cueHudPendingRate = null;
      renderCueHudPendingRate();
      sendCueHudCommand(
        { type: 'send-current', cueId: cueHudState?.cueId || '' },
        '正在将本题发送给 ChatGPT 拆解…',
        true,
      );
    });
    const followups = {
      grade: '请先按【学科考纲真实标准】实质评判我刚才的作答/语音口述（不要因为原卡得分点写得水就放水，也不要因为换了同义说法就判错），逐条指出答对、部分答对和漏掉的逻辑，并明确区分我是「独立答对」还是「经提示后才答对」（提示后才答出则最高建议「模糊(2)」）。末尾请务必附上：\n【建议自评】忘了(1) / 模糊(2) / 想起(3) / 秒过(4)\n若发现原卡得分点太简略或有遗漏，请再附：\n【建议升级得分点】\n- 精炼采分点1\n- 精炼采分点2',
      example: '这道题还是有点抽象，请举一个最直观的具体算式或生活类比（不要太长），帮我瞬间理解它在问什么。',
      pitfall: '请告诉我考场遇到这道 CUE 时最容易踩的 1–2 个坑，以及怎么一眼识别该用这个方法。',
    };
    cueHudShadow.querySelectorAll('[data-followup]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-followup');
        if (key && followups[key]) {
          void quickSendInChatGpt(followups[key]);
          setCueHudToast(`已发送追问：${btn.textContent}`);
        }
      });
    });
    cueHudShadow.querySelector('.upgrade-pts-btn')?.addEventListener('click', () => {
      if (!cueHudUpgradedPoints.length || !cueHudState?.cueId) return;
      const pts = [...cueHudUpgradedPoints];
      cueHudUpgradedPoints = [];
      renderCueHudAiSuggestions();
      sendCueHudCommand(
        { type: 'upgrade-points', cueId: cueHudState.cueId, markingPoints: pts },
        `已回传 ${pts.length} 条精炼得分点到桌面端！`,
        false,
      );
    });
    (document.documentElement || document.body).appendChild(cueHudHost);
  }

  let cueHudSuggestedGrade = 0;
  let cueHudUpgradedPoints = [];
  let cueHudLastScannedReply = '';

  function renderCueHudAiSuggestions() {
    if (!cueHudShadow) return;
    cueHudShadow.querySelectorAll('[data-rate]').forEach((btn) => {
      const g = Number(btn.getAttribute('data-grade'));
      btn.classList.toggle('suggested', cueHudSuggestedGrade > 0 && g === cueHudSuggestedGrade);
    });
    const row = cueHudShadow.querySelector('.upgrade-row');
    const upBtn = cueHudShadow.querySelector('.upgrade-pts-btn');
    if (row && upBtn) {
      if (cueHudUpgradedPoints.length > 0) {
        upBtn.textContent = `✨ 一键升级本卡得分点（${cueHudUpgradedPoints.length} 条）`;
        row.classList.add('show');
      } else {
        row.classList.remove('show');
      }
    }
  }

  function scanChatGptCueFeedback() {
    if (host !== 'chatgpt.com' || !cueHudShadow || !cueHudState?.active) return;
    const responses = assistantResponses();
    const latest = responses.at(-1);
    if (!latest) return;
    const text = cleanElementText(latest);
    if (!text || text === cueHudLastScannedReply) return;
    cueHudLastScannedReply = text;

    // 1. Parse 【建议自评】... (1/2/3/4 or 忘了/模糊/想起/秒过)
    let nextGrade = 0;
    const gradeMatch = text.match(/【\s*建议自评\s*】[^\n]{0,40}/);
    if (gradeMatch) {
      const seg = gradeMatch[0];
      if (/[（(]?\s*1\s*[)）]?|忘了/.test(seg)) nextGrade = 1;
      else if (/[（(]?\s*2\s*[)）]?|模糊/.test(seg)) nextGrade = 2;
      else if (/[（(]?\s*4\s*[)）]?|秒过/.test(seg)) nextGrade = 4;
      else if (/[（(]?\s*3\s*[)）]?|想起/.test(seg)) nextGrade = 3;
    }
    if (nextGrade > 0) cueHudSuggestedGrade = nextGrade;

    // 2. Parse 【建议升级得分点】 bullet lines
    const upIdx = text.search(/【\s*建议升级得分点\s*】/);
    if (upIdx >= 0) {
      const after = text.slice(upIdx).replace(/^【\s*建议升级得分点\s*】[:：\s]*/, '');
      const lines = after.split(/\r?\n/).map((l) => l.trim());
      const pts = [];
      for (const line of lines) {
        if (!line) { if (pts.length) break; continue; }
        if (/^【/.test(line)) break;
        const m = line.match(/^(?:[-•*]|\d+[.)、])\s*(.+)$/);
        if (m && m[1].trim().length >= 3) {
          pts.push(m[1].trim().slice(0, 220));
          if (pts.length >= 6) break;
        } else if (pts.length) {
          break;
        }
      }
      if (pts.length > 0) cueHudUpgradedPoints = pts;
    }
    renderCueHudAiSuggestions();
  }

  function showChatGptCueHud(meta, toast) {
    if (host !== 'chatgpt.com' || !meta?.active) return;
    const changedCard = Boolean(cueHudState && cueHudState.cueId !== meta.cueId);
    cueHudDismissed = false;
    cueHudState = meta;
    ensureChatGptCueHud();
    if (!cueHudShadow) return;
    if (changedCard) {
      cueHudPendingRate = null;
      cueHudSuggestedGrade = 0;
      cueHudUpgradedPoints = [];
      renderCueHudPendingRate();
      renderCueHudAiSuggestions();
    }
    const badge = cueHudShadow.querySelector('.badge');
    if (badge) badge.textContent = `${(Number(meta.index) || 0) + 1}/${Math.max(1, Number(meta.total) || 1)}`;
    const sub = cueHudShadow.querySelector('.sub');
    if (sub) sub.textContent = [meta.subjectName, meta.unit].filter(Boolean).join(' · ') || 'JackYun Desktop 实时联动中';
    const box = cueHudShadow.querySelector('.prompt-box');
    if (box) box.textContent = meta.cardPrompt || '等待推送下一张 CUE…';
    if (toast) setCueHudToast(toast);
  }

  // Lightweight live poll while on supported pages so Desktop CUE quiz & Web AI relay respond in ~1-2s
  if (host === 'chatgpt.com') {
    const pollBridge = () => {
      if (document.hidden) return;
      try {
        scanChatGptCueFeedback();
        chrome.runtime.sendMessage({ type: 'CUE_QUIZ_PULL' }).then((resp) => {
          const meta = resp?.result?.sessionMeta;
          if (meta?.active && !cueHudDismissed) {
            if (!cueHudState || cueHudState.cueId !== meta.cueId || cueHudState.index !== meta.index || cueHudState.total !== meta.total) {
              const syncToast = cueHudState ? `已同步桌面端进度：第 ${(Number(meta.index) || 0) + 1}/${Math.max(1, Number(meta.total) || 1)} 题` : '';
              showChatGptCueHud(meta, syncToast);
            }
          } else if (meta && !meta.active && cueHudHost) {
            cueHudHost.remove();
            cueHudHost = null;
            cueHudShadow = null;
            cueHudState = null;
          }
        }).catch(() => {});
      } catch { /* ignore extension reload */ }
    };
    window.setTimeout(pollBridge, 500);
    window.setInterval(pollBridge, 1200);
  }

  // Trigger Web AI relay pull on any supported study/AI page while visible
  const pollWebAiRelay = () => {
    if (document.hidden) return;
    try {
      chrome.runtime.sendMessage({ type: 'WEB_AI_PULL' }).catch(() => {});
    } catch { /* ignore extension reload */ }
  };
  window.setTimeout(pollWebAiRelay, 800);
  window.setInterval(pollWebAiRelay, 2200);
})();
