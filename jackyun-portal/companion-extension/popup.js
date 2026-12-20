const $ = (selector) => document.querySelector(selector);
const send = (message) => chrome.runtime.sendMessage(message).then((response) => { if (!response?.ok) throw new Error(response?.error || '操作失败'); return response.result; });
let status = null;
let currentTab = null;
let safeguard = null;
let tools = null;
let adblock = null;
let adblockTempAllowlist = [];
function minutes(seconds) { return Math.round(Number(seconds || 0) / 60); }
function notice(text, error = false) { $('#notice').textContent = text; $('#notice').style.color = error ? '#b3261e' : '#1967d2'; }
const automationStages = ['opening', 'filling', 'waiting', 'receiving', 'complete'];
function renderAutomation(automation) {
  const current = automation?.current;
  const statusNode = $('#automation-status');
  statusNode.classList.toggle('active', Boolean(current && current.stage !== 'error'));
  statusNode.classList.toggle('error', current?.stage === 'error');
  const title = statusNode.querySelector('strong');
  const detail = $('#automation-detail');
  const elapsed = $('#automation-elapsed');
  if (!current) {
    title.textContent = '桌面端 AI 桥接已就绪';
    detail.textContent = '等待来自 JackYun Desktop 的任务'; elapsed.textContent = '';
  } else {
    const labels = { opening: '正在打开 AI 页面', filling: '正在填写发送', waiting: '正在等待回复', receiving: '正在接收内容', complete: '任务已完成', error: '任务需要帮助' };
    title.textContent = labels[current.stage] || '正在处理';
    detail.textContent = current.error || current.detail || '进度已更新';
    elapsed.textContent = `${Math.max(0, Math.floor((Date.now() - Number(current.startedAt || Date.now())) / 1000))}s`;
  }
  const currentIndex = automationStages.indexOf(current?.stage);
  document.querySelectorAll('.automation-flow li').forEach((item, index) => {
    item.classList.toggle('done', current?.stage === 'complete' || (currentIndex >= 0 && index < currentIndex));
    item.classList.toggle('current', current?.stage !== 'error' && index === currentIndex);
  });
}
function renderDesktopBridge(desktopStatus, desktopFocus, desktopOverview) {
  const badge = $('#seiue-bridge-badge');
  const detail = $('#seiue-bridge-detail');
  const pills = $('#desktop-live-pills');
  const aiBanner = $('#desktop-ai-banner');
  const notesBadge = $('#desktop-notes-badge');
  if (!badge || !detail) return;
  if (pills) pills.replaceChildren();
  if (!desktopStatus?.online) {
    badge.textContent = '桌面端离线';
    const errHint = desktopStatus?.error && /^HTTP \d+/.test(String(desktopStatus.error))
      ? `（错误：${desktopStatus.error}）`
      : '';
    detail.textContent = `未检测到 JackYun Desktop（127.0.0.1:45817）${errHint}；打开桌面端后将自动同步课表、笔记、本地 AI 与专注拦截。`;
    if (aiBanner) aiBanner.textContent = 'JackYun Desktop 未启动 · 打开桌面端即可直连本机 AI 与悬浮快问窗';
    if (notesBadge) notesBadge.textContent = '离线时保存到本地';
    return;
  }
  const focusPart = desktopFocus?.active
    ? `专注管控中（${desktopFocus.label || '进行中'} · ${(desktopFocus.blockedRules || []).length} 条规则生效）`
    : `专注待命（${(desktopFocus?.blockedRules || []).length} 条桌面规则就绪）`;
  const seiuePart = desktopStatus.needsRenew
    ? 'SEIUE Token 需续期（将自动后台刷新）'
    : desktopStatus.connected
      ? `SEIUE 正常${typeof desktopStatus.expiresInMinutes === 'number' ? `（余 ${Math.max(0, Math.floor(desktopStatus.expiresInMinutes / 60))}h）` : ''}`
      : 'SEIUE 未连接';
  badge.textContent = desktopFocus?.active ? '桌面互联 · 专注中' : '桌面端已互联';
  detail.textContent = `${focusPart}；${seiuePart}。`;

  if (pills && desktopOverview) {
    const addPill = (text, cls = '') => {
      const span = document.createElement('span');
      span.className = `desktop-pill ${cls}`.trim();
      span.textContent = text;
      pills.append(span);
    };
    const tt = desktopOverview.timetable;
    if (tt?.current) {
      addPill(`上课中 · ${tt.current.subject}${tt.current.room ? ` (${tt.current.room})` : ''}`, 'active');
    } else if (tt?.next) {
      addPill(`下节 · ${tt.next.subject} ${tt.next.startTime}`, '');
    } else if (tt && tt.todayCount > 0) {
      addPill(`今日 ${tt.todayCount} 节课已结束`, '');
    }
    const ai = desktopOverview.localAi;
    if (ai?.online) {
      addPill(`本地 AI 在线${ai.activeModel ? ` · ${String(ai.activeModel).slice(0, 18)}` : ''}`, 'ok');
    } else {
      addPill('本地 AI 待启动', '');
    }
    if (typeof desktopOverview.notesCount === 'number') {
      addPill(`桌面笔记 ${desktopOverview.notesCount} 篇`, '');
    }
  }
  if (notesBadge && desktopOverview && typeof desktopOverview.notesCount === 'number') {
    notesBadge.textContent = `桌面笔记库 · ${desktopOverview.notesCount} 篇`;
  }
  if (aiBanner) {
    const ai = desktopOverview?.localAi;
    aiBanner.textContent = ai?.online
      ? `本机 AI 已就绪：${ai.activeModel || ai.servers?.[0]?.name || 'Local LLM'}（直连 JackYun Desktop）`
      : 'JackYun Desktop 已在线 · 可点击下方打开桌面 AI 设置或唤起悬浮快问窗';
  }
}
async function render() {
  const bootstrap = await send({ type: 'POPUP_BOOTSTRAP' });
  ({ status, safeguard, tools, adblock, currentTab } = bootstrap);
  adblockTempAllowlist = Array.isArray(bootstrap.adblockTempAllowlist) ? bootstrap.adblockTempAllowlist : [];
  renderDesktopBridge(bootstrap.desktopStatus, bootstrap.desktopFocus, bootstrap.desktopOverview);
  $('#sg-enabled').checked = safeguard.enabled;
  $('#sg-chinese').checked = safeguard.blockChinese;
  $('#sg-education-exempt').checked = safeguard.excludeEducation !== false;
  $('#sg-porn').checked = Boolean(safeguard.activeCategories?.Pornography);
  $('#sg-videos').checked = Boolean(safeguard.activeCategories?.Videos);
  $('#sg-novels').checked = Boolean(safeguard.activeCategories?.Novels);
  $('#sg-gaming').checked = Boolean(safeguard.activeCategories?.Gaming);
  $('#sg-social').checked = Boolean(safeguard.activeCategories?.Social);
  $('#sg-grace').value = safeguard.translationGraceMinutes;
  $('#sg-study').value = safeguard.studySessionMinutes;
  $('#sg-education').value = (safeguard.customEducationHosts || []).join('\n');
  $('#sg-entertainment').value = (safeguard.customEntertainmentHosts || []).join('\n');
  $('#tool-clean-links').checked = tools.cleanTrackingLinks;
  $('#tool-znotes').checked = tools.znotesQuizHelper;
  $('#tool-bestexam').checked = tools.bestExamDownloads;
  if ($('#tool-video-speed')) $('#tool-video-speed').checked = tools.videoSpeedKeys !== false;
  if ($('#tool-unlock-copy')) $('#tool-unlock-copy').checked = tools.unlockCopySelect !== false;
  $('#tool-image-shield').checked = tools.discordImageShield;
  $('#tool-timezone').checked = tools.timezoneBadges;
  renderAiProviders(bootstrap.openAiProviders || []);
  renderAdblock();
  renderSafeguardSites();
  $('#automation-version').textContent = `v${status.automation?.version || status.device?.extensionVersion || chrome.runtime.getManifest().version}`;
  renderAutomation(status.automation);
  const betaLogs = bootstrap.betaAiLogs;
  $('#beta-ai-logs').textContent = betaLogs.length ? betaLogs.slice(-8).reverse().map((entry) => `${entry.at} · ${entry.type}${entry.provider ? ` · ${entry.provider}` : ''}${entry.error ? ` · ${entry.error}` : ''}`).join('\n') : '尚无日志';
  $('#sync-state').textContent = bootstrap.desktopStatus?.online
    ? `已连桌面端 · ${new Date(bootstrap.desktopStatus.checkedAt || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
    : '纯本地运行（桌面端未启动）';
  $('#today').textContent = `${minutes(status.todaySeconds)} 分钟`;
  $('#goal-label').textContent = `${status.preferences.goalMinutes} 分钟`;
  $('#site-count').textContent = `${status.sites.length} 个网站`;
  $('#progress').style.width = `${Math.min(100, status.todaySeconds / (status.preferences.goalMinutes * 60) * 100)}%`;
  $('#device').textContent = status.device.name;
  $('#enabled').checked = status.preferences.enabled;
  $('#count-ai').checked = status.preferences.countAI;
  $('#goal').value = status.preferences.goalMinutes;
  $('#idle').value = String(status.preferences.idleSeconds);
  const sites = $('#sites'); sites.replaceChildren();
  for (const item of status.sites.slice(0, 5)) { const row = document.createElement('div'); row.className = 'site'; const name = document.createElement('span'); name.textContent = item.hostname; const time = document.createElement('time'); time.textContent = `${minutes(item.activeSeconds)}m`; row.append(name, time); sites.append(row); }
  if (!status.sites.length) sites.textContent = '今天还没有有效学习记录。';
  if (bootstrap.desktopFocus?.active) {
    const rem = typeof bootstrap.desktopFocus.remainingSec === 'number' ? ` · 剩 ${Math.max(1, Math.ceil(bootstrap.desktopFocus.remainingSec / 60))} 分钟` : '';
    $('#focus-state').textContent = `桌面端联动中 · ${bootstrap.desktopFocus.label || '专注'}${rem}`;
  } else {
    $('#focus-state').textContent = status.focus ? `进行中 · ${Math.max(0, Math.ceil((status.focus.endsAt - Date.now()) / 60000))} 分钟后完成` : '尚未开始';
  }
  $('#current-page').textContent = currentTab?.title || '未检测到页面';
}
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.currentAiAutomation) {
    if (status?.automation) status.automation.current = changes.currentAiAutomation.newValue;
    renderAutomation({ current: changes.currentAiAutomation.newValue });
  }
});
window.setInterval(() => { if (status?.automation?.current) renderAutomation(status.automation); }, 1000);
function currentHost() {
  try { return normalizeHost(new URL(currentTab?.url || '').hostname); } catch { return ''; }
}
function adblockAllows(host) {
  return Boolean(host && (adblock?.siteAllowlist || []).some((allowed) => host === allowed || host.endsWith(`.${allowed}`)));
}
function adblockTempPaused(host) {
  return Boolean(host && (adblockTempAllowlist || []).some((allowed) => host === allowed || host.endsWith(`.${allowed}`)));
}
function renderAdblock() {
  const host = currentHost();
  const allowed = adblockAllows(host);
  const tempPaused = adblockTempPaused(host);
  $('#adblock-master').checked = adblock.enabled;
  $('#adblock-enabled').checked = adblock.enabled;
  $('#adblock-privacy').checked = adblock.privacy;
  $('#adblock-china').checked = adblock.chinaAds !== false;
  $('#adblock-annoyances').checked = adblock.annoyances !== false;
  $('#adblock-video').checked = adblock.videoAds !== false;
  $('#adblock-anti').checked = adblock.antiAdblock !== false;
  $('#adblock-cosmetic').checked = adblock.cosmetic;
  $('#adblock-custom-rules').value = adblock.customRules || '';
  $('#adblock-allowlist').value = (adblock.siteAllowlist || []).join('\n');
  $('#adblock-state').textContent = adblock.enabled ? '净网保护已开启' : '净网保护已关闭';
  $('#adblock-site-state').textContent = !adblock.enabled
    ? '点击右侧开关重新开启'
    : allowed
      ? '当前网站已永久放行'
      : tempPaused
        ? '当前网站已临时暂停（本次会话）'
        : '5 套开源规则集 + Scriptlets 运行中';
  $('#adblock-current-host').textContent = host
    ? `当前网站 · ${host}${tempPaused && !allowed ? '（本次会话已暂停）' : allowed ? '（永久放行中）' : ''}`
    : '当前页面不支持站点设置';
  const pauseOnceBtn = $('#adblock-pause-once');
  if (pauseOnceBtn) {
    pauseOnceBtn.disabled = !host || !adblock.enabled || allowed;
    pauseOnceBtn.textContent = tempPaused ? '恢复此网站保护' : '在此网站暂停一次';
  }
  $('#adblock-current-site').disabled = !host;
  $('#adblock-current-site').textContent = allowed ? '移出永久放行' : '始终放行此网站';
  if (adblock.subscribedUpdatedAt) {
    const t = new Date(adblock.subscribedUpdatedAt).toLocaleString('zh-CN', { hour12: false, month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    $('#adblock-sync-info').textContent = `已同步 GitHub 规则 ${adblock.subscribedCount || 0} 条 · 更新于 ${t}`;
  } else {
    $('#adblock-sync-info').textContent = '当前使用本地内置开源规则库（100% 离线可用）';
  }
  document.querySelector('.protection-bar').classList.toggle('disabled', !adblock.enabled);
  void refreshAdblockStats();
}
async function refreshAdblockStats() {
  try {
    const stats = await send({ type: 'ADBLOCK_GET_STATS', tabId: currentTab?.id });
    if ($('#adblock-stat-page')) $('#adblock-stat-page').textContent = String(stats.pageBlocked ?? 0);
    if ($('#adblock-stat-today')) $('#adblock-stat-today').textContent = String(stats.todayBlocked ?? 0);
    if ($('#adblock-stat-rules')) $('#adblock-stat-rules').textContent = String((stats.dynamicRuleCount || 0) + (stats.subscribedCount || 0));
  } catch {}
}
const AI_PROVIDER_META = [
  { id: 'chatgpt', name: 'ChatGPT' },
  { id: 'gemini', name: 'Gemini' },
  { id: 'claude', name: 'Claude' },
  { id: 'deepseek', name: 'DeepSeek' },
  { id: 'qwen', name: 'Qwen' },
  { id: 'perplexity', name: 'Perplexity' },
];
function renderAiProviders(openList) {
  const grid = $('#ai-provider-grid');
  const countEl = $('#ai-providers-count');
  if (!grid) return;
  const openSet = new Set(Array.isArray(openList) ? openList : []);
  if (countEl) countEl.textContent = `${openSet.size}/6 标签已开`;
  grid.replaceChildren();
  for (const item of AI_PROVIDER_META) {
    const isOpen = openSet.has(item.id);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `ai-provider-chip${isOpen ? ' open' : ''}`;
    btn.title = isOpen ? `切换到已打开的 ${item.name} 标签页` : `打开 ${item.name} 网页`;
    const label = document.createElement('span');
    label.textContent = item.name;
    const dot = document.createElement('i');
    dot.className = 'ai-provider-dot';
    btn.append(label, dot);
    btn.addEventListener('click', async () => {
      try {
        notice(isOpen ? `正在切换到 ${item.name}…` : `正在打开 ${item.name}…`);
        await send({ type: 'OPEN_OR_FOCUS_AI_PROVIDER', provider: item.id });
        window.close();
      } catch (error) { notice(error.message, true); }
    });
    grid.appendChild(btn);
  }
}
async function refreshAiProviders() {
  try {
    const openList = await send({ type: 'GET_OPEN_AI_PROVIDERS' });
    renderAiProviders(openList);
  } catch {}
}
document.querySelectorAll('[data-tab]').forEach((button) => button.addEventListener('click', () => {
  document.querySelectorAll('[data-tab]').forEach((item) => item.classList.toggle('active', item === button));
  document.querySelectorAll('[data-panel]').forEach((panel) => panel.classList.toggle('active', panel.dataset.panel === button.dataset.tab));
  if (button.dataset.tab === 'ai') void refreshAiProviders();
}));
document.querySelectorAll('[data-desktop-route]').forEach((button) => button.addEventListener('click', async () => {
  try {
    notice('正在唤起 JackYun Desktop…');
    await send({ type: 'OPEN_DESKTOP_APP', payload: { mode: 'main', path: button.dataset.desktopRoute } });
    window.close();
  } catch (error) { notice(error.message, true); }
}));
document.querySelectorAll('[data-desktop-float]').forEach((button) => button.addEventListener('click', async () => {
  try {
    notice('正在唤起桌面悬浮窗…');
    await send({ type: 'OPEN_DESKTOP_APP', payload: { mode: 'float', preset: button.dataset.desktopFloat } });
    window.close();
  } catch (error) { notice(error.message, true); }
}));
document.querySelectorAll('[data-desktop-software]').forEach((button) => button.addEventListener('click', async () => {
  try {
    const softwareId = button.dataset.desktopSoftware;
    notice('正在通过桌面端启动原生软件…');
    await send({ type: 'LAUNCH_DESKTOP_SOFTWARE', payload: { id: softwareId, args: ['--auto-upload'] } });
    notice('已启动 JackYun Scanner');
    setTimeout(() => window.close(), 350);
  } catch (error) { notice(error.message, true); }
}));
$('#sync').addEventListener('click', async () => {
  const btn = $('#sync');
  btn.disabled = true;
  btn.style.opacity = '0.5';
  try {
    notice('正在连接 JackYun Desktop 并核验同步状态…');
    const res = await send({ type: 'SYNC' });
    await render();
    const timeStr = new Date().toLocaleTimeString('zh-CN', { hour12: false });
    if (res?.ok && res?.desktopStatus?.online) {
      const lessons = Number(res.desktopStatus.todayLessonCount || 0);
      const notes = Number(res.desktopOverview?.notesCount || 0);
      notice(`同步成功（${timeStr}）：桌面端在线 · 今日 ${lessons} 节课 · 笔记 ${notes} 篇`);
    } else {
      notice(`未同步上（${timeStr}）：未检测到运行中的 JackYun Desktop，请确认桌面端已启动`, true);
    }
  } catch (error) {
    notice(`同步失败：${error.message}`, true);
  } finally {
    btn.disabled = false;
    btn.style.opacity = '';
  }
});
document.querySelectorAll('[data-focus]').forEach((button) => button.addEventListener('click', async () => { await send({ type: 'START_FOCUS', minutes: Number(button.dataset.focus) }); await render(); notice('已同步开启桌面端专注'); }));
$('#stop-focus').addEventListener('click', async () => { await send({ type: 'STOP_FOCUS' }); await render(); notice('已结束专注'); });
$('#save-page').addEventListener('click', async () => {
  try {
    if (!currentTab?.url?.startsWith('http')) throw new Error('当前页面不支持剪藏');
    notice('正在剪藏到 JackYun Desktop 笔记库…');
    const res = await send({
      type: 'CLIP_TO_DESKTOP',
      payload: { tabId: currentTab.id, url: currentTab.url, title: currentTab.title || currentTab.url },
    });
    if (res?.clippedToDesktop) {
      await render();
      notice(`已写入桌面笔记库：${res.note?.filename || '剪藏成功'}`);
    } else {
      notice(res?.fallbackReason || '桌面端未启动，已保存到扩展本地列表');
    }
  } catch (error) { notice(error.message, true); }
});
$('#ask-desktop-ai').addEventListener('click', async () => {
  try {
    if (!currentTab?.url?.startsWith('http')) throw new Error('当前页面不支持发送到 AI');
    notice('正在唤起 JackYun Desktop 悬浮 AI…');
    await send({
      type: 'ASK_DESKTOP_AI_PAGE',
      payload: { tabId: currentTab.id, url: currentTab.url, title: currentTab.title || currentTab.url },
    });
    window.close();
  } catch (error) { notice(error.message, true); }
});
$('#page-screenshot-inbox')?.addEventListener('click', async () => {
  const btn = $('#page-screenshot-inbox');
  if (btn) btn.disabled = true;
  try {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (!tab?.id || !tab.url?.startsWith('http')) throw new Error('当前页面不支持截图发送');
    notice('正在截取当前页面并发送到学习资料收件箱…');
    const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'jpeg', quality: 82 });
    const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
    let selection = '';
    try {
      const res = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => window.getSelection()?.toString() || '' });
      selection = res?.[0]?.result || '';
    } catch {}
    await renderInbox(await send({
      type: 'INBOX_CAPTURE',
      clip: { url: tab.url, title: `[截图] ${tab.title || tab.url}`, selection, image: { type: 'image/jpeg', data: base64 } },
    }));
    notice('页面截图已加入学习资料收件箱');
  } catch (error) { notice(error.message || '截图失败', true); }
  finally { if (btn) btn.disabled = false; }
});
$('#page-copy-md')?.addEventListener('click', async () => {
  try {
    if (!Number.isInteger(currentTab?.id) || !currentTab.url?.startsWith('http')) throw new Error('当前页面不支持提取 Markdown');
    const res = await chrome.scripting.executeScript({
      target: { tabId: currentTab.id },
      func: () => {
        const sel = String(window.getSelection?.()?.toString() || '').trim();
        const root = document.querySelector('article, main, [role="main"]') || document.body;
        const blocks = sel ? [sel] : [...root.querySelectorAll('h1,h2,h3,p,li,pre')]
          .map((el) => (el.innerText || '').trim())
          .filter((t) => t.length >= 12)
          .slice(0, 28);
        return { title: document.title || location.href, url: location.href, body: blocks.join('\n\n').slice(0, 4000) };
      },
    });
    const info = res?.[0]?.result;
    if (!info) throw new Error('无法读取页面正文');
    const md = `# ${info.title}\n\n> Source: ${info.url}\n\n${info.body}`;
    await navigator.clipboard.writeText(md);
    notice('已复制页面 Markdown 到剪贴板');
  } catch (error) { notice(error.message || '复制 Markdown 失败', true); }
});
$('#page-toggle-pip')?.addEventListener('click', async () => {
  try {
    if (!Number.isInteger(currentTab?.id) || !currentTab.url?.startsWith('http')) throw new Error('当前页面不支持画中画');
    const res = await chrome.scripting.executeScript({
      target: { tabId: currentTab.id },
      func: async () => {
        if (document.pictureInPictureElement) {
          await document.exitPictureInPicture();
          return 'exited';
        }
        const videos = [...document.querySelectorAll('video')].filter((v) => v.readyState > 0 || v.videoWidth > 0);
        if (!videos.length) return 'no-video';
        const target = videos.find((v) => !v.paused && !v.ended) || videos.sort((a, b) => (b.clientWidth * b.clientHeight) - (a.clientWidth * a.clientHeight))[0];
        if (target.hasAttribute('disablepictureinpicture')) target.removeAttribute('disablepictureinpicture');
        await target.requestPictureInPicture();
        return 'entered';
      },
    });
    const state = res?.[0]?.result;
    if (state === 'entered') notice('已开启视频画中画（PiP）');
    else if (state === 'exited') notice('已退出视频画中画');
    else notice('当前页面未检测到可播放的视频', true);
  } catch (error) { notice(error.message || '画中画启动失败', true); }
});
async function savePreferences() { const next = { ...status.preferences, enabled: $('#enabled').checked, countAI: $('#count-ai').checked, goalMinutes: Math.max(10, Math.min(1440, Number($('#goal').value) || 120)), idleSeconds: Number($('#idle').value) }; await send({ type: 'SAVE_PREFERENCES', preferences: next }); status.preferences = next; notice('本地设置已保存'); }
['#enabled', '#count-ai', '#goal', '#idle'].forEach((selector) => $(selector).addEventListener('change', savePreferences));
$('#import-lite').addEventListener('click', () => $('#lite-file').click());
$('#lite-file').addEventListener('change', async (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    if (file.size > 5_000_000) throw new Error('备份文件过大');
    const payload = JSON.parse(await file.text());
    const result = await send({ type: 'IMPORT_LITE', payload });
    await send({ type: 'SYNC' });
    await render();
    notice(`已导入 ${result.imported} 条 Lite 网站记录`);
  } catch (error) { notice(error.message, true); }
  event.target.value = '';
});
function hostLines(selector) { return $(selector).value.split(/[,\s;|]+/).map((value) => value.trim()).filter(Boolean); }
function normalizeHost(value) { return String(value || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[/:?#]/)[0]; }
function renderSafeguardSites() {
  const list = $('#sg-site-list');
  list.replaceChildren();
  for (const site of safeguard?.customSites || []) {
    const row = document.createElement('div');
    row.className = 'sg-site-row';
    const text = document.createElement('span');
    text.textContent = `${site.d} · ${site.c}`;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = '移除';
    remove.addEventListener('click', () => {
      safeguard.customSites = safeguard.customSites.filter((entry) => !(entry.d === site.d && entry.c === site.c));
      renderSafeguardSites();
    });
    row.append(text, remove);
    list.append(row);
  }
  if (!list.childElementCount) list.textContent = '尚未添加自定义域名。';
}
$('#sg-add-domain').addEventListener('click', () => {
  const category = $('#sg-domain-category').value;
  const domains = [...new Set(hostLines('#sg-domain-input').map(normalizeHost).filter((host) => host.includes('.') && host.length > 3))];
  const existing = new Set((safeguard.customSites || []).map((site) => site.d));
  for (const domain of domains) if (!existing.has(domain)) { safeguard.customSites.push({ d: domain, c: category }); existing.add(domain); }
  $('#sg-domain-input').value = '';
  renderSafeguardSites();
});
$('#tools-save').addEventListener('click', async () => {
  try {
    tools = await send({ type: 'TOOLS_SAVE_CONFIG', payload: {
      cleanTrackingLinks: $('#tool-clean-links').checked,
      znotesQuizHelper: $('#tool-znotes').checked,
      bestExamDownloads: $('#tool-bestexam').checked,
      videoSpeedKeys: $('#tool-video-speed') ? $('#tool-video-speed').checked : true,
      unlockCopySelect: $('#tool-unlock-copy') ? $('#tool-unlock-copy').checked : true,
      discordImageShield: $('#tool-image-shield').checked,
      timezoneBadges: $('#tool-timezone').checked,
    } });
    notice('内置工具已保存；刷新对应网页后应用');
  } catch (error) { notice(error.message, true); }
});
async function saveAdblock(reloadCurrentTab = false) {
  adblock = await send({ type: 'ADBLOCK_SAVE_CONFIG', payload: {
    enabled: $('#adblock-enabled').checked,
    privacy: $('#adblock-privacy').checked,
    chinaAds: $('#adblock-china').checked,
    annoyances: $('#adblock-annoyances').checked,
    videoAds: $('#adblock-video').checked,
    antiAdblock: $('#adblock-anti').checked,
    cosmetic: $('#adblock-cosmetic').checked,
    customRules: $('#adblock-custom-rules').value,
    siteAllowlist: hostLines('#adblock-allowlist').map(normalizeHost),
  } });
  renderAdblock();
  notice(reloadCurrentTab ? '设置已保存，正在刷新当前网页' : '净网设置已保存；刷新网页后完全应用');
  if (reloadCurrentTab && Number.isInteger(currentTab?.id) && currentTab.url?.startsWith('http')) await chrome.tabs.reload(currentTab.id);
}
$('#adblock-picker')?.addEventListener('click', async () => {
  try {
    if (!Number.isInteger(currentTab?.id) || !currentTab.url?.startsWith('http')) throw new Error('当前页面不支持元素选择器');
    await chrome.tabs.sendMessage(currentTab.id, { type: 'ADBLOCK_START_PICKER' });
    window.close();
  } catch (error) { notice(error.message || '请先刷新当前网页后再试', true); }
});
$('#adblock-sync-github')?.addEventListener('click', async () => {
  const btn = $('#adblock-sync-github');
  btn.disabled = true;
  try {
    notice('正在从 GitHub / jsDelivr 镜像更新 anti-AD 与 CJX 规则…');
    const res = await send({ type: 'ADBLOCK_SYNC_GITHUB_RULES' });
    if (res?.adblock) adblock = res.adblock;
    renderAdblock();
    notice(`已同步 ${(res?.sources || []).join(' + ')} 共 ${res?.count || 0} 条开源规则`);
  } catch (error) {
    notice(error.message || '同步失败，继续使用本地离线规则', true);
  } finally {
    btn.disabled = false;
  }
});
$('#adblock-master').addEventListener('change', async () => {
  try {
    $('#adblock-enabled').checked = $('#adblock-master').checked;
    await saveAdblock(true);
  } catch (error) { notice(error.message, true); }
});
$('#adblock-save').addEventListener('click', async () => {
  try { await saveAdblock(false); } catch (error) { notice(error.message, true); }
});
$('#adblock-pause-once')?.addEventListener('click', async () => {
  const host = currentHost();
  if (!host) return;
  try {
    const isPaused = adblockTempPaused(host);
    const res = await send({ type: isPaused ? 'ADBLOCK_RESUME_SITE_TEMP' : 'ADBLOCK_PAUSE_SITE_ONCE', hostname: host });
    adblockTempAllowlist = Array.isArray(res?.tempAllowlist) ? res.tempAllowlist : [];
    renderAdblock();
    notice(isPaused ? '已恢复此网站保护，正在刷新网页' : '已在此网站暂停一次（本次会话有效），正在刷新网页');
    if (Number.isInteger(currentTab?.id) && currentTab.url?.startsWith('http')) await chrome.tabs.reload(currentTab.id);
  } catch (error) { notice(error.message, true); }
});
$('#adblock-current-site').addEventListener('click', async () => {
  const host = currentHost();
  if (!host) return;
  const allowlist = new Set((adblock.siteAllowlist || []).map(normalizeHost));
  if (adblockAllows(host)) {
    for (const allowed of allowlist) if (host === allowed || host.endsWith(`.${allowed}`)) allowlist.delete(allowed);
  } else {
    allowlist.add(host);
    if (adblockTempPaused(host)) {
      const res = await send({ type: 'ADBLOCK_RESUME_SITE_TEMP', hostname: host }).catch(() => null);
      if (Array.isArray(res?.tempAllowlist)) adblockTempAllowlist = res.tempAllowlist;
    }
  }
  $('#adblock-allowlist').value = [...allowlist].join('\n');
  try { await saveAdblock(true); } catch (error) { notice(error.message, true); }
});
$('#open-adblock').addEventListener('click', () => document.querySelector('[data-tab="adblock"]').click());
$('#open-ai-settings').addEventListener('click', async () => {
  try {
    notice('正在打开 JackYun Desktop AI 设置…');
    await send({ type: 'OPEN_DESKTOP_APP', payload: { mode: 'main', path: '/settings?section=ai' } });
    window.close();
  } catch (error) { notice(error.message, true); }
});
$('#open-ai-quick-float')?.addEventListener('click', async () => {
  try {
    notice('正在唤起 JackYun Desktop 悬浮 AI…');
    await send({ type: 'OPEN_DESKTOP_APP', payload: { mode: 'float', preset: 'ai-quick' } });
    window.close();
  } catch (error) { notice(error.message, true); }
});
async function sendQuickAiPrompt() {
  const input = $('#ai-quick-prompt');
  const prompt = (input?.value || '').trim();
  if (!prompt) { notice('请先输入要问悬浮 AI 的内容', true); return; }
  try {
    notice('正在附带当前网页上下文发送到悬浮 AI…');
    await send({
      type: 'ASK_DESKTOP_AI_CUSTOM',
      payload: {
        tabId: currentTab?.id,
        url: currentTab?.url?.startsWith('http') ? currentTab.url : '',
        title: currentTab?.url?.startsWith('http') ? (currentTab.title || '') : '',
        prompt,
      },
    });
    if (input) input.value = '';
    window.close();
  } catch (error) { notice(error.message, true); }
}
$('#ai-quick-send')?.addEventListener('click', () => void sendQuickAiPrompt());
$('#ai-quick-prompt')?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); void sendQuickAiPrompt(); }
});
$('#show-guide').addEventListener('click', async () => {
  try { await send({ type: 'OPEN_ONBOARDING' }); window.close(); } catch (error) { notice(error.message, true); }
});
$('#sg-save').addEventListener('click', async () => {
  try {
    safeguard = await send({ type: 'SAFEGUARD_SAVE_CONFIG', payload: {
      ...safeguard,
      enabled: $('#sg-enabled').checked,
      blockChinese: $('#sg-chinese').checked,
      excludeEducation: $('#sg-education-exempt').checked,
      translationGraceMinutes: Math.max(1, Math.min(10, Number($('#sg-grace').value) || 2)),
      studySessionMinutes: Math.max(5, Math.min(120, Number($('#sg-study').value) || 30)),
      activeCategories: { ...safeguard.activeCategories, Pornography: $('#sg-porn').checked, Videos: $('#sg-videos').checked, Novels: $('#sg-novels').checked, Gaming: $('#sg-gaming').checked, Social: $('#sg-social').checked },
      customSites: safeguard.customSites || [],
      customEducationHosts: hostLines('#sg-education'),
      customEntertainmentHosts: hostLines('#sg-entertainment'),
    } });
    notice('SafeGuard 设置已保存；刷新网页后应用');
  } catch (error) { notice(error.message, true); }
});
$('#seiue-open')?.addEventListener('click', async () => {
  await chrome.tabs.create({ url: 'https://chalk-c3.seiue.com/' });
  window.close();
});
$('#seiue-renew-now')?.addEventListener('click', async () => {
  try {
    notice('正在后台静默刷新 SEIUE 并续期 Token…');
    await send({ type: 'SEIUE_AUTO_RENEW_NOW' });
    notice('已触发后台续期，几秒后自动同步到桌面端');
  } catch (error) { notice(error.message, true); }
});
$('#seiue-sync-now')?.addEventListener('click', async () => {
  try {
    notice('正在刷新桌面端互联与 SEIUE 状态…');
    await send({ type: 'SEIUE_BRIDGE_SYNC_NOW' });
    await render();
    notice('桌面端互联状态已更新');
  } catch (error) { notice(error.message, true); }
});
render().catch((error) => notice(error.message, true));

async function renderInbox(value) {
  const state = value || await send({ type: 'INBOX_STATUS' });
  const pending = state.items.filter(item => item.status !== 'sent');
  $('#inbox-status').textContent = `${state.paired ? '已配置配对' : '等待配对'} · ${pending.length} 条待发送`;
  const container = $('#inbox-items'); container.replaceChildren();
  for (const item of state.items.slice(-8).reverse()) {
    const row = document.createElement('p');
    row.textContent = `${item.title} · ${item.status === 'sent' ? '已接收' : (item.error || '待发送')}`;
    container.appendChild(row);
  }
}
$('#inbox-pair').addEventListener('click', async () => {
  try { await renderInbox(await send({ type: 'INBOX_PAIR', key: $('#inbox-key').value })); $('#inbox-key').value = ''; }
  catch (error) { notice(error.message, true); }
});
$('#inbox-sync').addEventListener('click', async () => {
  try { await renderInbox(await send({ type: 'INBOX_SYNC' })); }
  catch (error) { notice(error.message, true); }
});
$('#inbox-open').addEventListener('click', async () => {
  try {
    await send({ type: 'OPEN_DESKTOP_APP', payload: { mode: 'main', path: '/study/inbox' } });
    window.close();
  } catch (error) { notice(error.message, true); }
});
$('#inbox-capture').addEventListener('click', async () => {
  try {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (!tab?.id || !tab.url) throw new Error('无法读取当前页面');
    let selection = '';
    try { const result = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => window.getSelection()?.toString() || '' }); selection = result[0]?.result || ''; } catch { /* Some pages do not allow scripts. */ }
    const file = $('#inbox-image').files[0]; let image;
    if (file) {
      if (file.size > 2 * 1024 * 1024) throw new Error('图片不能超过 2 MiB');
      const data = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onerror = () => reject(new Error('无法读取图片')); reader.onload = () => resolve(String(reader.result)); reader.readAsDataURL(file); });
      image = { type: file.type, data: data.slice(data.indexOf(',') + 1) };
    }
    await renderInbox(await send({ type: 'INBOX_CAPTURE', clip: { url: tab.url, title: tab.title, selection, image } }));
    $('#inbox-image').value = ''; notice('资料已保存到发送队列');
  } catch (error) { notice(error.message, true); }
});
renderInbox().catch(error => notice(error.message, true));

/* ================= VPN & Node Diagnostics UI ================= */
let vpnState = { latest: null, history: [] };
let vpnBusy = false;

function formatVpnTime(iso) {
  if (!iso) return '尚未检测';
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '未知';
  return d.toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function isValidIpv4(ip) {
  return /^(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}$/.test(ip);
}

function isValidIpv6(ip) {
  return typeof ip === 'string' && (ip.match(/:/g) || []).length >= 2 && /^[0-9a-f:]+$/i.test(ip) && !/^:+$/.test(ip);
}

function isPrivateIp(ip) {
  return /^(10\.|127\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|0\.|fc|fd|fe80:|::1$)/i.test(ip) || ip.endsWith('.local');
}

async function runWebRtcLeakCheck() {
  if (typeof RTCPeerConnection === 'undefined') {
    return { supported: false, localIps: [], publicIps: [] };
  }
  return new Promise((resolve) => {
    const localIps = new Set();
    const publicIps = new Set();
    let settled = false;
    let pc = null;
    const finish = () => {
      if (settled) return;
      settled = true;
      try { pc?.close(); } catch {}
      resolve({ supported: true, localIps: [...localIps], publicIps: [...publicIps] });
    };
    const timer = setTimeout(finish, 2400);
    try {
      pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
      pc.createDataChannel('jy-probe');
      pc.onicecandidate = (event) => {
        if (!event.candidate) { clearTimeout(timer); finish(); return; }
        const cand = String(event.candidate.candidate || '').trim();
        // RFC 5245: candidate:<foundation> <component> <protocol> <priority> <ip> <port> typ <type>
        const parts = cand.split(/\s+/);
        const addr = String(event.candidate.address || parts[4] || '').trim().replace(/^\[|\]$/g, '');
        if (!addr || addr === '0.0.0.0' || addr === '::') return;
        if (addr.endsWith('.local')) {
          localIps.add(addr);
          return;
        }
        if (isValidIpv4(addr) || isValidIpv6(addr)) {
          if (isPrivateIp(addr)) localIps.add(addr);
          else publicIps.add(addr);
        }
      };
      pc.createOffer().then((offer) => pc.setLocalDescription(offer)).catch(() => { clearTimeout(timer); finish(); });
    } catch {
      clearTimeout(timer);
      finish();
    }
  });
}

async function collectClientPrivacyChecks() {
  const webrtc = await runWebRtcLeakCheck();
  let browserTimezone = '';
  try { browserTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch {}
  return { webrtc, browserTimezone, browserLanguage: navigator.language || '' };
}

function setVpnBusy(busy, statusText = '') {
  vpnBusy = busy;
  ['#vpn-run-full', '#vpn-run-geo', '#vpn-run-speed', '#vpn-run-services', '#vpn-run-privacy'].forEach((sel) => {
    const el = $(sel);
    if (el) el.disabled = busy;
  });
  const progress = $('#vpn-progress');
  if (progress) progress.hidden = !busy;
  if (statusText) notice(statusText);
}

const VPN_SERVICE_GROUPS = [
  { key: 'ai', title: 'AI 大模型与开发' },
  { key: 'academic', title: '学术与知识检索' },
  { key: 'media', title: '流媒体与国际社交' },
  { key: 'domestic', title: '国内直连对照' },
];

function renderVpnDiagnostics(nextState) {
  if (nextState) vpnState = nextState;
  const latest = vpnState?.latest;
  const history = Array.isArray(vpnState?.history) ? vpnState.history : [];

  const gradeBox = $('#vpn-grade-box');
  const gradeEl = $('#vpn-grade');
  const scoreEl = $('#vpn-score');
  const headlineEl = $('#vpn-headline');
  const checkedAtEl = $('#vpn-checked-at');
  const verdictEl = $('#vpn-verdict');

  if (!latest) {
    if (gradeBox) gradeBox.className = 'vpn-score-ring';
    if (gradeEl) gradeEl.textContent = '--';
    if (scoreEl) scoreEl.textContent = '待测';
    if (headlineEl) headlineEl.textContent = 'VPN 节点全能体检';
    if (checkedAtEl) checkedAtEl.textContent = '尚未检测';
    if (verdictEl) verdictEl.textContent = '涵盖多源交叉定位、IPv6、带宽/并发测速、多目标延迟、WebRTC 泄漏与 17 项 AI/学术/流媒体解锁检测。';
  } else {
    const q = latest.quality || { grade: 'D', score: 0, label: '异常', verdict: '' };
    if (gradeBox) gradeBox.className = `vpn-score-ring grade-${String(q.grade || 'd').toLowerCase()}`;
    if (gradeEl) gradeEl.textContent = q.grade || '--';
    if (scoreEl) scoreEl.textContent = `${q.score ?? 0} 分 · ${q.label || ''}`;
    if (headlineEl) headlineEl.textContent = latest.nodeLabel || latest.ip || '当前节点';
    if (checkedAtEl) checkedAtEl.textContent = `更新于 ${formatVpnTime(latest.checkedAt)}`;
    if (verdictEl) verdictEl.textContent = q.verdict || '';
  }

  // 5-dimension subscores
  const bd = latest?.quality?.breakdown || {};
  if ($('#vpn-sub-latency')) $('#vpn-sub-latency').textContent = bd.latency != null ? String(bd.latency) : '--';
  if ($('#vpn-sub-speed')) $('#vpn-sub-speed').textContent = bd.speed != null ? String(bd.speed) : '--';
  if ($('#vpn-sub-services')) $('#vpn-sub-services').textContent = bd.services != null ? String(bd.services) : '--';
  if ($('#vpn-sub-purity')) $('#vpn-sub-purity').textContent = bd.purity != null ? String(bd.purity) : '--';
  if ($('#vpn-sub-privacy')) $('#vpn-sub-privacy').textContent = bd.privacy != null ? String(bd.privacy) : '--';

  // Speed & Multi-Target Latency
  const speed = latest?.speed;
  const lat = latest?.latency;
  if ($('#vpn-down')) $('#vpn-down').textContent = speed?.downloadMbps != null ? String(speed.downloadMbps) : '--';
  if ($('#vpn-up')) $('#vpn-up').textContent = speed?.uploadMbps != null ? String(speed.uploadMbps) : '--';
  if ($('#vpn-latency')) $('#vpn-latency').textContent = lat?.avgMs != null ? String(lat.avgMs) : '--';
  if ($('#vpn-minmax')) $('#vpn-minmax').textContent = lat?.minMs != null ? `ms (${lat.minMs}~${lat.maxMs})` : 'ms';
  if ($('#vpn-jitter')) $('#vpn-jitter').textContent = lat?.jitterMs != null ? `${lat.jitterMs} ms` : '--';
  if ($('#vpn-loss')) $('#vpn-loss').textContent = lat?.lossPct != null ? `丢包 ${lat.lossPct}%` : '--';
  if ($('#vpn-speed-source')) $('#vpn-speed-source').textContent = speed?.downloadSource ? `${speed.downloadSource} (${speed.downloadMs}ms)` : 'Cloudflare / CDN';
  if ($('#vpn-concurrency')) {
    $('#vpn-concurrency').textContent = speed?.concurrencyMs != null
      ? `${speed.concurrencyMs} ms（${speed.concurrencyOk || 0}/4 成功）`
      : '--';
  }

  const targetGrid = $('#vpn-target-grid');
  if (targetGrid) {
    targetGrid.replaceChildren();
    const targets = Array.isArray(lat?.targets) ? lat.targets : [];
    for (const t of targets) {
      const chip = document.createElement('div');
      chip.className = 'vpn-target-chip';
      const name = document.createElement('span');
      name.textContent = t.name;
      const val = document.createElement('strong');
      val.textContent = t.ok && t.avgMs != null ? `${t.avgMs} ms` : '超时';
      chip.append(name, val);
      targetGrid.appendChild(chip);
    }
  }

  // Multi-Source Geo & Purity
  const geo = latest?.geo;
  const g = geo?.global;
  const cn = geo?.domestic;
  const cf = geo?.cfTrace;
  if ($('#vpn-routing-mode')) $('#vpn-routing-mode').textContent = geo?.routingMode || '待检测';
  const displayIpv4 = geo?.ipv4 || (g?.ip && !g.ip.includes(':') ? g.ip : '') || (cf?.ip && !cf.ip.includes(':') ? cf.ip : '');
  if ($('#vpn-global-ip')) $('#vpn-global-ip').textContent = displayIpv4 || (geo?.ipv6?.supported ? '仅 IPv6 出口' : '--');
  if ($('#vpn-ipv6')) {
    $('#vpn-ipv6').textContent = geo?.ipv6
      ? (geo.ipv6.supported ? `已开启 (${geo.ipv6.ip.length > 26 ? `${geo.ipv6.ip.slice(0, 26)}…` : geo.ipv6.ip})` : '未开启（仅 IPv4）')
      : '--';
  }
  const locText = g ? [g.country, g.region, g.city].filter(Boolean).join(' · ') || g.countryCode || '--' : '--';
  if ($('#vpn-global-loc')) $('#vpn-global-loc').textContent = locText;
  const ispText = g ? [g.isp || g.org, g.asn].filter(Boolean).join(' · ') || '--' : '--';
  if ($('#vpn-global-isp')) $('#vpn-global-isp').textContent = ispText;
  if ($('#vpn-ip-type')) {
    const risk = geo?.quality?.riskLevel ? ` · ${geo.quality.riskLevel}` : '';
    $('#vpn-ip-type').textContent = geo?.quality?.ipType ? `${geo.quality.ipType}${risk}` : '--';
  }
  if ($('#vpn-cf-colo')) $('#vpn-cf-colo').textContent = cf ? `${cf.colo || '--'} (${cf.loc || '--'}${cf.http ? ` · ${cf.http}` : ''})` : '--';
  if ($('#vpn-cn-loc')) $('#vpn-cn-loc').textContent = cn ? `${cn.location}${cn.isp ? ` · ${cn.isp}` : ''} (${cn.ip})` : (latest ? '直连探针未响应' : '--');

  const crossEl = $('#vpn-cross-list');
  if (crossEl) {
    crossEl.replaceChildren();
    const sources = Array.isArray(geo?.crossSources) ? geo.crossSources : [];
    for (const s of sources) {
      const row = document.createElement('div');
      row.className = 'vpn-cross-row';
      const prov = document.createElement('span');
      prov.textContent = `交叉源 · ${s.provider}`;
      const val = document.createElement('strong');
      val.textContent = `${s.loc} (${s.ip})`;
      row.append(prov, val);
      crossEl.appendChild(row);
    }
  }

  const notesEl = $('#vpn-notes');
  if (notesEl) {
    notesEl.replaceChildren();
    const allNotes = [...(geo?.quality?.notes || []), ...(latest?.quality?.reasons || [])];
    for (const text of [...new Set(allNotes)]) {
      const li = document.createElement('li');
      li.textContent = text;
      notesEl.appendChild(li);
    }
  }

  // Privacy & Leak Detection
  const privacy = latest?.privacy;
  if ($('#vpn-privacy-summary')) $('#vpn-privacy-summary').textContent = privacy?.summary || '待检测';
  const privGrid = $('#vpn-privacy-grid');
  if (privGrid) {
    privGrid.replaceChildren();
    const checks = Array.isArray(privacy?.checks) ? privacy.checks : [];
    if (!checks.length) {
      const p = document.createElement('p');
      p.className = 'muted';
      p.style.gridColumn = '1 / -1';
      p.textContent = '点击「隐私泄漏」或「一键全面体检」，检测 WebRTC 泄漏、时区一致、IPv6 与分流安全。';
      privGrid.appendChild(p);
    } else {
      for (const c of checks) {
        const box = document.createElement('div');
        box.className = 'vpn-privacy-item';
        const head = document.createElement('div');
        head.className = 'vpn-privacy-head';
        const label = document.createElement('span');
        label.textContent = c.name;
        const dot = document.createElement('i');
        dot.className = `vpn-dot ${c.status === 'ok' ? 'ok' : (c.status === 'bad' ? 'bad' : (c.status === 'warn' ? 'warn' : ''))}`;
        head.append(label, dot);
        const val = document.createElement('strong');
        val.textContent = c.value;
        const detail = document.createElement('small');
        detail.textContent = c.detail || '';
        box.append(head, val, detail);
        privGrid.appendChild(box);
      }
    }
  }

  // Grouped 17-Service Matrix
  const services = Array.isArray(latest?.services) ? latest.services : [];
  const groupsWrap = $('#vpn-services-groups');
  if (groupsWrap) {
    groupsWrap.replaceChildren();
    if (!services.length) {
      const p = document.createElement('p');
      p.className = 'muted';
      p.style.marginTop = '8px';
      p.textContent = '点击「服务解锁」或「一键全面体检」，测试 17 项 AI、学术、流媒体与国内直连服务。';
      groupsWrap.appendChild(p);
    } else {
      const okTotal = services.filter((s) => s.ok).length;
      if ($('#vpn-services-summary')) $('#vpn-services-summary').textContent = `${okTotal}/${services.length} 可达`;
      for (const grp of VPN_SERVICE_GROUPS) {
        const items = services.filter((s) => s.category === grp.key);
        if (!items.length) continue;
        const sec = document.createElement('div');
        sec.className = 'vpn-svc-group';
        const head = document.createElement('div');
        head.className = 'vpn-svc-group-head';
        const hTitle = document.createElement('span');
        hTitle.textContent = grp.title;
        const hCount = document.createElement('span');
        hCount.textContent = `${items.filter((s) => s.ok).length}/${items.length}`;
        head.append(hTitle, hCount);
        const grid = document.createElement('div');
        grid.className = 'vpn-service-grid';
        for (const svc of items) {
          const item = document.createElement('div');
          item.className = 'vpn-service-item';
          const left = document.createElement('div');
          left.className = 'vpn-service-name';
          const dot = document.createElement('i');
          dot.className = `vpn-dot ${svc.ok ? (svc.latencyMs > 650 ? 'warn' : 'ok') : (svc.blocked ? 'warn' : 'bad')}`;
          const label = document.createElement('span');
          label.textContent = svc.name;
          left.append(dot, label);
          const right = document.createElement('span');
          right.className = 'vpn-service-ms';
          right.textContent = svc.ok
            ? (svc.error ? `${svc.error} · ${svc.latencyMs}ms` : `${svc.latencyMs} ms`)
            : (svc.blocked ? (svc.error || `受限(${svc.status})`) : (svc.error || '不可达'));
          item.append(left, right);
          grid.appendChild(item);
        }
        sec.append(head, grid);
        groupsWrap.appendChild(sec);
      }
    }
  }

  // History comparison
  if ($('#vpn-history-count')) $('#vpn-history-count').textContent = `${history.length} 条记录`;
  const list = $('#vpn-history-list');
  if (list) {
    list.replaceChildren();
    if (!history.length) {
      const p = document.createElement('p');
      p.className = 'muted';
      p.textContent = '切换不同节点后多次体检，可在此直接横向对比速度、延迟与综合评分。';
      list.appendChild(p);
    } else {
      for (const row of history) {
        const div = document.createElement('div');
        div.className = 'vpn-history-row';
        const main = document.createElement('div');
        main.className = 'vpn-history-main';
        const titleRow = document.createElement('div');
        titleRow.className = 'vpn-history-title-row';
        const title = document.createElement('strong');
        const repeatTag = row.testCount > 1 ? ` · 已测 ${row.testCount} 次` : '';
        title.textContent = `${row.nodeLabel || row.ip}${row.colo ? ` (${row.colo})` : ''}${repeatTag}`;
        const renameBtn = document.createElement('button');
        renameBtn.type = 'button';
        renameBtn.className = 'vpn-rename-btn';
        renameBtn.title = '重命名节点';
        renameBtn.textContent = '重命名';
        renameBtn.addEventListener('click', () => {
          const form = document.createElement('div');
          form.className = 'vpn-rename-editor';
          const input = document.createElement('input');
          input.type = 'text';
          input.maxLength = 60;
          input.value = row.nodeLabel || row.ip || '';
          input.placeholder = '输入节点备注名';
          const saveBtn = document.createElement('button');
          saveBtn.type = 'button';
          saveBtn.className = 'vpn-rename-save';
          saveBtn.textContent = '保存';
          const cancelBtn = document.createElement('button');
          cancelBtn.type = 'button';
          cancelBtn.className = 'vpn-rename-cancel';
          cancelBtn.textContent = '取消';
          let committed = false;
          const commit = async () => {
            if (committed) return;
            const nextLabel = input.value.trim();
            if (!nextLabel || nextLabel === (row.nodeLabel || '')) {
              renderVpnDiagnostics();
              return;
            }
            committed = true;
            saveBtn.disabled = true;
            try {
              const state = await send({
                type: 'VPN_RENAME_NODE',
                payload: { id: row.id, nodeKey: row.nodeKey || '', ip: row.ip || '', newLabel: nextLabel },
              });
              renderVpnDiagnostics(state);
              if (state.latest?.id === row.id && $('#vpn-node-label')) {
                $('#vpn-node-label').value = nextLabel;
              }
              notice(`已重命名为「${nextLabel}」`);
            } catch (error) {
              committed = false;
              saveBtn.disabled = false;
              notice(error.message || '重命名失败', true);
            }
          };
          saveBtn.addEventListener('click', () => void commit());
          cancelBtn.addEventListener('click', () => renderVpnDiagnostics());
          input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') { e.preventDefault(); void commit(); }
            else if (e.key === 'Escape') { e.preventDefault(); renderVpnDiagnostics(); }
          });
          form.append(input, saveBtn, cancelBtn);
          titleRow.replaceWith(form);
          input.focus();
          input.select();
        });
        titleRow.append(title, renameBtn);
        const meta = document.createElement('small');
        const speedStr = row.downloadMbps != null ? `↓ ${row.downloadMbps} Mbps` : '未测速';
        const latStr = row.avgMs != null ? `${row.avgMs} ms` : '-- ms';
        const jitStr = row.jitterMs != null ? `抖动 ${row.jitterMs}ms` : '';
        const prevStr = row.prevScore != null ? `上次 ${row.prevScore}` : '';
        meta.textContent = [speedStr, latStr, jitStr, prevStr, formatVpnTime(row.checkedAt)].filter(Boolean).join(' · ');
        main.append(titleRow, meta);
        const badge = document.createElement('span');
        badge.className = `vpn-history-badge grade-${String(row.grade || 'd').toLowerCase()}`;
        badge.textContent = `${row.grade || '-'} · ${row.score ?? 0}`;
        div.append(main, badge);
        list.appendChild(div);
      }
    }
  }
}

async function runVpnTest(mode) {
  if (vpnBusy) return;
  const labelMap = {
    full: '正在进行全套体检（多源交叉定位 + IPv6 + 17 项服务 + 多目标延迟 + 并发/带宽 + WebRTC 泄漏）…',
    geo: '正在进行多源交叉 IP 定位、IPv6 与纯净度核验…',
    speed: '正在测试下载速度、持续吞吐、4 路并发与多目标延迟抖动…',
    services: '正在检测 17 项 AI、学术、流媒体与国内直连解锁状态…',
    privacy: '正在运行 WebRTC 泄漏、时区一致性与分流安全检查…',
  };
  setVpnBusy(true, labelMap[mode] || '正在检测…');
  try {
    const nodeLabel = ($('#vpn-node-label')?.value || '').trim();
    const clientChecks = (mode === 'full' || mode === 'privacy' || mode === 'geo')
      ? await collectClientPrivacyChecks()
      : null;
    const state = await send({ type: 'VPN_RUN_DIAGNOSTICS', payload: { mode, nodeLabel, clientChecks } });
    renderVpnDiagnostics(state);
    notice(`检测完成：${state.latest?.quality?.grade || '-'} 级（${state.latest?.quality?.score ?? 0} 分）`);
  } catch (error) {
    notice(`检测失败：${error.message}`, true);
  } finally {
    setVpnBusy(false);
  }
}

$('#vpn-run-full')?.addEventListener('click', () => void runVpnTest('full'));
$('#vpn-run-geo')?.addEventListener('click', () => void runVpnTest('geo'));
$('#vpn-run-speed')?.addEventListener('click', () => void runVpnTest('speed'));
$('#vpn-run-services')?.addEventListener('click', () => void runVpnTest('services'));
$('#vpn-run-privacy')?.addEventListener('click', () => void runVpnTest('privacy'));
$('#vpn-clear-history')?.addEventListener('click', async () => {
  try {
    const state = await send({ type: 'VPN_CLEAR_HISTORY' });
    renderVpnDiagnostics(state);
    notice('已清空节点历史对比记录');
  } catch (error) { notice(error.message, true); }
});
$('#vpn-copy-report')?.addEventListener('click', async () => {
  const latest = vpnState?.latest;
  if (!latest) { notice('请先运行一次体检再复制报告', true); return; }
  const g = latest.geo?.global;
  const cn = latest.geo?.domestic;
  const cf = latest.geo?.cfTrace;
  const bd = latest.quality?.breakdown || {};
  const lines = [
    `# JackYun Companion 节点全能诊断报告`,
    `- 节点：${latest.nodeLabel || latest.ip}`,
    `- 综合评分：${latest.quality?.score ?? 0}/100（${latest.quality?.grade || '-'} · ${latest.quality?.label || ''}）`,
    `- 分项得分：延迟 ${bd.latency ?? '--'} | 带宽 ${bd.speed ?? '--'} | 解锁 ${bd.services ?? '--'} | 纯净 ${bd.purity ?? '--'} | 隐私 ${bd.privacy ?? '--'}`,
    `- 结论：${latest.quality?.verdict || ''}`,
    `- 下载 / 持续吞吐：${latest.speed?.downloadMbps ?? '--'} Mbps / ${latest.speed?.uploadMbps ?? '--'} Mbps（4 路并发 ${latest.speed?.concurrencyMs ?? '--'} ms）`,
    `- 延迟 / 抖动 / 丢包：${latest.latency?.avgMs ?? '--'} ms（${latest.latency?.minMs ?? '--'}~${latest.latency?.maxMs ?? '--'} ms） / ${latest.latency?.jitterMs ?? '--'} ms / ${latest.latency?.lossPct ?? '--'}%`,
    `- 多目标延迟：${(latest.latency?.targets || []).map((t) => `${t.name}:${t.ok ? `${t.avgMs}ms` : '超时'}`).join(' | ') || '--'}`,
    `- 海外出口：${g?.ip || cf?.ip || '--'}（${[g?.country, g?.city].filter(Boolean).join(' · ') || '--'} · ${g?.isp || g?.org || '--'} ${g?.asn || ''}）`,
    `- IPv6 双栈：${latest.geo?.ipv6?.supported ? latest.geo.ipv6.ip : '未启用'}`,
    `- 节点属性：${latest.geo?.quality?.ipType || '--'}（${latest.geo?.quality?.riskLevel || '--'}） · 分流：${latest.geo?.routingMode || '--'}`,
    `- Cloudflare 边缘：${cf ? `${cf.colo} (${cf.loc})` : '--'}`,
    `- 国内出口：${cn ? `${cn.location} (${cn.ip})` : '--'}`,
    `- 隐私检测：${(latest.privacy?.checks || []).map((c) => `${c.name}:${c.value}`).join(' | ') || '--'}`,
    `- 服务解锁：${(latest.services || []).map((s) => `${s.name}:${s.ok ? `${s.latencyMs}ms` : (s.error || '不可达')}`).join(' | ')}`,
  ];
  try {
    await navigator.clipboard.writeText(lines.join('\n'));
    notice('完整诊断报告已复制到剪贴板');
  } catch {
    notice('无法写入剪贴板，请重试', true);
  }
});

send({ type: 'VPN_GET_STATE' }).then(renderVpnDiagnostics).catch(() => {});
