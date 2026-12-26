(() => {
  if (globalThis.__jackyunChatGptCockpitLoaded) return;
  if (location.hostname !== 'chatgpt.com') return;
  globalThis.__jackyunChatGptCockpitLoaded = true;

  const STORAGE_KEY = 'jackyun_workspace_prefs_v2';
  let isOpen = false;
  let dockWidth = 350;
  let activeTab = 'cue'; // 'cue' | 'context' | 'capture' | 'tasks' | 'outline'
  let spoilerModeGlobal = false;
  let studyContext = null;
  let selectedWeakIds = new Set();
  let expandedCueIds = new Map(); // cueId -> boolean (manual expand/collapse override)
  let captureKind = 'cue'; // 'cue' | 'note' | 'task'
  let liveCueBridge = { state: null, draft: null, syncDelaySec: 8 };
  let cockpitHost = null;
  let cockpitShadow = null;
  let selBarHost = null;
  let selBarShadow = null;
  let toastTimer = null;

  const GRADE_LABELS = { 1: '忘了', 2: '模糊', 3: '想起', 4: '秒过', 0: '跳过' };

  function loadPrefs() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const p = JSON.parse(raw);
      if (typeof p.spoilerModeGlobal === 'boolean') spoilerModeGlobal = p.spoilerModeGlobal;
      if (typeof p.isOpen === 'boolean') isOpen = p.isOpen;
      if (typeof p.dockWidth === 'number' && p.dockWidth >= 320 && p.dockWidth <= 540) dockWidth = p.dockWidth;
    } catch { /* ignore */ }
  }
  function savePrefs() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ spoilerModeGlobal, isOpen, dockWidth }));
    } catch { /* ignore */ }
  }
  loadPrefs();

  function isDarkPage() {
    const html = document.documentElement;
    if (html.classList.contains('dark') || html.getAttribute('data-theme') === 'dark') return true;
    if (html.classList.contains('light') || html.getAttribute('data-theme') === 'light') return false;
    return window.matchMedia?.('(prefers-color-scheme: dark)')?.matches ?? true;
  }

  function cleanText(el) {
    if (!el) return '';
    return String(el.innerText || el.textContent || '')
      .replace(/\u200b/g, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function escapeHtml(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  function escapeAttr(s) {
    return escapeHtml(s).replace(/"/g, '&quot;');
  }

  function getComposer() {
    return (
      document.querySelector('#prompt-textarea[contenteditable="true"]') ||
      document.querySelector('#prompt-textarea') ||
      document.querySelector('div[contenteditable="true"][role="textbox"]') ||
      document.querySelector('textarea')
    );
  }

  function sendToChatGpt(text, autoSubmit = true) {
    if (!text || !String(text).trim()) return false;
    if (autoSubmit) {
      // Delegate to content.js's battle-tested ProseMirror injector + submitter
      dispatchCueAction({ action: 'send-chat', text: String(text).trim() });
      return true;
    }
    const composer = getComposer();
    if (!composer) {
      showToast('未找到 ChatGPT 输入框，请先进入对话页');
      return false;
    }
    composer.focus();
    composer.textContent = text;
    composer.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
    return true;
  }

  function getAssistantMessages() {
    const nodes = [...document.querySelectorAll('[data-message-author-role="assistant"]')];
    if (nodes.length) return nodes;
    return [...document.querySelectorAll('article')].filter((el) => !el.querySelector('[data-message-author-role="user"]'));
  }

  function getUserMessages() {
    return [...document.querySelectorAll('[data-message-author-role="user"]')];
  }

  function findPrecedingUserPrompt(assistantEl) {
    const turns = [...document.querySelectorAll('[data-message-author-role]')];
    const idx = turns.indexOf(assistantEl);
    for (let i = idx - 1; i >= 0; i -= 1) {
      if (turns[i].getAttribute('data-message-author-role') === 'user') {
        const t = cleanText(turns[i]);
        if (t && !t.startsWith('【JackYun')) return t.slice(0, 320);
      }
    }
    return '';
  }

  function extractMarkingPoints(text) {
    const lines = String(text || '').split(/\r?\n/).map((l) => l.trim());
    const pts = [];
    for (const line of lines) {
      const m = line.match(/^(?:[-•*]|\d+[.)、])\s*(.{4,160})$/);
      if (m) {
        pts.push(m[1].replace(/\*\*/g, '').trim());
        if (pts.length >= 6) break;
      }
    }
    return pts;
  }

  function showToast(msg, ms = 2800) {
    if (!cockpitShadow) return;
    const el = cockpitShadow.querySelector('.ck-toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    if (toastTimer) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => el.classList.remove('show'), ms);
  }

  function dispatchCueAction(detail) {
    window.dispatchEvent(new CustomEvent('jy-cue-action', { detail }));
  }

  /* ================= Page Styles: Docked Split-Pane Reflow + Spoiler Mask ================= */
  function injectPageStyles() {
    if (document.getElementById('jy-cockpit-page-styles')) return;
    const style = document.createElement('style');
    style.id = 'jy-cockpit-page-styles';
    style.textContent = `
      html[data-jy-workspace-open="1"] body {
        width: calc(100vw - var(--jy-dock-width, 350px)) !important;
        max-width: calc(100vw - var(--jy-dock-width, 350px)) !important;
        overflow-x: hidden !important;
        transition: width 0.32s cubic-bezier(0.22, 1, 0.36, 1), max-width 0.32s cubic-bezier(0.22, 1, 0.36, 1);
      }
      html[data-jy-workspace-open="1"] #root,
      html[data-jy-workspace-open="1"] #__next,
      html[data-jy-workspace-open="1"] [data-app-shell-frame="true"] {
        width: calc(100vw - var(--jy-dock-width, 350px)) !important;
        max-width: calc(100vw - var(--jy-dock-width, 350px)) !important;
        min-width: 0 !important;
        transition: width 0.32s cubic-bezier(0.22, 1, 0.36, 1), max-width 0.32s cubic-bezier(0.22, 1, 0.36, 1);
      }
      html[data-jy-workspace-open="1"] main {
        max-width: 100% !important;
        min-width: 0 !important;
      }
      .jy-msg-bar {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        margin-top: 8px;
        padding: 3px 6px;
        border-radius: 10px;
        border: 1px solid rgba(148, 163, 184, 0.22);
        background: rgba(15, 23, 42, 0.035);
        font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", sans-serif;
        font-size: 11px;
        opacity: 0.72;
        transition: opacity 0.16s ease, border-color 0.16s ease;
      }
      .jy-msg-bar:hover { opacity: 1; border-color: rgba(16, 185, 129, 0.45); }
      html.dark .jy-msg-bar, html[data-theme="dark"] .jy-msg-bar {
        background: rgba(255, 255, 255, 0.04);
        border-color: rgba(255, 255, 255, 0.1);
      }
      .jy-msg-btn {
        appearance: none; border: none; background: transparent; color: inherit;
        font-size: 11px; font-weight: 600; padding: 2px 7px; border-radius: 7px;
        cursor: pointer; opacity: 0.85; transition: background 0.14s ease, opacity 0.14s ease;
      }
      .jy-msg-btn:hover { background: rgba(16, 185, 129, 0.16); opacity: 1; }
      .jy-msg-btn.active { background: rgba(16, 185, 129, 0.22); color: #10b981; opacity: 1; }
      .jy-spoiler-block {
        position: relative; filter: blur(7px); opacity: 0.42; cursor: pointer;
        user-select: none; transition: filter 0.22s ease, opacity 0.22s ease; border-radius: 8px;
      }
      .jy-spoiler-block:hover { opacity: 0.65; }
      .jy-spoiler-block.jy-revealed { filter: none; opacity: 1; cursor: auto; user-select: text; }
      .jy-outline-flash {
        outline: 2px solid rgba(16, 185, 129, 0.75) !important; outline-offset: 6px; border-radius: 12px;
      }
    `;
    document.head.appendChild(style);
  }

  function applySpoilerToMessage(msgEl, enable) {
    const md = msgEl.querySelector('.markdown, .prose') || msgEl;
    const blocks = [...md.children].filter((el) => !el.classList.contains('jy-msg-bar'));
    if (!blocks.length) return;
    if (enable) {
      msgEl.dataset.jySpoiler = '1';
      blocks.forEach((b, idx) => {
        if (idx === 0) return;
        b.classList.add('jy-spoiler-block');
        b.classList.remove('jy-revealed');
        if (!b.dataset.jySpoilerBound) {
          b.dataset.jySpoilerBound = '1';
          b.addEventListener('click', (e) => {
            if (b.classList.contains('jy-spoiler-block') && !b.classList.contains('jy-revealed')) {
              e.stopPropagation();
              b.classList.add('jy-revealed');
            }
          });
        }
      });
    } else {
      delete msgEl.dataset.jySpoiler;
      blocks.forEach((b) => b.classList.remove('jy-spoiler-block', 'jy-revealed'));
    }
  }

  function openCaptureDrawer(kind, preset = {}) {
    captureKind = kind;
    activeTab = 'capture';
    setWorkspaceOpen(true);
    renderActiveTab();
    renderCaptureTab(preset);
  }

  function attachMessageActionBars() {
    injectPageStyles();
    const msgs = getAssistantMessages();
    msgs.forEach((msgEl, idx) => {
      if (spoilerModeGlobal && idx === msgs.length - 1 && !msgEl.dataset.jySpoilerAutoDone) {
        msgEl.dataset.jySpoilerAutoDone = '1';
        applySpoilerToMessage(msgEl, true);
      }
      if (msgEl.querySelector(':scope > .jy-msg-bar') || msgEl.dataset.jyBarAttached) return;
      const text = cleanText(msgEl);
      if (text.length < 24) return;
      msgEl.dataset.jyBarAttached = '1';

      const bar = document.createElement('div');
      bar.className = 'jy-msg-bar';
      const makeBtn = (label, title, onClick) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'jy-msg-btn';
        b.textContent = label;
        b.title = title;
        b.addEventListener('click', (e) => { e.stopPropagation(); onClick(b); });
        return b;
      };

      bar.appendChild(makeBtn('收为 CUE', '将此条讲解收为 JackYun CUE 闪卡', () => {
        const raw = cleanText(msgEl);
        openCaptureDrawer('cue', {
          prompt: findPrecedingUserPrompt(msgEl) || raw.split('\n')[0].slice(0, 120),
          answer: raw,
          markingPoints: extractMarkingPoints(raw).join('\n'),
        });
      }));
      bar.appendChild(makeBtn('存笔记', '保存到 JackYun 笔记库', () => {
        const raw = cleanText(msgEl);
        const titleGuess = findPrecedingUserPrompt(msgEl).slice(0, 48) || document.title.replace(/\s*[-|]\s*ChatGPT.*$/i, '').trim() || 'ChatGPT 学习笔记';
        openCaptureDrawer('note', { title: titleGuess, content: raw });
      }));
      bar.appendChild(makeBtn('加待办', '添加到 JackYun 今日待办', () => {
        const raw = cleanText(msgEl);
        openCaptureDrawer('task', { title: findPrecedingUserPrompt(msgEl).slice(0, 64) || raw.split('\n')[0].slice(0, 64), notes: raw.slice(0, 500) });
      }));
      bar.appendChild(makeBtn('遮罩步骤', '开启/关闭分步防剧透遮罩（点击段落逐块揭开）', (btn) => {
        const next = msgEl.dataset.jySpoiler !== '1';
        applySpoilerToMessage(msgEl, next);
        btn.classList.toggle('active', next);
        btn.textContent = next ? '取消遮罩' : '遮罩步骤';
      }));
      msgEl.appendChild(bar);
    });
  }

  /* ================= Text Selection Floating Mini-Bar ================= */
  function hideSelectionBar() {
    if (selBarHost) selBarHost.style.display = 'none';
  }

  function ensureSelectionBar() {
    if (selBarHost) return;
    selBarHost = document.createElement('div');
    selBarHost.id = 'jackyun-sel-bar-host';
    selBarHost.style.cssText = 'position:fixed;z-index:2147483645;display:none;';
    selBarShadow = selBarHost.attachShadow({ mode: 'open' });
    selBarShadow.innerHTML = `
      <style>
        .bar {
          display: flex; align-items: center; gap: 4px; padding: 4px 6px; border-radius: 999px;
          background: rgba(16, 18, 24, 0.92); backdrop-filter: blur(18px) saturate(160%);
          border: 1px solid rgba(255, 255, 255, 0.14); box-shadow: 0 10px 28px rgba(0, 0, 0, 0.36);
          font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", sans-serif;
        }
        button {
          appearance: none; border: none; background: transparent; color: #f1f5f9;
          font-size: 11px; font-weight: 600; padding: 4px 8px; border-radius: 999px; cursor: pointer; white-space: nowrap;
        }
        button:hover { background: rgba(16, 185, 129, 0.25); color: #6ee7b7; }
        .sep { width: 1px; height: 12px; background: rgba(255, 255, 255, 0.14); }
      </style>
      <div class="bar">
        <button data-act="cue">收为 CUE</button>
        <button data-act="note">存笔记</button>
        <button data-act="task">加待办</button>
        <span class="sep"></span>
        <button data-act="explain">再讲细点</button>
      </div>
    `;
    let currentSelText = '';
    selBarShadow.querySelectorAll('button').forEach((btn) => {
      btn.addEventListener('mousedown', (e) => {
        e.preventDefault(); e.stopPropagation();
        const act = btn.getAttribute('data-act');
        const txt = currentSelText;
        hideSelectionBar();
        if (!txt) return;
        if (act === 'cue') openCaptureDrawer('cue', { prompt: txt.split('\n')[0].slice(0, 120), answer: txt, markingPoints: extractMarkingPoints(txt).join('\n') });
        else if (act === 'note') openCaptureDrawer('note', { title: txt.split('\n')[0].slice(0, 48), content: txt });
        else if (act === 'task') openCaptureDrawer('task', { title: txt.split('\n')[0].slice(0, 80), notes: txt });
        else if (act === 'explain') sendToChatGpt(`请用更通俗直观的方式+一个具体例子，再解释一下这段内容：\n「${txt.slice(0, 600)}」`);
      });
    });
    selBarHost._setText = (t) => { currentSelText = t; };
    document.documentElement.appendChild(selBarHost);
  }

  document.addEventListener('mouseup', (e) => {
    if (e.target === cockpitHost || e.target === selBarHost) return;
    window.setTimeout(() => {
      const sel = window.getSelection();
      const text = sel ? sel.toString().trim() : '';
      if (text.length < 6 || text.length > 3500) { hideSelectionBar(); return; }
      const range = sel.rangeCount ? sel.getRangeAt(0) : null;
      if (!range) return;
      const rect = range.getBoundingClientRect();
      if (!rect || (!rect.width && !rect.height)) return;
      ensureSelectionBar();
      selBarHost._setText(text);
      // Place below the selection by default so we never cover ChatGPT's native "Ask ChatGPT" button above the text.
      // Only flip above if near the bottom of the viewport, leaving extra clearance (~82px) above ChatGPT's native pill.
      const preferBelowTop = rect.bottom + 10;
      const fitsBelow = preferBelowTop + 44 <= window.innerHeight - 12;
      const topPos = fitsBelow ? preferBelowTop : Math.max(12, rect.top - 84);
      selBarHost.style.top = `${topPos}px`;
      selBarHost.style.left = `${Math.min(window.innerWidth - 290, Math.max(12, rect.left + rect.width / 2 - 135))}px`;
      selBarHost.style.display = 'block';
    }, 10);
  });
  document.addEventListener('mousedown', (e) => { if (e.target !== selBarHost) hideSelectionBar(); });

  /* ================= Docked JackYun Platform Split-Pane Workspace ================= */
  function setWorkspaceOpen(open) {
    isOpen = Boolean(open);
    savePrefs();
    document.documentElement.dataset.jyWorkspaceOpen = isOpen ? '1' : '0';
    document.documentElement.style.setProperty('--jy-dock-width', `${dockWidth}px`);
    ensureCockpit();
    syncCockpitVisibility();
    window.dispatchEvent(new CustomEvent('jy-workspace-toggle', { detail: { open: isOpen, width: dockWidth } }));
    if (isOpen) {
      dispatchCueAction({ action: 'pull-state' });
      renderActiveTab();
      void fetchStudyContext();
    }
  }

  function ensureCockpit() {
    if (cockpitHost) return;
    injectPageStyles();
    cockpitHost = document.createElement('div');
    cockpitHost.id = 'jackyun-study-cockpit-host';
    cockpitHost.style.cssText = 'position:fixed;top:0;right:0;bottom:0;z-index:2147483640;pointer-events:none;';
    cockpitShadow = cockpitHost.attachShadow({ mode: 'open' });
    cockpitShadow.innerHTML = `
      <style>
        * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "PingFang SC", sans-serif; -webkit-font-smoothing: antialiased; }
        @keyframes jyPulse {
          0%, 100% { opacity: 1; transform: scale(1); }
          50% { opacity: 0.45; transform: scale(0.85); }
        }
        @keyframes jySlideUp {
          from { opacity: 0; transform: translateY(8px); }
          to { opacity: 1; transform: translateY(0); }
        }

        .dock-handle {
          pointer-events: auto;
          position: fixed; right: 12px; top: 50%; transform: translateY(-50%);
          display: flex; flex-direction: column; align-items: center; gap: 7px;
          padding: 11px 7px; border-radius: 14px;
          background: rgba(18, 18, 20, 0.84); backdrop-filter: blur(24px) saturate(150%);
          border: 1px solid rgba(255, 255, 255, 0.1);
          box-shadow: 0 8px 24px rgba(0, 0, 0, 0.28);
          color: #f4f4f5; cursor: pointer;
          transition: transform 0.28s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.22s ease, background 0.2s ease;
        }
        .dock-handle:hover { transform: translateY(-50%) scale(1.04); background: rgba(28, 28, 32, 0.94); }
        .dock-handle.hidden { opacity: 0; pointer-events: none; transform: translateY(-50%) translateX(20px) scale(0.92); }

        .j-mark {
          width: 24px; height: 24px; border-radius: 7px;
          background: #f4f4f5; color: #09090b;
          display: grid; place-items: center; font-size: 13px; font-weight: 800; letter-spacing: -0.04em;
          flex-shrink: 0;
        }
        .workspace.light .j-mark { background: #0d0d0d; color: #ffffff; }
        .dock-vlabel { writing-mode: vertical-rl; font-size: 11px; font-weight: 600; letter-spacing: 0.08em; opacity: 0.85; }
        .dock-badge {
          font-size: 10px; font-weight: 600; padding: 1px 5px; border-radius: 999px;
          background: rgba(255, 255, 255, 0.12); color: #e4e4e7;
        }

        .workspace {
          pointer-events: none;
          position: fixed; top: 0; right: 0; bottom: 0;
          width: var(--jy-dock-width, 390px);
          display: flex; flex-direction: column;
          background: rgba(12, 12, 14, 0.92);
          backdrop-filter: blur(36px) saturate(160%);
          -webkit-backdrop-filter: blur(36px) saturate(160%);
          border-left: 1px solid rgba(255, 255, 255, 0.08);
          color: #ececef;
          box-shadow: -12px 0 40px rgba(0, 0, 0, 0.36);
          transform: translateX(104%);
          opacity: 0;
          transition: transform 0.34s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.24s ease;
          overflow: hidden;
        }
        .workspace.open { pointer-events: auto; transform: translateX(0); opacity: 1; }
        .workspace.light {
          background: rgba(252, 252, 253, 0.94);
          border-left-color: rgba(0, 0, 0, 0.08);
          color: #0d0d0d;
          box-shadow: -8px 0 32px rgba(0, 0, 0, 0.06);
        }

        .resizer {
          position: absolute; left: -3px; top: 0; bottom: 0; width: 6px;
          cursor: col-resize; z-index: 20; transition: background 0.16s ease;
        }
        .resizer:hover { background: rgba(128, 128, 128, 0.28); }

        .topbar {
          display: flex; align-items: center; justify-content: space-between; gap: 10px;
          padding: 14px 18px 10px;
        }
        .brand { display: flex; align-items: center; gap: 9px; }
        .brand-name { font-size: 14px; font-weight: 600; letter-spacing: -0.02em; }
        .brand-sub { font-size: 11px; opacity: 0.45; margin-top: 1px; }
        .icon-btn {
          appearance: none; border: none; background: transparent; color: inherit;
          width: 28px; height: 28px; border-radius: 8px; cursor: pointer; font-size: 14px;
          opacity: 0.55; display: grid; place-items: center;
          transition: all 0.16s ease;
        }
        .icon-btn:hover { opacity: 1; background: rgba(255, 255, 255, 0.08); }
        .workspace.light .icon-btn:hover { background: rgba(0, 0, 0, 0.05); }
        .icon-btn:active { transform: scale(0.92); }

        .status-strip {
          display: flex; align-items: center; justify-content: space-between; gap: 8px;
          padding: 0 18px 12px; font-size: 11.5px; font-variant-numeric: tabular-nums;
          color: rgba(255, 255, 255, 0.52);
        }
        .workspace.light .status-strip { color: rgba(0, 0, 0, 0.52); }
        .stat-meta { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .stat-pill.focus-btn {
          appearance: none; border: none;
          display: inline-flex; align-items: center; gap: 5px;
          padding: 4px 9px; border-radius: 999px;
          background: rgba(255, 255, 255, 0.07); color: #e4e4e7;
          font-size: 11px; font-weight: 600; cursor: pointer; white-space: nowrap;
          transition: background 0.16s ease, transform 0.14s ease;
        }
        .workspace.light .stat-pill.focus-btn { background: rgba(0, 0, 0, 0.05); color: #18181b; }
        .stat-pill.focus-btn:hover { background: rgba(255, 255, 255, 0.12); }
        .workspace.light .stat-pill.focus-btn:hover { background: rgba(0, 0, 0, 0.09); }
        .stat-pill.focus-btn:active { transform: scale(0.95); }
        .live-dot { width: 6px; height: 6px; border-radius: 50%; background: #22c55e; animation: jyPulse 2.2s infinite; display: inline-block; }

        .nav-wrap { padding: 0 18px 12px; border-bottom: 1px solid rgba(255, 255, 255, 0.07); }
        .workspace.light .nav-wrap { border-bottom-color: rgba(0, 0, 0, 0.07); }
        .nav {
          position: relative;
          display: grid; grid-template-columns: repeat(5, 1fr); gap: 2px;
          padding: 3px; border-radius: 10px;
          background: rgba(255, 255, 255, 0.05);
        }
        .workspace.light .nav { background: rgba(0, 0, 0, 0.045); }
        .nav-indicator {
          position: absolute; top: 3px; bottom: 3px; left: 3px;
          width: calc((100% - 6px) / 5);
          border-radius: 8px;
          background: rgba(255, 255, 255, 0.13);
          box-shadow: 0 1px 4px rgba(0, 0, 0, 0.22);
          transition: transform 0.36s cubic-bezier(0.34, 1.56, 0.64, 1);
          pointer-events: none; z-index: 0;
        }
        .workspace.light .nav-indicator {
          background: #ffffff;
          box-shadow: 0 1px 4px rgba(0, 0, 0, 0.08);
        }
        .nav-btn {
          position: relative; z-index: 1;
          appearance: none; border: none; background: transparent; color: inherit;
          font-size: 12px; font-weight: 500; padding: 6px 2px; border-radius: 8px;
          cursor: pointer; opacity: 0.55; transition: opacity 0.16s ease;
        }
        .nav-btn:hover { opacity: 0.85; }
        .nav-btn.active { opacity: 1; font-weight: 600; }
        .nav-dot {
          position: absolute; top: 4px; right: 7px; width: 5px; height: 5px; border-radius: 50%;
          background: #22c55e; display: none;
        }
        .nav-dot.show { display: block; }

        .body {
          flex: 1; min-height: 0; overflow-y: auto; padding: 14px 16px 20px;
          display: flex; flex-direction: column; gap: 14px;
        }
        .body > * { flex-shrink: 0; animation: jySlideUp 0.24s cubic-bezier(0.22, 1, 0.36, 1) both; }
        .body > *:nth-child(2) { animation-delay: 0.03s; }
        .body > *:nth-child(3) { animation-delay: 0.06s; }

        .sec-title {
          font-size: 11px; font-weight: 600; opacity: 0.45; letter-spacing: 0.02em;
          margin-bottom: 8px; display: flex; align-items: center; justify-content: space-between;
        }
        .section { display: flex; flex-direction: column; }
        .card {
          background: rgba(255, 255, 255, 0.035);
          border: 1px solid rgba(255, 255, 255, 0.07);
          border-radius: 14px; padding: 13px 14px;
        }
        .workspace.light .card {
          background: #ffffff;
          border-color: rgba(0, 0, 0, 0.07);
          box-shadow: 0 1px 3px rgba(0, 0, 0, 0.03);
        }
        .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
        .grid3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }

        .btn {
          appearance: none; border: none;
          background: rgba(255, 255, 255, 0.06); color: inherit;
          font-size: 12px; font-weight: 500; padding: 8px 11px; border-radius: 10px;
          cursor: pointer; text-align: left;
          transition: background 0.16s ease, transform 0.14s cubic-bezier(0.22, 1, 0.36, 1);
        }
        .btn:hover { background: rgba(255, 255, 255, 0.11); }
        .btn:active { transform: scale(0.97); }
        .workspace.light .btn { background: rgba(0, 0, 0, 0.045); }
        .workspace.light .btn:hover { background: rgba(0, 0, 0, 0.08); }

        .btn.primary {
          background: #f4f4f5; color: #09090b; text-align: center; font-weight: 600;
        }
        .btn.primary:hover { background: #ffffff; }
        .workspace.light .btn.primary { background: #0d0d0d; color: #ffffff; }
        .workspace.light .btn.primary:hover { background: #27272a; }
        .btn.full { width: 100%; text-align: center; padding: 10px 14px; border-radius: 11px; }
        .btn.center { text-align: center; }

        .cmd-list { display: flex; flex-direction: column; }
        .cmd-row {
          appearance: none; border: none; background: transparent; color: inherit;
          display: flex; align-items: center; justify-content: space-between;
          padding: 9px 10px; border-radius: 10px; cursor: pointer;
          font-size: 12.5px; font-weight: 500; text-align: left;
          transition: background 0.14s ease, transform 0.14s ease;
        }
        .cmd-row:hover { background: rgba(255, 255, 255, 0.06); }
        .workspace.light .cmd-row:hover { background: rgba(0, 0, 0, 0.04); }
        .cmd-row:active { transform: scale(0.985); }
        .cmd-arrow { opacity: 0.3; font-size: 14px; transition: transform 0.16s ease, opacity 0.16s ease; }
        .cmd-row:hover .cmd-arrow { opacity: 0.7; transform: translateX(2px); }

        /* Quiet semantic slot pills */
        .slot-row { display: flex; flex-direction: column; gap: 5px; margin-top: 8px; }
        .slot-card {
          border-radius: 10px;
          background: rgba(255, 255, 255, 0.04);
          border: 1px solid rgba(255, 255, 255, 0.06);
          overflow: hidden;
        }
        .workspace.light .slot-card { background: rgba(0, 0, 0, 0.025); border-color: rgba(0, 0, 0, 0.06); }
        .slot-head {
          display: flex; align-items: center; justify-content: space-between; gap: 6px;
          padding: 6px 8px;
        }
        .slot-pill {
          display: inline-flex; align-items: center; gap: 6px; min-width: 0; flex: 1;
          font-size: 11.5px; font-weight: 500; padding: 2px 4px; border-radius: 6px;
          border: none; background: transparent; color: inherit; cursor: pointer; text-align: left;
          transition: opacity 0.14s ease;
        }
        .slot-pill:hover { opacity: 0.85; }
        .slot-mini-btn {
          appearance: none; border: none; background: transparent; color: inherit;
          font-size: 11px; font-weight: 600; padding: 2px 6px; border-radius: 6px;
          cursor: pointer; opacity: 0.55; flex-shrink: 0;
        }
        .slot-mini-btn:hover { opacity: 1; background: rgba(128, 128, 128, 0.14); }
        .mp-list {
          display: flex; flex-direction: column; gap: 4px;
          padding: 0 8px 8px 18px;
          border-top: 1px solid rgba(128, 128, 128, 0.1);
          padding-top: 6px;
        }
        .mp-item {
          display: flex; align-items: flex-start; gap: 6px;
          font-size: 11px; line-height: 1.45; padding: 3px 6px; border-radius: 7px;
          cursor: pointer; transition: background 0.14s ease;
        }
        .mp-item.hit { color: #22c55e; background: rgba(34, 197, 94, 0.08); }
        .workspace.light .mp-item.hit { color: #15803d; background: rgba(34, 197, 94, 0.09); }
        .mp-item.miss { color: #f87171; background: rgba(239, 68, 68, 0.1); }
        .workspace.light .mp-item.miss { color: #dc2626; background: rgba(239, 68, 68, 0.08); }
        .mp-item.pending { opacity: 0.55; }
        .mp-item.miss:hover { background: rgba(239, 68, 68, 0.18); }
        .s-dot { width: 6px; height: 6px; border-radius: 50%; background: rgba(161, 161, 170, 0.45); flex-shrink: 0; }
        .slot-card.g4 .s-dot { background: #38bdf8; }
        .slot-card.g3 .s-dot { background: #22c55e; }
        .slot-card.g2 .s-dot { background: #f59e0b; }
        .slot-card.g1 .s-dot { background: #ef4444; }

        .sync-box {
          margin-top: 12px; padding-top: 12px;
          border-top: 1px solid rgba(255, 255, 255, 0.08);
          display: flex; flex-direction: column; gap: 9px;
          animation: jySlideUp 0.22s cubic-bezier(0.22, 1, 0.36, 1);
        }
        .workspace.light .sync-box { border-top-color: rgba(0, 0, 0, 0.07); }
        .sync-tag {
          display: inline-flex; align-items: center; gap: 5px;
          font-size: 11.5px; font-weight: 600; padding: 4px 9px; border-radius: 8px;
          border: 1px solid rgba(255, 255, 255, 0.12); background: rgba(255, 255, 255, 0.04); color: inherit; cursor: pointer;
          transition: transform 0.14s ease, background 0.14s ease;
        }
        .workspace.light .sync-tag { border-color: rgba(0, 0, 0, 0.1); background: rgba(0, 0, 0, 0.03); }
        .sync-tag:hover { transform: scale(1.03); }
        .sync-tag.g0 { opacity: 0.4; text-decoration: line-through; }

        .weak-item {
          display: flex; align-items: flex-start; gap: 9px; padding: 9px 10px; border-radius: 10px;
          background: transparent; margin-bottom: 2px; cursor: pointer; font-size: 12.5px; line-height: 1.45;
          transition: background 0.14s ease;
        }
        .weak-item:hover { background: rgba(255, 255, 255, 0.05); }
        .weak-item.sel { background: rgba(255, 255, 255, 0.09); }
        .workspace.light .weak-item:hover { background: rgba(0, 0, 0, 0.035); }
        .workspace.light .weak-item.sel { background: rgba(0, 0, 0, 0.07); }

        .field { display: flex; flex-direction: column; gap: 5px; margin-bottom: 10px; }
        .field label { font-size: 11.5px; font-weight: 500; opacity: 0.55; }
        .field input, .field textarea {
          width: 100%; border-radius: 10px; border: 1px solid rgba(255, 255, 255, 0.1);
          background: rgba(255, 255, 255, 0.04); color: inherit; padding: 8px 10px; font-size: 12.5px; outline: none;
          transition: border-color 0.16s ease;
        }
        .field input:focus, .field textarea:focus { border-color: rgba(255, 255, 255, 0.32); }
        .workspace.light .field input, .workspace.light .field textarea { border-color: rgba(0, 0, 0, 0.12); background: #ffffff; }
        .workspace.light .field input:focus, .workspace.light .field textarea:focus { border-color: #0d0d0d; }
        .field textarea { min-height: 78px; resize: vertical; line-height: 1.5; }

        .outline-item {
          display: flex; align-items: flex-start; gap: 8px; padding: 8px 10px; border-radius: 9px;
          cursor: pointer; font-size: 12.5px; line-height: 1.45; transition: background 0.14s ease;
        }
        .outline-item:hover { background: rgba(255, 255, 255, 0.06); }
        .workspace.light .outline-item:hover { background: rgba(0, 0, 0, 0.04); }

        .toggle-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 12.5px; }
        .switch {
          position: relative; width: 36px; height: 20px; border-radius: 999px; border: none;
          background: rgba(255, 255, 255, 0.16); cursor: pointer; transition: background 0.2s ease; flex-shrink: 0;
        }
        .workspace.light .switch { background: rgba(0, 0, 0, 0.16); }
        .switch::after {
          content: ""; position: absolute; top: 2px; left: 2px; width: 16px; height: 16px; border-radius: 50%;
          background: #ffffff; box-shadow: 0 1px 3px rgba(0, 0, 0, 0.25);
          transition: transform 0.24s cubic-bezier(0.22, 1, 0.36, 1);
        }
        .switch.on { background: #22c55e; }
        .switch.on::after { transform: translateX(16px); }

        .ck-toast {
          display: none; margin: 0 18px 14px; padding: 8px 12px; border-radius: 10px;
          background: rgba(255, 255, 255, 0.1); color: #ffffff;
          font-size: 12px; font-weight: 500; animation: jySlideUp 0.2s ease;
        }
        .workspace.light .ck-toast { background: #18181b; color: #ffffff; }
        .ck-toast.show { display: block; }
      </style>

      <button type="button" class="dock-handle" title="展开 JackYun 分屏工作台 (Alt+J)">
        <span class="j-mark">J</span>
        <span class="dock-vlabel">JackYun</span>
        <span class="dock-badge" style="display:none;"></span>
      </button>

      <aside class="workspace" role="complementary" aria-label="JackYun Platform for ChatGPT">
        <div class="resizer" title="拖拽调整分屏宽度"></div>
        <header class="topbar">
          <div class="brand">
            <span class="j-mark">J</span>
            <div>
              <div class="brand-name">JackYun Platform</div>
              <div class="brand-sub">ChatGPT 分屏工作台 · Alt+J 收起</div>
            </div>
          </div>
          <div style="display:flex;gap:5px;">
            <button type="button" class="icon-btn refresh-btn" title="同步桌面端最新数据">↻</button>
            <button type="button" class="icon-btn close-btn" title="收起分屏工作台">⟩</button>
          </div>
        </header>
        <div class="status-strip"></div>
        <div class="nav-wrap">
          <nav class="nav">
            <div class="nav-indicator"></div>
            <button type="button" class="nav-btn active" data-tab="cue">CUE<span class="nav-dot cue-dot"></span></button>
            <button type="button" class="nav-btn" data-tab="context">档案</button>
            <button type="button" class="nav-btn" data-tab="capture">收录</button>
            <button type="button" class="nav-btn" data-tab="tasks">待办</button>
            <button type="button" class="nav-btn" data-tab="outline">工具</button>
          </nav>
        </div>
        <div class="body"></div>
        <div class="ck-toast" role="status"></div>
      </aside>
    `;

    cockpitShadow.querySelector('.dock-handle').addEventListener('click', () => setWorkspaceOpen(true));
    cockpitShadow.querySelector('.close-btn').addEventListener('click', () => setWorkspaceOpen(false));
    cockpitShadow.querySelector('.refresh-btn').addEventListener('click', () => {
      void fetchStudyContext(true);
      dispatchCueAction({ action: 'pull-state' });
      renderActiveTab();
    });
    cockpitShadow.querySelectorAll('.nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.getAttribute('data-tab') || 'cue';
        renderActiveTab();
      });
    });

    // Drag left edge to resize split pane smoothly
    const resizer = cockpitShadow.querySelector('.resizer');
    resizer.addEventListener('mousedown', (e) => {
      e.preventDefault();
      const onMove = (me) => {
        const nextW = Math.max(320, Math.min(540, window.innerWidth - me.clientX));
        dockWidth = nextW;
        document.documentElement.style.setProperty('--jy-dock-width', `${dockWidth}px`);
        cockpitShadow.querySelector('.workspace').style.width = `${dockWidth}px`;
      };
      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        savePrefs();
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    });

    document.documentElement.appendChild(cockpitHost);
    syncCockpitVisibility();
  }

  function syncCockpitVisibility() {
    if (!cockpitShadow) return;
    document.documentElement.dataset.jyWorkspaceOpen = isOpen ? '1' : '0';
    document.documentElement.style.setProperty('--jy-dock-width', `${dockWidth}px`);
    const handle = cockpitShadow.querySelector('.dock-handle');
    const ws = cockpitShadow.querySelector('.workspace');
    handle.classList.toggle('hidden', isOpen);
    ws.classList.toggle('open', isOpen);
    ws.classList.toggle('light', !isDarkPage());
    ws.style.width = `${dockWidth}px`;
  }

  function renderStatusStrip() {
    if (!cockpitShadow) return;
    const strip = cockpitShadow.querySelector('.status-strip');
    if (!strip) return;
    strip.innerHTML = '';

    const parts = [];
    const tt = studyContext?.timetable;
    if (tt?.current) parts.push(tt.current.subject);
    else if (tt?.next) parts.push(`${tt.next.startTime} ${tt.next.subject}`);
    const exam = studyContext?.exams?.[0];
    if (exam && typeof exam.daysLeft === 'number') parts.push(`${exam.title} · ${exam.daysLeft}天`);

    const meta = document.createElement('span');
    meta.className = 'stat-meta';
    if (!desktopOnline) {
      meta.textContent = '桌面端未运行 · 数据已本地暂存';
      strip.appendChild(meta);
      const wakeBtn = document.createElement('button');
      wakeBtn.type = 'button';
      wakeBtn.className = 'stat-pill focus-btn active';
      wakeBtn.textContent = '拉起软件';
      wakeBtn.title = '重新启动 JackYun Desktop 并自动重连恢复同步';
      wakeBtn.addEventListener('click', () => {
        try {
          const a = document.createElement('a');
          a.href = 'jackyun://wake';
          a.style.display = 'none';
          document.body.appendChild(a);
          a.click();
          a.remove();
        } catch {}
        showToast('正在拉起 JackYun Desktop，启动后将自动重连…');
        let attempts = 0;
        const poll = window.setInterval(async () => {
          attempts += 1;
          await fetchStudyContext(false);
          if (desktopOnline || attempts >= 12) window.clearInterval(poll);
        }, 2000);
      });
      strip.appendChild(wakeBtn);
      return;
    }

    meta.textContent = parts.join('  ·  ') || '已连接桌面端';
    strip.appendChild(meta);

    const focus = studyContext?.focus;
    const fBtn = document.createElement('button');
    fBtn.type = 'button';
    fBtn.className = `stat-pill focus-btn${focus?.active ? ' active' : ''}`;
    const mins = focus?.remainingSec ? Math.ceil(focus.remainingSec / 60) : 25;
    fBtn.innerHTML = focus?.active ? `<span class="live-dot"></span><span>${mins}m</span>` : '<span>专注 25m</span>';
    fBtn.addEventListener('click', async () => {
      try {
        await chrome.runtime.sendMessage({
          type: 'STUDY_FOCUS_ACTION',
          payload: focus?.active ? { action: 'stop' } : { action: 'start', minutes: 25, label: 'ChatGPT 深度学习' },
        });
        showToast(focus?.active ? '已结束专注会话' : '✓ 已联动桌面端开启 25 分钟专注');
        window.setTimeout(() => void fetchStudyContext(), 400);
      } catch {
        showToast('请确认 JackYun Desktop 正在运行');
      }
    });
    strip.appendChild(fBtn);
  }

  let desktopOnline = true;

  async function fetchStudyContext(showFeedback = false) {
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'STUDY_CONTEXT_FETCH' });
      if (resp?.ok && resp.result?.ok) {
        const wasOffline = !desktopOnline;
        desktopOnline = true;
        studyContext = resp.result;
        const badge = cockpitShadow?.querySelector('.dock-badge');
        if (badge) {
          const exam = studyContext.exams?.[0];
          const due = studyContext.insights?.totalDue || 0;
          if (exam && typeof exam.daysLeft === 'number') {
            badge.textContent = `${exam.daysLeft}d`;
            badge.style.display = 'inline-block';
          } else if (due > 0) {
            badge.textContent = `${due}`;
            badge.style.display = 'inline-block';
          } else {
            badge.style.display = 'none';
          }
        }
        renderStatusStrip();
        if (isOpen && (activeTab === 'context' || activeTab === 'tasks' || (wasOffline && activeTab === 'cue'))) renderActiveTab();
        if (showFeedback) showToast('✓ 已同步 JackYun 桌面端最新数据');
        else if (wasOffline) showToast('✓ JackYun Desktop 已重新连接');
      } else {
        desktopOnline = false;
        renderStatusStrip();
        if (showFeedback) showToast('桌面端未运行，可点击「拉起软件」重新启动');
      }
    } catch {
      desktopOnline = false;
      renderStatusStrip();
      if (showFeedback) showToast('桌面端未连接，可点击「拉起软件」重新启动');
    }
  }

  function renderActiveTab() {
    if (!cockpitShadow) return;
    const tabOrder = ['cue', 'context', 'capture', 'tasks', 'outline'];
    const tabIdx = Math.max(0, tabOrder.indexOf(activeTab));
    const indicator = cockpitShadow.querySelector('.nav-indicator');
    if (indicator) indicator.style.transform = `translateX(${tabIdx * 100}%)`;
    cockpitShadow.querySelectorAll('.nav-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-tab') === activeTab);
    });
    const dot = cockpitShadow.querySelector('.cue-dot');
    if (dot) dot.classList.toggle('show', Boolean(liveCueBridge.draft?.items?.length));
    renderStatusStrip();
    if (activeTab === 'cue') renderCueTab();
    else if (activeTab === 'context') renderContextTab();
    else if (activeTab === 'capture') renderCaptureTab();
    else if (activeTab === 'tasks') renderTasksTab();
    else if (activeTab === 'outline') renderOutlineToolsTab();
  }

  const PINNED_CUE_CHAT_KEY = 'jy_cue_pinned_chat_v1';
  let pinnedCueChat = null;
  let editingPinnedTitle = false;

  function getCurrentChatIdFromLocation() {
    try {
      const m = String(location.pathname || '').match(/\/c\/([a-zA-Z0-9_-]{6,})/);
      return m ? m[1] : '';
    } catch {
      return '';
    }
  }

  function getCurrentChatDisplayTitle() {
    try {
      const clean = String(document.title || '').replace(/\s*[-|–]\s*ChatGPT\s*$/i, '').trim();
      return clean || 'CUE 专属复习对话';
    } catch {
      return 'CUE 专属复习对话';
    }
  }

  function loadPinnedCueChat(cb) {
    try {
      if (chrome?.storage?.local) {
        chrome.storage.local.get([PINNED_CUE_CHAT_KEY], (res) => {
          pinnedCueChat = res?.[PINNED_CUE_CHAT_KEY]?.chatId ? res[PINNED_CUE_CHAT_KEY] : null;
          if (typeof cb === 'function') cb(pinnedCueChat);
        });
        return;
      }
    } catch {}
    if (typeof cb === 'function') cb(pinnedCueChat);
  }

  function savePinnedCueChat(record, cb) {
    pinnedCueChat = record;
    try {
      if (chrome?.storage?.local) {
        if (record) {
          chrome.storage.local.set({ [PINNED_CUE_CHAT_KEY]: record }, () => { if (typeof cb === 'function') cb(); });
        } else {
          chrome.storage.local.remove([PINNED_CUE_CHAT_KEY], () => { if (typeof cb === 'function') cb(); });
        }
        return;
      }
    } catch {}
    if (typeof cb === 'function') cb();
  }

  loadPinnedCueChat();

  function renderCueTab() {
    const body = cockpitShadow.querySelector('.body');
    body.innerHTML = '';

    // 0. Dedicated CUE ChatGPT Thread Manager (ID + Rename + Jump)
    const curChatId = getCurrentChatIdFromLocation();
    const st = liveCueBridge.state;
    const isBatch = st?.active && st.sessionMode === 'ai-batch' && Array.isArray(st.batchItems) && st.batchItems.length > 0;
    if (isBatch && curChatId && !pinnedCueChat?.chatId) {
      savePinnedCueChat({
        chatId: curChatId,
        url: `https://chatgpt.com/c/${curChatId}`,
        title: getCurrentChatDisplayTitle(),
        savedAt: Date.now(),
      });
    }

    const threadCard = document.createElement('div');
    threadCard.className = 'card';
    threadCard.style.cssText = 'padding:9px 10px;margin-bottom:8px;';
    const onPinnedThread = Boolean(pinnedCueChat?.chatId && curChatId && pinnedCueChat.chatId === curChatId);
    const shortId = pinnedCueChat?.chatId ? `#${pinnedCueChat.chatId.slice(0, 8)}` : (curChatId ? `#${curChatId.slice(0, 8)}` : '新对话');

    const threadHead = document.createElement('div');
    threadHead.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:6px;';
    threadHead.innerHTML = `
      <div style="display:flex;align-items:center;gap:6px;min-width:0;">
        <span style="width:7px;height:7px;border-radius:999px;flex-shrink:0;background:${onPinnedThread ? '#10b981' : pinnedCueChat?.chatId ? '#f59e0b' : '#71717a'};"></span>
        <span style="font-size:11px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(pinnedCueChat?.title || '专属 CUE 对话（未绑定）')}</span>
      </div>
      <span style="font-size:9.5px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;opacity:0.65;flex-shrink:0;">${escapeHtml(shortId)}</span>
    `;
    threadCard.appendChild(threadHead);

    if (editingPinnedTitle && pinnedCueChat?.chatId) {
      const editRow = document.createElement('div');
      editRow.style.cssText = 'display:flex;gap:5px;margin-bottom:6px;';
      const input = document.createElement('input');
      input.type = 'text';
      input.value = pinnedCueChat.title || '';
      input.placeholder = '输入专属对话名称（如：CS + 物理 CUE）';
      input.style.cssText = 'flex:1;min-width:0;padding:4px 8px;border-radius:8px;border:1px solid rgba(128,128,128,0.3);background:transparent;color:inherit;font-size:11px;outline:none;';
      const saveBtn = document.createElement('button');
      saveBtn.type = 'button';
      saveBtn.className = 'btn primary';
      saveBtn.style.cssText = 'padding:3px 9px;font-size:10.5px;';
      saveBtn.textContent = '保存';
      const commitRename = () => {
        const nextTitle = input.value.trim() || 'CUE 专属复习对话';
        editingPinnedTitle = false;
        savePinnedCueChat({ ...pinnedCueChat, title: nextTitle, savedAt: Date.now() }, () => {
          showToast(`已重命名专属对话：${nextTitle}`);
          renderCueTab();
        });
      };
      saveBtn.addEventListener('click', commitRename);
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); commitRename(); }
        if (e.key === 'Escape') { editingPinnedTitle = false; renderCueTab(); }
      });
      editRow.appendChild(input);
      editRow.appendChild(saveBtn);
      threadCard.appendChild(editRow);
      setTimeout(() => input.focus(), 20);
    }

    const threadActions = document.createElement('div');
    threadActions.style.cssText = 'display:flex;flex-wrap:wrap;gap:5px;align-items:center;';

    if (curChatId && !onPinnedThread) {
      const bindBtn = document.createElement('button');
      bindBtn.type = 'button';
      bindBtn.className = 'btn primary';
      bindBtn.style.cssText = 'padding:3px 8px;font-size:10.5px;';
      bindBtn.textContent = pinnedCueChat?.chatId ? '改绑此对话' : '绑定当前对话';
      bindBtn.addEventListener('click', () => {
        const title = getCurrentChatDisplayTitle();
        savePinnedCueChat({
          chatId: curChatId,
          url: `https://chatgpt.com/c/${curChatId}`,
          title,
          savedAt: Date.now(),
        }, () => {
          showToast(`已绑定专属 CUE 对话 (${curChatId.slice(0, 8)})`);
          renderCueTab();
        });
      });
      threadActions.appendChild(bindBtn);
    } else if (!curChatId && !pinnedCueChat?.chatId) {
      const tip = document.createElement('span');
      tip.style.cssText = 'font-size:10.5px;opacity:0.65;';
      tip.textContent = '发一条消息生成对话 ID 后可自动绑定，后续复习固定回到同一线程';
      threadActions.appendChild(tip);
    }

    if (pinnedCueChat?.chatId && !onPinnedThread) {
      const jumpBtn = document.createElement('button');
      jumpBtn.type = 'button';
      jumpBtn.className = 'btn';
      jumpBtn.style.cssText = 'padding:3px 8px;font-size:10.5px;';
      jumpBtn.textContent = '跳回专属对话';
      jumpBtn.addEventListener('click', () => {
        location.href = pinnedCueChat.url || `https://chatgpt.com/c/${pinnedCueChat.chatId}`;
      });
      threadActions.appendChild(jumpBtn);
    }

    if (pinnedCueChat?.chatId) {
      const renBtn = document.createElement('button');
      renBtn.type = 'button';
      renBtn.className = 'btn';
      renBtn.style.cssText = 'padding:3px 8px;font-size:10.5px;';
      renBtn.textContent = editingPinnedTitle ? '取消' : '重命名';
      renBtn.addEventListener('click', () => {
        editingPinnedTitle = !editingPinnedTitle;
        renderCueTab();
      });
      threadActions.appendChild(renBtn);

      const unbindBtn = document.createElement('button');
      unbindBtn.type = 'button';
      unbindBtn.className = 'btn';
      unbindBtn.style.cssText = 'padding:3px 8px;font-size:10.5px;opacity:0.75;';
      unbindBtn.textContent = '解绑';
      unbindBtn.addEventListener('click', () => {
        editingPinnedTitle = false;
        savePinnedCueChat(null, () => {
          showToast('已解绑专属 CUE 对话');
          renderCueTab();
        });
      });
      threadActions.appendChild(unbindBtn);
    }

    threadCard.appendChild(threadActions);
    body.appendChild(threadCard);

    // 1. Live AI-Batch Session Card (replaces the old floating HUD seamlessly!)
    if (isBatch) {
      const items = st.batchItems;
      const ratedCount = items.filter((it) => it.ratedGrade >= 1 && it.ratedGrade <= 4).length;
      const distinctSubjects = Array.from(new Set(items.map((it) => String(it.subjectName || '').trim()).filter(Boolean)));
      const distinctUnits = Array.from(new Set(items.map((it) => String(it.unit || '').trim()).filter(Boolean)));
      const batchHeaderLabel = distinctSubjects.length > 1
        ? `跨科混合 · ${distinctSubjects.slice(0, 2).join(' / ')}${distinctSubjects.length > 2 ? ' 等' : ''}`
        : distinctUnits.length > 1
          ? `${distinctSubjects[0] || st.subjectName || 'AI 复习'} · 多单元 (${distinctUnits.length})`
          : ([distinctSubjects[0] || st.subjectName, distinctUnits[0] || st.unit].filter(Boolean).join(' · ') || 'AI 复习队列');
      const card = document.createElement('div');
      card.className = 'card';
      card.innerHTML = `
        <div class="sec-title">
          <span style="opacity:0.9;">${escapeHtml(batchHeaderLabel)}</span>
          <span>${ratedCount} / ${items.length}</span>
        </div>
      `;
      const slots = document.createElement('div');
      slots.className = 'slot-row';
      const draftMap = new Map((liveCueBridge.draft?.items || []).map((d) => [d.cueId, d]));
      items.forEach((item) => {
        const draftEntry = draftMap.get(item.cueId);
        const g = item.ratedGrade || draftEntry?.grade || 0;
        const codeLabel = item.code || `#${item.slot}`;
        const shortPrompt = String(item.prompt || '').replace(/\s+/g, ' ').trim().slice(0, 18);
        const mps = Array.isArray(item.markingPoints) ? item.markingPoints : [];
        const hitSet = new Set(Array.isArray(item.hitPoints) && item.hitPoints.length ? item.hitPoints : (draftEntry?.hitPoints || []));
        const missSet = new Set(Array.isArray(item.missedPoints) && item.missedPoints.length ? item.missedPoints : (draftEntry?.missedPoints || []));
        // If full-pass (grade 4) with no explicit misses, mark all points green
        if (mps.length && g === 4 && hitSet.size === 0 && missSet.size === 0) {
          mps.forEach((_, idx) => hitSet.add(idx + 1));
        }
        const hasMiss = missSet.size > 0 || g === 1 || g === 2;
        const isAllCorrect = (g === 4 || g === 3) && missSet.size === 0;
        // Default: auto-expand partial/wrong cards (with marking points), auto-collapse fully-correct & unrated cards!
        const defaultExpanded = mps.length > 0 && hasMiss;
        const isExpanded = expandedCueIds.has(item.cueId) ? Boolean(expandedCueIds.get(item.cueId)) : defaultExpanded;

        const cardEl = document.createElement('div');
        cardEl.className = `slot-card${g ? ` g${g}` : ''}`;

        const head = document.createElement('div');
        head.className = 'slot-head';

        const mainBtn = document.createElement('button');
        mainBtn.type = 'button';
        mainBtn.className = 'slot-pill';
        const mpSummary = mps.length && g ? ` (${hitSet.size}/${mps.length})` : '';
        mainBtn.title = `${codeLabel}${item.isRetry ? ' [回炉]' : ''} ${item.prompt || ''}\n点击直接切换档位并同步到 JackYun`;
        mainBtn.innerHTML = `<span class="s-dot"></span><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(codeLabel)}${item.isRetry ? '↻' : ''} ${escapeHtml(shortPrompt)}</span>${g ? `<strong style="flex-shrink:0;margin-left:auto;">${GRADE_LABELS[g]}${mpSummary}</strong>` : ''}`;
        mainBtn.addEventListener('click', () => {
          dispatchCueAction({ action: 'edit-slot-grade', cueId: item.cueId });
        });
        head.appendChild(mainBtn);

        if (mps.length > 0 && g > 0) {
          const expBtn = document.createElement('button');
          expBtn.type = 'button';
          expBtn.className = 'slot-mini-btn';
          expBtn.title = isExpanded ? '收起采分点' : (isAllCorrect ? '展开已全对采分点' : '展开采分点明细');
          expBtn.textContent = isExpanded ? '▴' : '▾';
          expBtn.addEventListener('click', () => {
            expandedCueIds.set(item.cueId, !isExpanded);
            renderCueTab();
          });
          head.appendChild(expBtn);
        }

        if (g > 0) {
          const clrBtn = document.createElement('button');
          clrBtn.type = 'button';
          clrBtn.className = 'slot-mini-btn';
          clrBtn.title = `取消 ${codeLabel} 的评分状态（重置为未评）`;
          clrBtn.textContent = '×';
          clrBtn.addEventListener('click', () => {
            expandedCueIds.delete(item.cueId);
            dispatchCueAction({ action: 'clear-slot-grade', cueId: item.cueId });
            showToast(`已取消 ${codeLabel} 的评分状态`);
          });
          head.appendChild(clrBtn);
        }

        const askB = document.createElement('button');
        askB.type = 'button';
        askB.className = 'slot-mini-btn';
        askB.title = `让 ChatGPT 单独讲一下 ${codeLabel}`;
        askB.textContent = '?';
        askB.addEventListener('click', () => {
          dispatchCueAction({ action: 'ask-slot', slot: item.slot, code: codeLabel });
          showToast(`已向 ChatGPT 追问 ${codeLabel}`);
        });
        head.appendChild(askB);
        cardEl.appendChild(head);

        if (mps.length > 0 && isExpanded) {
          const mpList = document.createElement('div');
          mpList.className = 'mp-list';
          mps.forEach((pt, idx) => {
            const num = idx + 1;
            const isHit = hitSet.has(num);
            const isMiss = missSet.has(num) || (!isHit && (g === 1 || g === 2));
            const row = document.createElement('div');
            row.className = `mp-item ${isHit ? 'hit' : isMiss ? 'miss' : 'pending'}`;
            row.title = isMiss ? '点击让 ChatGPT 专门讲讲这条漏掉的采分点' : '已命中的采分点';
            row.innerHTML = `<span style="font-weight:700;flex-shrink:0;">${isHit ? '✓' : isMiss ? '✕' : '·'}</span><span>${escapeHtml(pt)}</span>`;
            if (isMiss) {
              row.addEventListener('click', () => {
                sendToChatGpt(`针对 ${codeLabel}，我刚才漏掉了这条采分点：「${pt}」。请用通俗直觉+具体例子专门给我讲一下为什么这里必须答到这一点。`);
                showToast(`已让 ChatGPT 精讲漏掉的采分点 M${num}`);
              });
            }
            mpList.appendChild(row);
          });
          cardEl.appendChild(mpList);
        }
        slots.appendChild(cardEl);
      });
      card.appendChild(slots);

      // Interactive Sync Draft Box
      const draft = liveCueBridge.draft;
      if (draft && draft.items?.length) {
        const box = document.createElement('div');
        box.className = 'sync-box';
        const delaySec = liveCueBridge.syncDelaySec;
        const head = document.createElement('div');
        head.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:11px;font-weight:700;';
        const titleSpan = document.createElement('span');
        titleSpan.textContent = delaySec === 0
          ? `识别到 ${draft.items.length} 题评分（点标签改档）`
          : draft.paused
            ? '已暂停倒计时 · 改档后点同步'
            : `识别到 ${draft.items.length} 题 · ${draft.countdown}s 自动同步`;
        const delayBtn = document.createElement('button');
        delayBtn.type = 'button';
        delayBtn.className = 'btn';
        delayBtn.style.cssText = 'padding:2px 7px;font-size:10px;';
        delayBtn.textContent = delaySec === 0 ? '手动确认' : `${delaySec}s自动`;
        delayBtn.addEventListener('click', () => dispatchCueAction({ action: 'cycle-delay' }));
        head.append(titleSpan, delayBtn);
        box.appendChild(head);

        const tags = document.createElement('div');
        tags.style.cssText = 'display:flex;flex-wrap:wrap;gap:5px;';
        draft.items.forEach((entry) => {
          const t = document.createElement('button');
          t.type = 'button';
          t.className = `sync-tag g${entry.grade}`;
          t.textContent = `${entry.code || `#${entry.slot}`} ${GRADE_LABELS[entry.grade]}${entry.note ? ` · ${entry.note}` : ''}`;
          t.addEventListener('click', () => dispatchCueAction({ action: 'cycle-tag', slot: entry.slot }));
          tags.appendChild(t);
        });
        box.appendChild(tags);

        const acts = document.createElement('div');
        acts.style.cssText = 'display:grid;grid-template-columns:1fr auto;gap:6px;';
        const okBtn = document.createElement('button');
        okBtn.type = 'button'; okBtn.className = 'btn primary'; okBtn.textContent = '立即同步到 JackYun';
        okBtn.addEventListener('click', () => { dispatchCueAction({ action: 'commit' }); showToast('✓ 已批量同步评分到 JackYun'); });
        const canBtn = document.createElement('button');
        canBtn.type = 'button'; canBtn.className = 'btn center'; canBtn.textContent = '取消';
        canBtn.addEventListener('click', () => dispatchCueAction({ action: 'cancel' }));
        acts.append(okBtn, canBtn);
        box.appendChild(acts);
        card.appendChild(box);
      }

      const navRow = document.createElement('div');
      navRow.className = 'grid3';
      navRow.style.marginTop = '9px';
      const nextBtn = document.createElement('button');
      nextBtn.type = 'button';
      nextBtn.className = ratedCount >= items.length ? 'btn primary' : 'btn center';
      nextBtn.textContent = st.remainingCount > 0 ? `下一批(${st.remainingCount})` : '推送下一批';
      nextBtn.addEventListener('click', () => { dispatchCueAction({ action: 'next-batch' }); showToast('正在从 JackYun 拉取下一批 CUE…'); });

      const contBtn = document.createElement('button');
      contBtn.type = 'button'; contBtn.className = 'btn center'; contBtn.textContent = '继续下一波';
      contBtn.addEventListener('click', () => dispatchCueAction({ action: 'continue' }));

      const scanBtn = document.createElement('button');
      scanBtn.type = 'button'; scanBtn.className = 'btn center'; scanBtn.textContent = '扫评分';
      scanBtn.addEventListener('click', () => { dispatchCueAction({ action: 'rescan' }); showToast('已重新扫描最新回复评分'); });

      navRow.append(nextBtn, contBtn, scanBtn);
      card.appendChild(navRow);

      if (ratedCount > 0) {
        const finishBtn = document.createElement('button');
        finishBtn.type = 'button';
        finishBtn.className = ratedCount >= items.length ? 'btn primary full' : 'btn full';
        finishBtn.style.marginTop = '8px';
        finishBtn.textContent = st.isStandalone
          ? `完成本批并刷新队列（已同步 ${ratedCount}/${items.length}）`
          : `完成本轮并打卡保存（已评 ${ratedCount}/${items.length}）`;
        finishBtn.addEventListener('click', () => {
          dispatchCueAction({ action: 'finish-session' });
          showToast('✓ 已触发本轮结案打卡保存');
          window.setTimeout(() => void fetchStudyContext(), 600);
        });
        card.appendChild(finishBtn);
      }
      body.appendChild(card);
    } else if (Array.isArray(studyContext?.dueCues) && studyContext.dueCues.length > 0) {
      // Standalone direct launch right from ChatGPT without opening Desktop CUE Study page!
      const dueList = studyContext.dueCues;
      const totalDue = studyContext.insights?.totalDue || dueList.length;
      const launchCard = document.createElement('div');
      launchCard.className = 'card';
      const takeCount = Math.min(10, dueList.length);
      launchCard.innerHTML = `
        <div class="sec-title">
          <span style="opacity:0.9;">今日到期复习</span>
          <span>共 ${totalDue} 题</span>
        </div>
        <div style="font-size:12px;opacity:0.65;line-height:1.5;margin-bottom:10px;">
          无需切换桌面端，一次把 ${takeCount} 道到期 CUE 交给 ChatGPT 按难易自主控节奏，评分、采分点与错因自动写入 SQLite。
        </div>
      `;
      const goBtn = document.createElement('button');
      goBtn.type = 'button';
      goBtn.className = 'btn primary full';
      goBtn.textContent = `直接开刷今日 ${takeCount} 题（费曼模式）`;
      goBtn.addEventListener('click', () => {
        dispatchCueAction({ action: 'start-standalone-batch', cues: dueList.slice(0, takeCount), totalDue });
        showToast(`已直接投喂今日 ${takeCount} 题到 ChatGPT`);
      });
      launchCard.appendChild(goBtn);
      body.appendChild(launchCard);
    }

    // 2. Hero Feynman Button — ALWAYS sends actual review CUEs / topics instead of a blind generic sentence
    const feynmanHero = document.createElement('button');
    feynmanHero.type = 'button';
    feynmanHero.className = 'btn primary full';
    feynmanHero.textContent = dueList.length > 0
      ? `开启费曼复习（发送 ${takeCount} 道到期 CUE 给 AI）`
      : '开启费曼复习（AI 发问，我用自己的话讲）';
    feynmanHero.addEventListener('click', async () => {
      // 1) If an active CUE batch already has unrated items, continue that batch with full card data
      const unratedActive = Array.isArray(cueState?.batchItems)
        ? cueState.batchItems.filter((b) => !(b.ratedGrade >= 1 && b.ratedGrade <= 4))
        : [];
      if (cueState?.active && unratedActive.length > 0) {
        dispatchCueAction({ action: 'continue' });
        showToast(`已把本批剩余 ${unratedActive.length} 道 CUE 发送给 ChatGPT`);
        return;
      }
      // 2) Ensure studyContext is loaded so we can pull actual due CUE cards from JackYun Desktop
      if (!studyContext) {
        showToast('正在从 JackYun Desktop 读取待复习 CUE…');
        await fetchStudyContext();
      }
      const latestDue = Array.isArray(studyContext?.dueCues) ? studyContext.dueCues : [];
      if (latestDue.length > 0) {
        const count = Math.min(10, latestDue.length);
        dispatchCueAction({
          action: 'start-standalone-batch',
          cues: latestDue.slice(0, count),
          totalDue: Number(studyContext?.dueCount || latestDue.length),
        });
        showToast(`✓ 已投喂 ${count} 道待复习 CUE 给 ChatGPT 开启费曼复习`);
        return;
      }
      // 3) Fallback when 0 due CUEs exist: still attach user's active subjects / exams so AI knows what to review
      const subjectHints = Array.isArray(studyContext?.subjects) && studyContext.subjects.length
        ? studyContext.subjects.slice(0, 6).map((s) => (typeof s === 'string' ? s : s.name || s.subject)).filter(Boolean).join('、')
        : '';
      const prompt = [
        '我们来用费曼学习法复习（目前桌面端暂无到期 CUE 卡片），目标是帮我真正搞懂并拿稳考场得分点。',
        subjectHints ? `我当前正在备考的科目包括：${subjectHints}。` : '',
        '规则：',
        '1. **把题问清楚**：如果当前对话已有知识点，请给出具体场景/前提并明确要我回答哪 1–2 个具体点（别只抛抽象名词），不剧透答案；如果是新对话，先问我想复习哪个科目/单元。',
        '2. **多轮苏格拉底引导**：若我方向对但没说全或疑似语音识别错字，可以无剧透连续追问 1–3 轮帮我自己悟出来，不必追问一次就急着下结论。',
        '3. **讲透再走**：只要我答错或卡住，严禁只甩评分标准就直接跳下一题！先对照我原话指出具体哪里错了/漏了什么，再用白话原理 + 1 个例子 + 1 句记忆锚点讲明白，然后停下来等我确认听懂再继续。',
      ].filter(Boolean).join('\n');
      if (sendToChatGpt(prompt)) showToast('✓ 已开启费曼「你问我讲」模式');
    });
    body.appendChild(feynmanHero);

    // 3. Clean Borderless Command List (zero bulky button-wall)
    const sec = document.createElement('div');
    sec.className = 'section';
    sec.innerHTML = '<div class="sec-title">快捷追问</div>';
    const list = document.createElement('div');
    list.className = 'cmd-list';
    [
      { label: '只给最小提示', text: '我有点卡住了，先不要给完整答案，只给我下一步最关键的最小提示（1-2 句话）。' },
      { label: '提炼考纲采分点', text: '请把刚才这个知识点浓缩成考试 Mark Scheme 级别的 2–4 条精炼采分点，方便我收进 CUE。' },
      { label: '换一道考场变式题', text: '请用刚才的同一个核心原理，换一个新场景给我出一道考场变式题（先不给答案，等我作答）。' },
      { label: '用白话加例子重讲', text: '刚才的解释还是有点抽象，请用大白话加一个具体算式或生活类比，让我 10 秒听懂。' },
      { label: '总结 2 个考场易错坑', text: '请列出考场遇到这类题最容易丢分的 2 个坑，以及一眼避开的检查口诀。' },
    ].forEach((cmd) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'cmd-row';
      b.innerHTML = `<span>${cmd.label}</span><span class="cmd-arrow">›</span>`;
      b.addEventListener('click', () => { if (sendToChatGpt(cmd.text)) showToast(`已发送：${cmd.label}`); });
      list.appendChild(b);
    });
    sec.appendChild(list);
    body.appendChild(sec);

    // 4. Native macOS Switch for Anti-Spoiler
    const spRow = document.createElement('div');
    spRow.className = 'toggle-row';
    spRow.style.cssText = 'padding: 12px 2px 0; border-top: 1px solid rgba(128,128,128,0.14);';
    spRow.innerHTML = `
      <div>
        <div style="font-weight:500;">防剧透遮罩</div>
        <div style="font-size:11px;opacity:0.48;margin-top:2px;">新回复自动模糊步骤，点击逐块揭开</div>
      </div>
      <button type="button" class="switch ${spoilerModeGlobal ? 'on' : ''}" aria-label="切换防剧透遮罩"></button>
    `;
    const tBtn = spRow.querySelector('.switch');
    tBtn.addEventListener('click', () => {
      spoilerModeGlobal = !spoilerModeGlobal;
      savePrefs();
      tBtn.classList.toggle('on', spoilerModeGlobal);
      const lastMsg = getAssistantMessages().at(-1);
      if (lastMsg) applySpoilerToMessage(lastMsg, spoilerModeGlobal);
    });
    body.appendChild(spRow);
  }

  function renderContextTab() {
    const body = cockpitShadow.querySelector('.body');
    body.innerHTML = '';
    if (!studyContext) {
      body.innerHTML = '<div class="card" style="font-size:12px;opacity:0.7;">正在从 JackYun Desktop 同步你的考试与薄弱档案…</div>';
      void fetchStudyContext();
      return;
    }

    const exams = studyContext.exams || [];
    if (exams.length) {
      const exCard = document.createElement('div');
      exCard.className = 'card';
      exCard.innerHTML = '<div class="sec-title">考试备考追踪</div>';
      exams.slice(0, 4).forEach((e) => {
        const row = document.createElement('div');
        row.style.cssText = 'display:flex;justify-content:space-between;font-size:12px;padding:4px 0;';
        row.innerHTML = `<strong>${escapeHtml(e.title)}</strong><span style="color:#10b981;font-weight:700;">${e.daysLeft !== null ? `剩 ${e.daysLeft} 天` : ''}${e.papersLeft > 0 ? ` · 余 ${e.papersLeft} 套` : ''}</span>`;
        exCard.appendChild(row);
      });
      body.appendChild(exCard);
    }

    const ins = studyContext.insights || {};
    const weakCues = Array.isArray(ins.topWeakCues) ? ins.topWeakCues : [];
    const wrap = document.createElement('div');
    wrap.innerHTML = `<div class="sec-title"><span>顽固/薄弱 CUE（到期 ${ins.totalDue || 0}）</span><span>点选注入</span></div>`;
    if (!weakCues.length) {
      wrap.innerHTML += '<div class="card" style="font-size:12px;opacity:0.7;">暂无积压顽固错题，继续保持！</div>';
    } else {
      weakCues.forEach((c) => {
        const cid = c.id || c.prompt;
        const item = document.createElement('div');
        item.className = `weak-item${selectedWeakIds.has(cid) ? ' sel' : ''}`;
        item.innerHTML = `<span style="font-weight:700;color:#10b981;">${selectedWeakIds.has(cid) ? '✓' : '○'}</span><div><div style="font-size:10px;opacity:0.6;">${escapeHtml(c.subjectName || '未分类')}${c.unit ? ' · ' + escapeHtml(c.unit) : ''}</div><div>${escapeHtml(c.prompt || '')}</div></div>`;
        item.addEventListener('click', () => {
          if (selectedWeakIds.has(cid)) selectedWeakIds.delete(cid);
          else selectedWeakIds.add(cid);
          renderContextTab();
        });
        wrap.appendChild(item);
      });
      const injectBtn = document.createElement('button');
      injectBtn.type = 'button';
      injectBtn.className = 'btn primary full';
      const chosen = weakCues.filter((c) => selectedWeakIds.has(c.id || c.prompt));
      const targetList = chosen.length ? chosen : weakCues.slice(0, 4);
      injectBtn.textContent = chosen.length ? `用费曼模式攻克已选 ${chosen.length} 条薄弱点` : `用费曼模式攻克 Top ${targetList.length} 薄弱点`;
      injectBtn.addEventListener('click', () => {
        const examStr = exams.slice(0, 2).map((e) => `${e.title}(剩${e.daysLeft}天)`).join('、');
        const listStr = targetList.map((c, i) => `${i + 1}. [${c.subjectName || '通用'}${c.unit ? '·' + c.unit : ''}] ${c.prompt}`).join('\n');
        const prompt = [
          '【JackYun 费曼特训 · 我的真实薄弱档案】',
          examStr ? `近期考试：${examStr}` : '',
          '以下是我在 JackYun 里近期最容易卡壳/不稳的薄弱点：',
          listStr,
          '',
          '请用费曼学习法帮我逐个攻克（不需要角色扮演）：先挑其中 1–2 个关联点直接向我发问，让我用自己的话讲清楚（先不剧透答案）；我讲完后，讲对的部分直接确认，如果漏了关键步骤先简短追问 1 句让我补全，讲透后再换下一个。',
        ].filter(Boolean).join('\n');
        if (sendToChatGpt(prompt)) showToast('✓ 已注入薄弱档案并启动费曼特训');
      });
      wrap.appendChild(injectBtn);
    }
    body.appendChild(wrap);
  }

  function renderCaptureTab(preset = {}) {
    const body = cockpitShadow.querySelector('.body');
    body.innerHTML = '';

    const seg = document.createElement('div');
    seg.className = 'grid3';
    [
      { id: 'cue', label: '收为 CUE' },
      { id: 'note', label: '存进笔记' },
      { id: 'task', label: '加今日待办' },
    ].forEach((k) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `btn center${captureKind === k.id ? ' primary' : ''}`;
      b.textContent = k.label;
      b.addEventListener('click', () => { captureKind = k.id; renderCaptureTab(); });
      seg.appendChild(b);
    });
    body.appendChild(seg);

    const latestAssistant = getAssistantMessages().at(-1);
    const fallbackText = latestAssistant ? cleanText(latestAssistant) : '';
    const fallbackPrompt = latestAssistant ? findPrecedingUserPrompt(latestAssistant) : '';

    const form = document.createElement('div');
    if (captureKind === 'cue') {
      const defaultSubj = preset.subjectName || studyContext?.insights?.focusTarget?.subjectName || '';
      form.innerHTML = `
        <div class="grid2">
          <div class="field"><label>学科</label><input id="jy-cap-subj" placeholder="如 Physics / CS" value="${escapeAttr(defaultSubj)}"></div>
          <div class="field"><label>单元（可选）</label><input id="jy-cap-unit" placeholder="如 Unit3" value="${escapeAttr(preset.unit || '')}"></div>
        </div>
        <div class="field"><label>CUE 题目（Recall Prompt）</label><input id="jy-cap-prompt" placeholder="这道卡要考什么？" value="${escapeAttr(preset.prompt || fallbackPrompt || '')}"></div>
        <div class="field"><label>参考答案</label><textarea id="jy-cap-ans">${escapeHtml(preset.answer || fallbackText)}</textarea></div>
        <div class="field"><label>关键采分点（每行一条，可选）</label><textarea id="jy-cap-pts" style="min-height:54px;">${escapeHtml(preset.markingPoints || extractMarkingPoints(fallbackText).join('\n'))}</textarea></div>
      `;
    } else if (captureKind === 'note') {
      form.innerHTML = `
        <div class="field"><label>笔记标题</label><input id="jy-cap-title" value="${escapeAttr(preset.title || fallbackPrompt.slice(0, 48) || 'ChatGPT 学习笔记')}"></div>
        <div class="field"><label>学科标签（可选）</label><input id="jy-cap-subj" placeholder="如 Pure Math" value="${escapeAttr(preset.subjectName || '')}"></div>
        <div class="field"><label>正文内容（Markdown）</label><textarea id="jy-cap-content" style="min-height:140px;">${escapeHtml(preset.content || fallbackText)}</textarea></div>
      `;
    } else {
      form.innerHTML = `
        <div class="field"><label>待办标题</label><input id="jy-cap-title" placeholder="例如：重刷 P2 二项式展开错题" value="${escapeAttr(preset.title || fallbackPrompt.slice(0, 64) || '')}"></div>
        <div class="field"><label>学科（可选）</label><input id="jy-cap-subj" value="${escapeAttr(preset.subjectName || '')}"></div>
        <div class="field"><label>备注（可选）</label><textarea id="jy-cap-notes">${escapeHtml(preset.notes || fallbackText.slice(0, 400))}</textarea></div>
      `;
    }
    body.appendChild(form);

    const submitBtn = document.createElement('button');
    submitBtn.type = 'button';
    submitBtn.className = 'btn primary full';
    submitBtn.textContent = captureKind === 'cue' ? '写入 JackYun CUE 题库' : captureKind === 'note' ? '保存到 JackYun 笔记' : '添加到 JackYun 待办';
    submitBtn.addEventListener('click', async () => {
      submitBtn.disabled = true;
      try {
        const payload = { kind: captureKind, sourceUrl: location.href };
        if (captureKind === 'cue') {
          payload.subjectName = cockpitShadow.querySelector('#jy-cap-subj')?.value?.trim() || 'ChatGPT 摘录';
          payload.unit = cockpitShadow.querySelector('#jy-cap-unit')?.value?.trim() || '';
          payload.prompt = cockpitShadow.querySelector('#jy-cap-prompt')?.value?.trim() || '';
          payload.answer = cockpitShadow.querySelector('#jy-cap-ans')?.value?.trim() || '';
          payload.markingPoints = (cockpitShadow.querySelector('#jy-cap-pts')?.value || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
        } else if (captureKind === 'note') {
          payload.title = cockpitShadow.querySelector('#jy-cap-title')?.value?.trim() || 'ChatGPT 学习笔记';
          payload.subjectName = cockpitShadow.querySelector('#jy-cap-subj')?.value?.trim() || '';
          payload.content = cockpitShadow.querySelector('#jy-cap-content')?.value?.trim() || '';
        } else {
          payload.title = cockpitShadow.querySelector('#jy-cap-title')?.value?.trim() || '';
          payload.subjectName = cockpitShadow.querySelector('#jy-cap-subj')?.value?.trim() || '';
          payload.notes = cockpitShadow.querySelector('#jy-cap-notes')?.value?.trim() || '';
        }
        const resp = await chrome.runtime.sendMessage({ type: 'STUDY_CAPTURE', payload });
        if (!resp?.ok || !resp.result?.ok) throw new Error(resp?.error || resp?.result?.error || '写入失败');
        showToast(captureKind === 'cue' ? '✓ 已收为 CUE 闪卡并写入 SQLite！' : captureKind === 'note' ? '✓ 已保存到 JackYun 笔记！' : '✓ 已加入 JackYun 今日待办！');
        void fetchStudyContext();
      } catch (err) {
        showToast(`保存失败：${err?.message || '请确认 JackYun Desktop 正在运行'}`);
      } finally {
        submitBtn.disabled = false;
      }
    });
    body.appendChild(submitBtn);
  }

  function renderTasksTab() {
    const body = cockpitShadow.querySelector('.body');
    body.innerHTML = '';

    const quickAdd = document.createElement('div');
    quickAdd.className = 'card';
    quickAdd.innerHTML = `
      <div class="sec-title">快速新增 JackYun 待办</div>
      <div style="display:flex;gap:6px;">
        <input id="jy-quick-task-input" placeholder="输入待办（回车直接同步桌面端）" style="flex:1;border-radius:9px;border:1px solid rgba(148,163,184,0.28);background:transparent;color:inherit;padding:7px 9px;font-size:12px;outline:none;">
        <button type="button" id="jy-quick-task-btn" class="btn primary" style="padding:7px 12px;">添加</button>
      </div>
    `;
    const doAdd = async () => {
      const inp = quickAdd.querySelector('#jy-quick-task-input');
      const title = inp?.value?.trim();
      if (!title) return;
      try {
        const resp = await chrome.runtime.sendMessage({ type: 'STUDY_CAPTURE', payload: { kind: 'task', title } });
        if (!resp?.ok || !resp.result?.ok) throw new Error(resp?.error || '添加失败');
        inp.value = '';
        showToast(`✓ 已添加待办：${title}`);
        void fetchStudyContext();
      } catch (err) {
        showToast(`添加失败：${err?.message || '请确认桌面端运行中'}`);
      }
    };
    quickAdd.querySelector('#jy-quick-task-btn').addEventListener('click', () => void doAdd());
    quickAdd.querySelector('#jy-quick-task-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') void doAdd(); });
    body.appendChild(quickAdd);

    const tasks = studyContext?.tasks || [];
    const listCard = document.createElement('div');
    listCard.className = 'card';
    listCard.innerHTML = `<div class="sec-title"><span>今日未完成待办（${tasks.length}）</span></div>`;
    if (!tasks.length) {
      listCard.innerHTML += '<div style="font-size:12px;opacity:0.65;">当前没有待办，或点击右上角刷新同步。</div>';
    } else {
      tasks.forEach((t) => {
        const row = document.createElement('div');
        row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 0;border-bottom:1px solid rgba(148,163,184,0.12);font-size:12px;';
        row.innerHTML = `<span>${escapeHtml(t.title)}</span><span style="font-size:10px;opacity:0.6;white-space:nowrap;">${escapeHtml(t.subjectName || '')}</span>`;
        listCard.appendChild(row);
      });
    }
    body.appendChild(listCard);
  }

  function renderOutlineToolsTab() {
    const body = cockpitShadow.querySelector('.body');
    body.innerHTML = '';

    const appCard = document.createElement('div');
    appCard.className = 'card';
    appCard.innerHTML = '<div class="sec-title">直达 JackYun Desktop 模块</div>';
    const appGrid = document.createElement('div');
    appGrid.className = 'grid2';
    [
      { label: '日程与 CUE', path: '/schedule' },
      { label: '任务工作台', path: '/study/tasks' },
      { label: '笔记本', path: '/notes' },
      { label: '沉浸音乐', path: '/music' },
    ].forEach((a) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'btn center'; b.textContent = a.label;
      b.addEventListener('click', () => {
        chrome.runtime.sendMessage({ type: 'STUDY_OPEN_APP', payload: { mode: 'main', path: a.path } }).catch(() => {});
        showToast(`正在唤起 JackYun：${a.label}`);
      });
      appGrid.appendChild(b);
    });
    appCard.appendChild(appGrid);

    // 1-Click Auto-Start LAN & Open JackYun Web in Browser (Side Popup or Tab)
    const lanSplitRow = document.createElement('div');
    lanSplitRow.style.cssText = 'display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:8px;padding-top:8px;border-top:1px solid rgba(128,128,128,0.16);';
    const lanPopupBtn = document.createElement('button');
    lanPopupBtn.type = 'button';
    lanPopupBtn.className = 'btn primary center';
    lanPopupBtn.textContent = '浏览器小窗开 JackYun (LAN)';
    lanPopupBtn.addEventListener('click', async () => {
      showToast('正在开启 Mac LAN 并在浏览器打开 JackYun…');
      const r = await chrome.runtime.sendMessage({ type: 'OPEN_LAN_BROWSER_SPLIT', payload: { openMode: 'popup' } }).catch(() => null);
      if (r?.ok) showToast(`✓ 已通过 LAN 打开 ${r.baseUrl}`);
      else showToast(r?.error || '请确认 JackYun Desktop 正在运行');
    });
    const lanTabBtn = document.createElement('button');
    lanTabBtn.type = 'button';
    lanTabBtn.className = 'btn center';
    lanTabBtn.textContent = '新标签页打开 (LAN)';
    lanTabBtn.addEventListener('click', async () => {
      showToast('正在开启 Mac LAN 并在新标签页打开…');
      const r = await chrome.runtime.sendMessage({ type: 'OPEN_LAN_BROWSER_SPLIT', payload: { openMode: 'tab' } }).catch(() => null);
      if (r?.ok) showToast(`✓ 已打开 ${r.baseUrl}`);
      else showToast(r?.error || '请确认 JackYun Desktop 正在运行');
    });
    lanSplitRow.appendChild(lanPopupBtn);
    lanSplitRow.appendChild(lanTabBtn);
    appCard.appendChild(lanSplitRow);

    body.appendChild(appCard);

    const outWrap = document.createElement('div');
    outWrap.innerHTML = '<div class="sec-title">本对话考点目录（点击秒跳）</div>';
    const items = getUserMessages()
      .map((el) => ({ el, text: cleanText(el) }))
      .filter((x) => x.text.length > 0 && !x.text.startsWith('【JackYun'));
    if (!items.length) {
      outWrap.innerHTML += '<div class="card" style="font-size:12px;opacity:0.65;">开始对话后会自动生成考点跳转目录。</div>';
    } else {
      items.forEach((item, idx) => {
        const row = document.createElement('div');
        row.className = 'outline-item';
        const preview = item.text.replace(/\s+/g, ' ').slice(0, 68);
        row.innerHTML = `<span style="font-size:10px;font-weight:700;opacity:0.55;min-width:20px;">#${idx + 1}</span><span>${escapeHtml(preview)}${item.text.length > 68 ? '…' : ''}</span>`;
        row.addEventListener('click', () => {
          item.el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          item.el.classList.add('jy-outline-flash');
          window.setTimeout(() => item.el.classList.remove('jy-outline-flash'), 1200);
        });
        outWrap.appendChild(row);
      });
    }
    body.appendChild(outWrap);
  }

  // Listen to live AI-batch state & feedback toasts from content.js
  window.addEventListener('jy-cue-toast', (ev) => {
    const msg = ev?.detail?.msg;
    if (msg) showToast(msg);
  });
  window.addEventListener('jy-cue-state-sync', (ev) => {
    const d = ev?.detail;
    if (!d) return;
    liveCueBridge = { state: d.state, draft: d.draft, syncDelaySec: d.syncDelaySec ?? 8 };
    try {
      if (d.state?.active && Array.isArray(d.state.batchItems) && d.state.batchItems.length > 0) {
        chrome.storage.local.set({
          jy_cockpit_cached_cue_v1: { state: d.state, draft: d.draft, syncDelaySec: d.syncDelaySec ?? 8, savedAt: Date.now() },
        });
      }
    } catch {}
    const dot = cockpitShadow?.querySelector('.cue-dot');
    if (dot) dot.classList.toggle('show', Boolean(liveCueBridge.draft?.items?.length));
    if (isOpen && activeTab === 'cue') renderCueTab();
  });

  // Restore cached batch immediately on boot so closing JackYun Desktop never blanks the split-pane
  try {
    chrome.storage.local.get('jy_cockpit_cached_cue_v1', (res) => {
      const cached = res?.jy_cockpit_cached_cue_v1;
      if (cached && !liveCueBridge.state?.active && cached.state?.active && Array.isArray(cached.state.batchItems) && cached.state.batchItems.length > 0) {
        liveCueBridge = { state: cached.state, draft: cached.draft || null, syncDelaySec: cached.syncDelaySec ?? 8 };
        if (isOpen && activeTab === 'cue') renderCueTab();
      }
    });
  } catch {}

  // Keyboard shortcut: Alt+J toggles docked split-pane workspace
  window.addEventListener('keydown', (e) => {
    if (e.altKey && !e.metaKey && !e.ctrlKey && (e.key === 'j' || e.key === 'J')) {
      e.preventDefault();
      setWorkspaceOpen(!isOpen);
    }
  });

  // Boot
  ensureCockpit();
  if (isOpen) setWorkspaceOpen(true);
  else void fetchStudyContext();
  attachMessageActionBars();
  window.setInterval(() => {
    if (document.hidden) return;
    attachMessageActionBars();
    if (isOpen) syncCockpitVisibility();
  }, 1800);
})();
