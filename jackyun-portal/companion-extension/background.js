import { expectsStructuredAiResponse, hasNewAiResponse, selectAiResponseText } from './ai-response-detection.mjs';
import {
  ADBLOCK_ALL_RULESETS,
  ADBLOCK_ALLOW_RULE_START,
  ADBLOCK_CUSTOM_RULE_START,
  ADBLOCK_MAX_CUSTOM_DNR,
  ADBLOCK_SAFETY_RULE_START,
  buildSafetyAllowRules,
  buildSiteAllowDnrRules,
  fetchGithubAdblockRules,
  parseAbpNetworkRules,
  sanitizeSubscribedRules,
} from './adblock-engine.mjs';
import {
  getVpnDiagnosticsState,
  clearVpnDiagnosticsHistory,
  renameVpnNode,
  runVpnDiagnostics,
} from './vpn-diagnostics.mjs';

const VERSION = chrome.runtime.getManifest().version;
const DEFAULT_PREFERENCES = { enabled: true, countAI: true, idleSeconds: 60, goalMinutes: 120, retentionDays: 365, savePageTitles: false };
const DEFAULT_SAFEGUARD = {
  enabled: true,
  blockChinese: true,
  excludeEducation: true,
  translationGraceMinutes: 2,
  translatedSessionMinutes: 60,
  studySessionMinutes: 30,
  activeCategories: { Pornography: true, Videos: false, Novels: false, Gaming: false, Social: false },
  customSites: [],
  customEducationHosts: [],
  customEntertainmentHosts: [],
};
const DEFAULT_TOOLS = {
  cleanTrackingLinks: true,
  znotesQuizHelper: true,
  bestExamDownloads: true,
  videoSpeedKeys: true,
  unlockCopySelect: true,
  discordImageShield: false,
  timezoneBadges: false,
};
const DEFAULT_ADBLOCK = {
  enabled: true,
  privacy: true,
  cosmetic: true,
  chinaAds: true,
  annoyances: true,
  videoAds: true,
  antiAdblock: true,
  siteAllowlist: [],
  customRules: '',
  subscribedRules: '',
  subscribedUpdatedAt: 0,
  subscribedCount: 0,
};
const AI_PROVIDER_URLS = {
  chatgpt: 'https://chatgpt.com/', deepseek: 'https://chat.deepseek.com/', claude: 'https://claude.ai/new',
  gemini: 'https://gemini.google.com/app', qwen: 'https://chat.qwen.ai/', perplexity: 'https://www.perplexity.ai/',
};
const COMPANION_BRIDGE_HOSTS = new Set(['127.0.0.1', 'localhost', ...Object.values(AI_PROVIDER_URLS).map((value) => new URL(value).hostname.replace(/^www\./, ''))]);
const ADBLOCK_SESSION_ALLOW_RULE_START = 205000;
const ADBLOCK_TEMP_ALLOW_KEY = 'adblockTempAllow';
let DESKTOP_LOCAL_BASE = 'http://127.0.0.1:45817/__desktop/v1';
const DESKTOP_PORT_CANDIDATES = [45817, 45818, 45819, 45820, 45821, 45822, 45823, 45824, 45825];
let desktopPortProbeAt = 0;

async function discoverDesktopLocalBase(force = false) {
  const now = Date.now();
  if (!force && now - desktopPortProbeAt < 8000) return DESKTOP_LOCAL_BASE;
  desktopPortProbeAt = now;
  for (const port of DESKTOP_PORT_CANDIDATES) {
    const candidate = `http://127.0.0.1:${port}/__desktop/v1`;
    try {
      const res = await fetch(`${candidate}/companion/overview`, {
        method: 'GET',
        headers: { 'X-JackYun-Companion': VERSION },
        cache: 'no-store',
        signal: AbortSignal.timeout(700),
      });
      if (res.ok) {
        DESKTOP_LOCAL_BASE = candidate;
        return candidate;
      }
    } catch { /* try next fallback port */ }
  }
  return DESKTOP_LOCAL_BASE;
}

const local = {
  async get(keys) { return chrome.storage.local.get(keys); },
  async set(value) { return chrome.storage.local.set(value); },
  async remove(keys) { return chrome.storage.local.remove(keys); },
};
const session = {
  async get(keys) { return chrome.storage.session.get(keys); },
  async set(value) { return chrome.storage.session.set(value); },
  async remove(keys) { return chrome.storage.session.remove(keys); },
};

function day() { return new Date().toLocaleDateString('en-CA'); }
function uuid() { return crypto.randomUUID(); }
function base64url(bytes) { return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
async function sha256(value) { return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))); }

function delay(milliseconds) { return new Promise((resolve) => setTimeout(resolve, milliseconds)); }

function supportsCompanionBridge(rawUrl) {
  try {
    const host = new URL(String(rawUrl || '')).hostname.toLowerCase().replace(/^www\./, '');
    return [...COMPANION_BRIDGE_HOSTS].some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
  } catch { return false; }
}

async function reinjectCompanionBridge() {
  if (!chrome.scripting?.executeScript) return;
  const tabs = await chrome.tabs.query({});
  await Promise.all(tabs.filter((tab) => tab.id && supportsCompanionBridge(tab.url)).map((tab) => chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] }).catch(() => null)));
}

async function fetchWithRetry(input, options = {}, attempts = 3) {
  let lastError = null;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    try {
      const response = await fetch(input, { ...options, signal: controller.signal });
      if (response.status < 500 || attempt === attempts - 1) return response;
      lastError = new Error(`服务器暂时不可用（${response.status}）`);
    } catch (error) {
      lastError = error;
    } finally {
      clearTimeout(timeout);
    }
    await delay(400 * 2 ** attempt);
  }
  throw lastError || new Error('网络连接失败');
}

function buildDevice(storedDevice) {
  const platform = /Edg\//.test(navigator.userAgent) ? 'edge' : 'chrome';
  const previous = storedDevice && typeof storedDevice === 'object' ? storedDevice : {};
  return {
    ...previous,
    id: previous.id || uuid(),
    name: previous.name || `${platform === 'edge' ? 'Edge' : 'Chrome'} · 本地桌面互联`,
    platform,
    browserVersion: navigator.userAgent.slice(0, 80),
    extensionVersion: VERSION,
  };
}

async function getDevice() {
  const stored = await local.get(['device']);
  const previous = stored.device && typeof stored.device === 'object' ? stored.device : {};
  const device = buildDevice(previous);
  if (JSON.stringify(device) !== JSON.stringify(previous)) await local.set({ device });
  return device;
}

async function saveLearningQueueItem(page) {
  const stored = await local.get(['learningQueue']);
  const list = Array.isArray(stored.learningQueue) ? stored.learningQueue : [];
  const item = { id: uuid(), url: String(page?.url || ''), title: String(page?.title || page?.url || ''), savedAt: new Date().toISOString() };
  const next = [item, ...list.filter((entry) => entry.url !== item.url)].slice(0, 200);
  await local.set({ learningQueue: next });
  return item;
}

async function getLearningQueue() {
  const stored = await local.get(['learningQueue']);
  return Array.isArray(stored.learningQueue) ? stored.learningQueue : [];
}

async function preferences() {
  const stored = await local.get(['preferences']);
  return { ...DEFAULT_PREFERENCES, ...(stored.preferences || {}) };
}

function normalizeHostList(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((item) => String(item || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[/:?#]/)[0]).filter(Boolean))].slice(0, 500);
}

async function safeguardConfig() {
  const stored = await local.get(['safeguard']);
  const raw = stored.safeguard && typeof stored.safeguard === 'object' ? stored.safeguard : {};
  return {
    ...DEFAULT_SAFEGUARD,
    ...raw,
    activeCategories: { ...DEFAULT_SAFEGUARD.activeCategories, ...(raw.activeCategories || {}) },
    customSites: Array.isArray(raw.customSites) ? raw.customSites.slice(0, 1000) : [],
    customEducationHosts: normalizeHostList(raw.customEducationHosts),
    customEntertainmentHosts: normalizeHostList(raw.customEntertainmentHosts),
  };
}

async function saveSafeguardConfig(value) {
  const current = await safeguardConfig();
  const next = {
    ...current,
    ...(value && typeof value === 'object' ? value : {}),
    activeCategories: { ...current.activeCategories, ...(value?.activeCategories || {}) },
    customEducationHosts: normalizeHostList(value?.customEducationHosts ?? current.customEducationHosts),
    customEntertainmentHosts: normalizeHostList(value?.customEntertainmentHosts ?? current.customEntertainmentHosts),
  };
  await local.set({ safeguard: next });
  return next;
}

async function toolsConfig() {
  const stored = await local.get(['tools']);
  return { ...DEFAULT_TOOLS, ...(stored.tools || {}) };
}

async function saveToolsConfig(value) {
  const current = await toolsConfig();
  const next = Object.fromEntries(Object.keys(DEFAULT_TOOLS).map((key) => [key, value?.[key] ?? current[key]]));
  await local.set({ tools: next });
  return next;
}

function normalizeAdblockHost(value) {
  return String(value || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[/:?#]/)[0];
}

function normalizeAdblockConfig(value) {
  const raw = value && typeof value === 'object' ? value : {};
  const siteAllowlist = Array.isArray(raw.siteAllowlist)
    ? [...new Set(raw.siteAllowlist.map(normalizeAdblockHost).filter((host) => host.includes('.') && host.length <= 253))].slice(0, 200)
    : [];
  return {
    enabled: raw.enabled !== false,
    privacy: raw.privacy !== false,
    cosmetic: raw.cosmetic !== false,
    chinaAds: raw.chinaAds !== false,
    annoyances: raw.annoyances !== false,
    videoAds: raw.videoAds !== false,
    antiAdblock: raw.antiAdblock !== false,
    siteAllowlist,
    customRules: String(raw.customRules || '').slice(0, 60000),
    subscribedRules: String(raw.subscribedRules || '').slice(0, 180000),
    subscribedUpdatedAt: Number(raw.subscribedUpdatedAt || 0),
    subscribedCount: Number(raw.subscribedCount || 0),
  };
}

async function adblockConfig() {
  const stored = await local.get(['adblock']);
  return normalizeAdblockConfig({ ...DEFAULT_ADBLOCK, ...(stored.adblock || {}) });
}

async function applyAdblockRules(config) {
  if (!chrome.declarativeNetRequest) return;
  const enabledRulesets = config.enabled ? [
    'ads_core',
    ...(config.privacy ? ['privacy_strict'] : []),
    ...(config.chinaAds ? ['china_ads'] : []),
    ...(config.annoyances ? ['annoyances_cookies'] : []),
    ...(config.videoAds ? ['video_ads'] : []),
  ] : [];
  await chrome.declarativeNetRequest.updateEnabledRulesets({
    enableRulesetIds: enabledRulesets,
    disableRulesetIds: ADBLOCK_ALL_RULESETS.filter((id) => !enabledRulesets.includes(id)),
  });
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  const removeRuleIds = existing
    .map((rule) => rule.id)
    .filter((id) =>
      (id >= ADBLOCK_SAFETY_RULE_START && id < ADBLOCK_SAFETY_RULE_START + 100) ||
      (id >= ADBLOCK_ALLOW_RULE_START && id < ADBLOCK_ALLOW_RULE_START + 500) ||
      (id >= ADBLOCK_CUSTOM_RULE_START && id < ADBLOCK_CUSTOM_RULE_START + ADBLOCK_MAX_CUSTOM_DNR)
    );
  const safetyRules = config.enabled ? buildSafetyAllowRules() : [];
  const allowRules = config.enabled
    ? config.siteAllowlist.flatMap((host, index) => buildSiteAllowDnrRules(host, ADBLOCK_ALLOW_RULE_START + index * 2, 100))
    : [];
  const userCustomRules = config.enabled
    ? parseAbpNetworkRules(config.customRules, { startId: ADBLOCK_CUSTOM_RULE_START, maxRules: ADBLOCK_MAX_CUSTOM_DNR })
    : [];
  const remainingBudget = Math.max(0, ADBLOCK_MAX_CUSTOM_DNR - userCustomRules.length);
  const subscribedDnrRules = config.enabled && remainingBudget > 0
    ? parseAbpNetworkRules(sanitizeSubscribedRules(config.subscribedRules), {
        startId: ADBLOCK_CUSTOM_RULE_START + userCustomRules.length,
        maxRules: remainingBudget,
        defaultThirdParty: true,
      })
    : [];
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds,
    addRules: [...safetyRules, ...allowRules, ...userCustomRules, ...subscribedDnrRules],
  });
}

async function saveAdblockConfig(value) {
  const current = await adblockConfig();
  const next = normalizeAdblockConfig({ ...current, ...(value && typeof value === 'object' ? value : {}) });
  await local.set({ adblock: next });
  await applyAdblockRules(next);
  return next;
}

const tabCosmeticCounts = new Map();
async function reportAdblockCosmetic(tabId, count) {
  const n = Math.max(0, Math.min(500, Number(count) || 0));
  if (!n) return;
  const prevTab = Number.isInteger(tabId) ? (tabCosmeticCounts.get(tabId) || 0) : 0;
  const delta = Math.max(0, n - prevTab);
  if (Number.isInteger(tabId)) tabCosmeticCounts.set(tabId, Math.max(prevTab, n));
  if (delta > 0) {
    const stored = await local.get(['adblockStats']);
    const prev = stored.adblockStats && typeof stored.adblockStats === 'object' ? stored.adblockStats : {};
    const today = day();
    const todayCount = (prev.date === today ? Number(prev.todayCount || 0) : 0) + delta;
    const totalCount = Number(prev.totalCount || 0) + delta;
    await local.set({ adblockStats: { date: today, todayCount, totalCount } });
  }
}

async function addCustomAdblockRule(rule) {
  const clean = String(rule || '').trim();
  if (!clean || clean.length > 500) throw new Error('规则格式无效');
  const current = await adblockConfig();
  const lines = current.customRules.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.includes(clean)) lines.push(clean);
  return saveAdblockConfig({ ...current, customRules: lines.join('\n') });
}

async function getAdblockStats(tabId) {
  const [stored, config] = await Promise.all([local.get(['adblockStats']), adblockConfig()]);
  const stats = stored.adblockStats && typeof stored.adblockStats === 'object' ? stored.adblockStats : {};
  const today = day();
  let networkTabCount = 0;
  if (Number.isInteger(tabId) && chrome.declarativeNetRequest?.getMatchedRules) {
    try {
      const matched = await chrome.declarativeNetRequest.getMatchedRules({ tabId });
      networkTabCount = Array.isArray(matched?.rulesMatchedInfo) ? matched.rulesMatchedInfo.length : 0;
    } catch {}
  }
  const cosmeticTabCount = Number.isInteger(tabId) ? (tabCosmeticCounts.get(tabId) || 0) : 0;
  const pageBlocked = networkTabCount + cosmeticTabCount;
  const dynamicRules = chrome.declarativeNetRequest ? await chrome.declarativeNetRequest.getDynamicRules().catch(() => []) : [];
  return {
    pageBlocked,
    todayBlocked: (stats.date === today ? Number(stats.todayCount || 0) : 0) + networkTabCount,
    totalBlocked: Number(stats.totalCount || 0) + networkTabCount,
    dynamicRuleCount: dynamicRules.length,
    subscribedCount: config.subscribedCount || 0,
    subscribedUpdatedAt: config.subscribedUpdatedAt || 0,
  };
}

async function syncGithubAdblockRules() {
  const { sources, rules } = await fetchGithubAdblockRules();
  const current = await adblockConfig();
  const next = await saveAdblockConfig({
    ...current,
    subscribedRules: rules.join('\n'),
    subscribedUpdatedAt: Date.now(),
    subscribedCount: rules.length,
  });
  return { ok: true, sources, count: rules.length, adblock: next };
}

function matchesAdblockHost(host, list) {
  return Boolean(host && list.some((allowed) => host === allowed || host.endsWith(`.${allowed}`)));
}

async function getAdblockTempAllowlist() {
  const stored = await session.get([ADBLOCK_TEMP_ALLOW_KEY]);
  const raw = Array.isArray(stored[ADBLOCK_TEMP_ALLOW_KEY]) ? stored[ADBLOCK_TEMP_ALLOW_KEY] : [];
  return [...new Set(raw.map(normalizeAdblockHost).filter((h) => h.includes('.') && h.length <= 253))].slice(0, 100);
}

async function applyAdblockSessionRules(hosts) {
  if (!chrome.declarativeNetRequest?.updateSessionRules) return;
  const existing = await chrome.declarativeNetRequest.getSessionRules().catch(() => []);
  const removeRuleIds = existing
    .map((rule) => rule.id)
    .filter((id) => id >= ADBLOCK_SESSION_ALLOW_RULE_START && id < ADBLOCK_SESSION_ALLOW_RULE_START + 400);
  const addRules = hosts.flatMap((host, index) => buildSiteAllowDnrRules(host, ADBLOCK_SESSION_ALLOW_RULE_START + index * 2, 120));
  await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds, addRules });
}

async function pauseAdblockSiteOnce(rawHost) {
  const host = normalizeAdblockHost(rawHost);
  if (!host || !host.includes('.')) throw new Error('当前站点不支持暂停拦截');
  const list = await getAdblockTempAllowlist();
  const next = list.includes(host) ? list : [...list, host].slice(-100);
  await session.set({ [ADBLOCK_TEMP_ALLOW_KEY]: next });
  await applyAdblockSessionRules(next);
  return { hostname: host, tempAllowlist: next };
}

async function resumeAdblockSiteTemp(rawHost) {
  const host = normalizeAdblockHost(rawHost);
  if (!host) return { hostname: '', tempAllowlist: await getAdblockTempAllowlist() };
  const list = await getAdblockTempAllowlist();
  const next = list.filter((allowed) => !(host === allowed || host.endsWith(`.${allowed}`)));
  await session.set({ [ADBLOCK_TEMP_ALLOW_KEY]: next });
  await applyAdblockSessionRules(next);
  return { hostname: host, tempAllowlist: next };
}

async function allowAdblockSitePermanent(rawHost) {
  const host = normalizeAdblockHost(rawHost);
  if (!host || !host.includes('.')) throw new Error('当前站点不支持放行');
  const current = await adblockConfig();
  const allowlist = [...new Set([...(current.siteAllowlist || []), host])];
  const nextAdblock = await saveAdblockConfig({ ...current, siteAllowlist: allowlist });
  const { tempAllowlist } = await resumeAdblockSiteTemp(host);
  return { hostname: host, adblock: nextAdblock, tempAllowlist };
}

async function getAdblockSiteState(rawHost) {
  const host = normalizeAdblockHost(rawHost);
  const [config, tempAllowlist] = await Promise.all([adblockConfig(), getAdblockTempAllowlist()]);
  const allowlisted = matchesAdblockHost(host, config.siteAllowlist || []);
  const tempPaused = matchesAdblockHost(host, tempAllowlist);
  return {
    hostname: host,
    enabled: Boolean(config.enabled),
    allowlisted,
    tempPaused,
    active: Boolean(config.enabled && !allowlisted && !tempPaused),
    tempAllowlist,
  };
}

function sessionKey(hostname) {
  const normalized = String(hostname || '').trim().toLowerCase().replace(/^www\./, '');
  return normalized ? `safeguard:${normalized}` : null;
}

async function getSafeguardSession(hostname) {
  const key = sessionKey(hostname);
  if (!key) return null;
  const stored = await session.get([key]);
  const value = stored[key];
  if (!value || Number(value.expiresAt) <= Date.now()) {
    await session.remove([key]);
    return null;
  }
  return value;
}

async function setSafeguardSession(payload) {
  const key = sessionKey(payload?.hostname);
  const mode = String(payload?.mode || '');
  const expiresAt = Number(payload?.expiresAt || 0);
  if (!key || !['translate', 'translated', 'study'].includes(mode) || expiresAt <= Date.now()) throw new Error('Invalid SafeGuard session');
  const value = { mode, expiresAt: Math.min(expiresAt, Date.now() + 4 * 60 * 60 * 1000) };
  await session.set({ [key]: value });
  return value;
}

async function recordActivity(payload) {
  const prefs = await preferences();
  if (!prefs.enabled || (payload.category === 'AI 助手' && !prefs.countAI)) return;
  const idleState = await chrome.idle.queryState(Math.max(30, Number(prefs.idleSeconds || 60)));
  if (idleState !== 'active') return;
  const stored = await local.get(['activity']);
  const activity = stored.activity || {};
  const key = `${day()}|${payload.hostname}`;
  const current = activity[key] || { activityDate: day(), resourceKey: payload.hostname, hostname: payload.hostname, category: payload.category, activeSeconds: 0, visits: 0 };
  current.activeSeconds = Math.min(86400, current.activeSeconds + Math.max(0, Number(payload.seconds || 0)));
  current.visits = Math.min(10000, current.visits + Math.max(0, Number(payload.visits || 0)));
  activity[key] = current;
  const cutoff = new Date(); cutoff.setDate(cutoff.getDate() - prefs.retentionDays);
  for (const [activityKey, item] of Object.entries(activity)) if (item.activityDate < cutoff.toLocaleDateString('en-CA')) delete activity[activityKey];
  await local.set({ activity });
}

// Cloud portal API removed: JackYun Companion v2.0.0 operates purely locally with JackYun Desktop.

async function betaAiLog(type, details = {}) {
  const stored = await local.get(['betaAiLogs']);
  const logs = Array.isArray(stored.betaAiLogs) ? stored.betaAiLogs : [];
  logs.push({ at: new Date().toISOString(), type, ...details });
  await local.set({ betaAiLogs: logs.slice(-100) });
}

async function waitForTab(tabId, payload = null, portalTabId = null) {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const tab = await chrome.tabs.get(tabId);
    if (tab.status === 'complete') return;
    if (payload && attempt > 0 && attempt % 8 === 0) await notifyAiStatus(portalTabId, payload, 'opening', `AI 网页仍在加载（${Math.round(attempt / 4)} 秒）…`);
    await delay(250);
  }
  throw new Error('AI 网页加载超时');
}

function isConversationUrl(provider, rawUrl) {
  try {
    const url = new URL(providerConversationUrl(provider, rawUrl));
    const patterns = {
      chatgpt: /^\/c\/[\w-]+/, deepseek: /^\/a\/chat\/s\/[\w-]+/, claude: /^\/chat\/[\w-]+/,
      gemini: /^\/app\/[\w-]+/, qwen: /^\/(?:c|chat)\/[\w-]+/, perplexity: /^\/search\/[\w-]+/,
    };
    return patterns[provider]?.test(url.pathname) === true;
  } catch { return false; }
}

function providerConversationUrl(provider, rawUrl) {
  const base = AI_PROVIDER_URLS[provider];
  if (!base) throw new Error('不支持的 AI 提供方');
  if (!String(rawUrl || '').trim()) throw new Error('请先选择要继续的对话');
  const expected = new URL(base);
  const candidate = new URL(String(rawUrl || ''), expected);
  if (candidate.protocol !== 'https:' || candidate.origin !== expected.origin) throw new Error('所选对话链接不属于当前 AI 提供方');
  return candidate.href;
}

async function listAiConversations(provider) {
  const base = AI_PROVIDER_URLS[String(provider || '')];
  if (!base) return { conversations: [], providerOpen: false };
  const target = new URL(base);
  const tabs = await chrome.tabs.query({ url: `${target.origin}/*` });
  const conversations = tabs
    .filter((tab) => tab.id && tab.url && isConversationUrl(provider, tab.url))
    .sort((left, right) => Number(right.lastAccessed || 0) - Number(left.lastAccessed || 0))
    .map((tab) => ({ title: String(tab.title || `${target.hostname} 对话`).slice(0, 160), url: providerConversationUrl(provider, tab.url), active: Boolean(tab.active) }));
  return { conversations, providerOpen: tabs.length > 0 };
}

async function jackYunConversationUrl(provider) {
  const stored = await local.get(['browserAiJackYunConversations']);
  const conversations = stored.browserAiJackYunConversations && typeof stored.browserAiJackYunConversations === 'object' ? stored.browserAiJackYunConversations : {};
  const url = String(conversations[provider] || '');
  return isConversationUrl(provider, url) ? providerConversationUrl(provider, url) : '';
}

async function rememberJackYunConversation(provider, tabId) {
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (tab?.url && isConversationUrl(provider, tab.url)) {
      const stored = await local.get(['browserAiJackYunConversations']);
      const conversations = stored.browserAiJackYunConversations && typeof stored.browserAiJackYunConversations === 'object' ? stored.browserAiJackYunConversations : {};
      await local.set({ browserAiJackYunConversations: { ...conversations, [provider]: providerConversationUrl(provider, tab.url) } });
      return;
    }
    await delay(250);
  }
}

async function ensureAiPageReady(tabId, payload = null, portalTabId = null) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const current = await chrome.tabs.sendMessage(tabId, { type: 'AI_PAGE_STATUS' }).catch(() => null);
    if (current?.ok) return;
    await delay(250);
  }
  if (payload) await notifyAiStatus(portalTabId, payload, 'opening', '正在重新加载旧标签页以连接最新版 Companion…');
  await chrome.tabs.reload(tabId);
  await waitForTab(tabId, payload, portalTabId);
  const retry = await chrome.tabs.sendMessage(tabId, { type: 'AI_PAGE_STATUS' }).catch(() => null);
  if (!retry?.ok) throw new Error('AI 网页未连接到 Companion，请在扩展管理页重新加载最新版后重试');
}

async function listAiModels(provider) {
  const base = AI_PROVIDER_URLS[String(provider || '')];
  if (!base) return [];
  const target = new URL(base);
  const tabs = await chrome.tabs.query({ url: `${target.origin}/*` });
  let tab = [...tabs].sort((left, right) => Number(right.lastAccessed || 0) - Number(left.lastAccessed || 0))[0];
  if (!tab) tab = await chrome.tabs.create({ url: target.href, active: true });
  if (!tab?.id) throw new Error('无法打开 AI 网页来读取模型');
  await waitForTab(tab.id);
  await ensureAiPageReady(tab.id);
  const response = await chrome.tabs.sendMessage(tab.id, { type: 'AI_LIST_MODELS' });
  if (!response?.ok) throw new Error(response?.error || '未能读取当前账号的模型');
  return Array.isArray(response.models) ? response.models : [];
}

async function notifyAiStatus(portalTabId, payload, stage, detail, extra = {}) {
  const stored = await local.get(['currentAiAutomation']);
  const previous = stored.currentAiAutomation?.requestId === payload.requestId ? stored.currentAiAutomation : null;
  const current = {
    requestId: String(payload.requestId || ''), provider: String(payload.provider || ''), stage, detail,
    error: String(extra.error || ''), startedAt: previous?.startedAt || Date.now(), updatedAt: Date.now(),
  };
  await local.set({ currentAiAutomation: current });
  const aiTabId = Number(payload?.aiTabId || 0);
  if (aiTabId > 0) {
    await chrome.tabs.sendMessage(aiTabId, {
      type: 'AI_AUTOMATION_STATUS', requestId: current.requestId, provider: current.provider,
      stage, startedAt: current.startedAt,
    }).catch(() => {});
  }
  if (portalTabId) await chrome.tabs.sendMessage(portalTabId, { type: 'AI_AUTOMATION_STATUS', requestId: payload.requestId, stage, detail, ...extra }).catch(() => {});
  if (payload?.desktopRelay && payload?.requestId) {
    void postWebAiRelayProgress(payload.requestId, stage, detail, extra);
  }
}

async function waitForAiReply(tabId, baselineCount, baselineText, payload, portalTabId) {
  let previous = '';
  let stablePolls = 0;
  let lastStreamPushAt = 0;
  const preserveStructured = expectsStructuredAiResponse(payload.prompt);
  // Poll every 350ms for real-time live streaming into JackYun Desktop (~105s max)
  for (let attempt = 0; attempt < 600; attempt += 1) {
    await delay(350);
    const state = await chrome.tabs.sendMessage(tabId, { type: 'AI_READ_RESPONSE', provider: payload.provider }).catch(() => null);
    if (!state?.ok) {
      if (attempt % 12 === 11) await notifyAiStatus(portalTabId, payload, 'waiting', `已等待 ${Math.round((attempt + 1) * 0.35)} 秒，正在重新连接 AI 页面…`);
      continue;
    }
    const text = selectAiResponseText(state, preserveStructured);
    const hasNewResponse = hasNewAiResponse(state, baselineCount, baselineText);
    if (!hasNewResponse) {
      if (attempt % 12 === 11) await notifyAiStatus(portalTabId, payload, 'waiting', `已等待 ${Math.round((attempt + 1) * 0.35)} 秒，等待模型开始输出…`);
      continue;
    }
    const changed = text !== previous;
    stablePolls = !changed && !state.busy ? stablePolls + 1 : 0;
    previous = text;
    // Push live partial reply every time text grows (throttled to ~300ms) for true word-by-word streaming
    const now = Date.now();
    if (text && (changed || now - lastStreamPushAt >= 1200)) {
      lastStreamPushAt = now;
      await notifyAiStatus(
        portalTabId,
        payload,
        'receiving',
        `流式接收中（${text.length} 字）…`,
        { reply: text },
      );
    }
    if (stablePolls >= 4) return text;
  }
  throw new Error('等待 AI 回复超时，请在手动模式中粘贴回复');
}

async function sendPromptToAiWebsite(payload, portalTabId) {
  const provider = String(payload?.provider || '');
  const prompt = String(payload?.prompt || '');
  if (!AI_PROVIDER_URLS[provider] || !prompt || prompt.length > 500000) throw new Error('无效的 AI Prompt 请求');
  const target = new URL(AI_PROVIDER_URLS[provider]);
  const matches = await chrome.tabs.query({ url: `${target.origin}/*` });
  await notifyAiStatus(portalTabId, payload, 'opening', matches.length ? 'AI 网站已打开，正在连接…' : '首次启动：正在打开 AI 网站，登录和页面加载可能需要更久…');
  const conversationMode = ['recent', 'selected', 'jackyun'].includes(payload?.conversationMode) ? payload.conversationMode : 'new';
  let destination = target.href;
  let tab = null;
  let continuesConversation = false;
  if (conversationMode === 'jackyun') {
    const savedUrl = await jackYunConversationUrl(provider);
    if (savedUrl) {
      destination = savedUrl;
      tab = matches.find((item) => item.url === destination) || null;
      continuesConversation = true;
    }
  } else if (conversationMode === 'selected') {
    destination = providerConversationUrl(provider, payload?.conversationUrl);
    if (!isConversationUrl(provider, destination)) {
      destination = target.href;
    } else {
      tab = matches.find((item) => item.url && providerConversationUrl(provider, item.url) === destination) || null;
      if (!tab && matches.length > 0) {
        tab = [...matches].sort((a, b) => Number(b.lastAccessed || 0) - Number(a.lastAccessed || 0))[0];
        if (tab?.id) await chrome.tabs.update(tab.id, { url: destination, active: true });
      }
      continuesConversation = true;
    }
  } else if (conversationMode === 'new') {
    // Reuse an existing blank new-chat tab on this provider if available, otherwise navigate or open fresh
    const blankTab = matches.find((item) => item.url && !isConversationUrl(provider, item.url)) || null;
    if (blankTab?.id) {
      tab = blankTab;
      await chrome.tabs.update(tab.id, { url: target.href, active: true });
    } else if (matches.length > 0) {
      tab = [...matches].sort((a, b) => Number(b.lastAccessed || 0) - Number(a.lastAccessed || 0))[0];
      if (tab?.id) await chrome.tabs.update(tab.id, { url: target.href, active: true });
    }
  } else if (conversationMode === 'recent') {
    tab = [...matches].filter((item) => item.url && isConversationUrl(provider, item.url)).sort((left, right) => Number(right.lastAccessed || 0) - Number(left.lastAccessed || 0))[0] || null;
    if (tab?.url) { destination = providerConversationUrl(provider, tab.url); continuesConversation = true; }
    else await notifyAiStatus(portalTabId, payload, 'opening', '没有找到已打开的真实对话，将改为新建对话…');
  }
  tab = tab || await chrome.tabs.create({ url: destination, active: true });
  if (!tab.id) throw new Error('无法打开 AI 网页');
  payload.aiTabId = tab.id;
  await chrome.tabs.update(tab.id, { active: true });
  await delay(150);
  await waitForTab(tab.id, payload, portalTabId);
  await ensureAiPageReady(tab.id, payload, portalTabId);
  await notifyAiStatus(portalTabId, payload, 'opening', 'AI 网站已连接，正在准备自动处理…');
  if (String(payload?.model || '').trim()) {
    await notifyAiStatus(portalTabId, payload, 'filling', `正在切换到模型“${String(payload.model).slice(0, 80)}”…`);
    const switched = await chrome.tabs.sendMessage(tab.id, { type: 'AI_SELECT_MODEL', model: String(payload.model) }).catch((err) => ({ ok: false, error: err?.message }));
    if (!switched?.ok) {
      await notifyAiStatus(portalTabId, payload, 'filling', `未匹配到子模型“${String(payload.model).slice(0, 40)}”，将使用当前网页默认模型继续…`);
    }
  }
  if (String(payload?.thinkingEffort || '').trim()) {
    await chrome.tabs.sendMessage(tab.id, { type: 'AI_SELECT_THINKING', effort: String(payload.thinkingEffort) }).catch(() => {});
  }
  await notifyAiStatus(portalTabId, payload, 'filling', continuesConversation ? `已进入对话“${String(tab.title || provider).slice(0, 60)}”，正在继续上下文…` : '新对话已打开，正在填写消息…');
  let lastError = null;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      const response = await chrome.tabs.sendMessage(tab.id, { type: 'AI_FILL_PROMPT', prompt, provider, submit: true });
      if (response?.ok) {
        if (conversationMode === 'jackyun' && !continuesConversation) await rememberJackYunConversation(provider, tab.id);
        await betaAiLog('prompt_submitted', { provider, conversationMode, requestId: payload.requestId, tabId: tab.id });
        await notifyAiStatus(portalTabId, payload, 'waiting', '消息已发送，正在等待 AI 完成回复…');
        const reply = await waitForAiReply(tab.id, response.baselineCount, response.baselineText, payload, portalTabId);
        let finalConversationUrl = '';
        try {
          const finalTab = await chrome.tabs.get(tab.id);
          if (finalTab?.url && isConversationUrl(provider, finalTab.url)) {
            finalConversationUrl = providerConversationUrl(provider, finalTab.url);
          }
        } catch {}
        await betaAiLog('reply_received', { provider, requestId: payload.requestId, tabId: tab.id, replyLength: reply.length, conversationUrl: finalConversationUrl });
        await notifyAiStatus(portalTabId, payload, 'complete', '回复已完整收到，正在返回 JackYun Desktop…', { reply, conversationUrl: finalConversationUrl });
        if (portalTabId) await chrome.tabs.update(portalTabId, { active: true }).catch(() => {});
        return { tabId: tab.id, provider, reply, conversationUrl: finalConversationUrl };
      }
      lastError = new Error(response?.error || 'AI 输入框尚未就绪');
    } catch (error) { lastError = error; }
    await delay(750);
  }
  await betaAiLog('prompt_failed', { provider, requestId: payload.requestId, error: lastError?.message || String(lastError) });
  throw lastError || new Error('无法填写 AI 网页');
}

let seiueSyncQueue = Promise.resolve();
let autoRenewInFlight = false;
let autoRenewTempTabId = null;
let autoRenewTempTimer = null;

function publicSeiueBridge(state) {
  if (!state) return null;
  const { lastSyncOk, lastSyncAt, lastCapturedAt, lastError, lessonsCount } = state;
  return { lastSyncOk: Boolean(lastSyncOk), lastSyncAt: Number(lastSyncAt) || 0,
    lastCapturedAt: Number(lastCapturedAt) || 0, lastError: String(lastError || ''),
    lessonsCount: Number(lessonsCount) || 0 };
}

function cleanupAutoRenewTempTab() {
  if (autoRenewTempTimer) { clearTimeout(autoRenewTempTimer); autoRenewTempTimer = null; }
  if (autoRenewTempTabId !== null) {
    const tabId = autoRenewTempTabId;
    autoRenewTempTabId = null;
    chrome.tabs.remove(tabId).catch(() => {});
  }
}

async function triggerSeiueAutoRenew(schoolSite = 'https://chalk-c3.seiue.com/', force = false) {
  if (autoRenewInFlight) return { triggered: false, reason: 'in_flight' };
  const stored = await local.get(['lastAutoRenewAttemptAt']);
  if (!force && Date.now() - Number(stored.lastAutoRenewAttemptAt || 0) < 180000) {
    return { triggered: false, reason: 'cooldown' };
  }
  autoRenewInFlight = true;
  await local.set({ lastAutoRenewAttemptAt: Date.now() });
  try {
    const targetUrl = /^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)*\.seiue\.com\//i.test(String(schoolSite || ''))
      ? String(schoolSite)
      : 'https://chalk-c3.seiue.com/';
    const existingTabs = await chrome.tabs.query({ url: 'https://*.seiue.com/*' });
    const reusable = existingTabs.find((t) => t.id && !t.url?.includes('passport.seiue.com'));
    if (reusable?.id) {
      await chrome.tabs.reload(reusable.id);
      return { triggered: true, mode: 'reloaded', tabId: reusable.id };
    }
    const created = await chrome.tabs.create({ url: targetUrl, active: false });
    if (created?.id) {
      autoRenewTempTabId = created.id;
      autoRenewTempTimer = setTimeout(cleanupAutoRenewTempTab, 35000);
      return { triggered: true, mode: 'background_tab', tabId: created.id };
    }
    return { triggered: false, reason: 'tab_create_failed' };
  } finally {
    setTimeout(() => { autoRenewInFlight = false; }, 12000);
  }
}

async function fetchDesktopOverview() {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const res = await fetch(`${DESKTOP_LOCAL_BASE}/companion/overview`, {
        method: 'GET',
        headers: { 'X-JackYun-Companion': VERSION },
        cache: 'no-store',
        signal: AbortSignal.timeout(3500),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.ok) return data;
    } catch {
      if (attempt === 0) {
        const prev = DESKTOP_LOCAL_BASE;
        const found = await discoverDesktopLocalBase(true);
        if (found !== prev) continue;
      }
    }
    break;
  }
  return null;
}

async function syncActivityToDesktop() {
  try {
    const stored = await local.get(['activity']);
    const todayRows = Object.values(stored.activity || {}).filter((item) => item.activityDate === day());
    const todaySeconds = todayRows.reduce((sum, item) => sum + Number(item.activeSeconds || 0), 0);
    const topSites = todayRows
      .sort((a, b) => Number(b.activeSeconds || 0) - Number(a.activeSeconds || 0))
      .slice(0, 10)
      .map((s) => ({ hostname: s.hostname, category: s.category, activeSeconds: s.activeSeconds }));
    await fetch(`${DESKTOP_LOCAL_BASE}/companion/activity-sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-JackYun-Companion': VERSION },
      body: JSON.stringify({ date: day(), todaySeconds, topSites }),
      signal: AbortSignal.timeout(3500),
    });
  } catch {}
}

async function openDesktopApp(payload = {}) {
  const res = await fetch(`${DESKTOP_LOCAL_BASE}/companion/open-app`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-JackYun-Companion': VERSION },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(4000),
  }).catch(() => null);
  if (!res) throw new Error('未检测到运行中的 JackYun Desktop，请先启动桌面端应用');
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok) throw new Error(data?.error || '打开 JackYun Desktop 失败');
  return data;
}

async function captureTabSelection(tabId) {
  if (!Number.isInteger(tabId) || !chrome.scripting?.executeScript) return { selection: '', excerpt: '' };
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        const selection = String(window.getSelection?.()?.toString() || '').trim().slice(0, 6000);
        const desc = document.querySelector('meta[name="description"]')?.getAttribute('content') || '';
        return { selection, excerpt: String(desc).trim().slice(0, 500) };
      },
    });
    const first = results?.[0]?.result;
    return { selection: String(first?.selection || ''), excerpt: String(first?.excerpt || '') };
  } catch {
    return { selection: '', excerpt: '' };
  }
}

async function clipPageToDesktop(payload = {}) {
  const pageUrl = String(payload.url || '').trim();
  const title = String(payload.title || pageUrl).trim();
  const selection = String(payload.selection || '').trim();
  if (!/^https?:\/\//i.test(pageUrl)) throw new Error('当前页面不支持剪藏');
  const localItem = await saveLearningQueueItem({ url: pageUrl, title });
  try {
    const res = await fetch(`${DESKTOP_LOCAL_BASE}/companion/clip`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-JackYun-Companion': VERSION },
      body: JSON.stringify({ url: pageUrl, title, selection }),
      signal: AbortSignal.timeout(4000),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.ok) return { clippedToDesktop: true, note: data.note, localItem };
    throw new Error(data?.error || `HTTP ${res.status}`);
  } catch (err) {
    return {
      clippedToDesktop: false,
      localItem,
      fallbackReason: err instanceof Error ? err.message : '桌面端未启动，已保存到扩展本地列表',
    };
  }
}

async function askDesktopAiAboutPage({ tabId, url, title, selection } = {}) {
  let finalSelection = String(selection || '').trim();
  let excerpt = '';
  if (!finalSelection && Number.isInteger(tabId)) {
    const captured = await captureTabSelection(tabId);
    finalSelection = captured.selection;
    excerpt = captured.excerpt;
  }
  const contextParts = [
    title ? `网页标题：${title}` : '',
    url ? `网页链接：${url}` : '',
    finalSelection ? `选中内容：\n${finalSelection.slice(0, 1800)}` : (excerpt ? `页面摘要：${excerpt}` : ''),
  ].filter(Boolean);
  const prompt = finalSelection
    ? '请帮我讲解并提炼上面这段网页选中内容的核心要点：'
    : '请结合这个网页的主题帮我梳理核心知识点与学习建议：';
  return openDesktopApp({
    mode: 'float',
    preset: 'ai-quick',
    prompt,
    context: contextParts.join('\n\n'),
  });
}

async function launchDesktopSoftware(id, args = []) {
  const softwareId = String(id || '').trim();
  if (!softwareId) throw new Error('未指定桌面软件 ID');
  const res = await fetch(`${DESKTOP_LOCAL_BASE}/packages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-JackYun-Companion': VERSION },
    body: JSON.stringify({ action: 'native-control', id: softwareId, op: 'launch', args: Array.isArray(args) ? args : [] }),
    signal: AbortSignal.timeout(6000),
  }).catch(() => null);
  if (!res) throw new Error('未检测到运行中的 JackYun Desktop，请先启动桌面端应用');
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.ok === false) throw new Error(data?.error || '启动桌面原生软件失败');
  return data;
}

async function openOrFocusAiProvider(provider) {
  const key = String(provider || '').trim().toLowerCase();
  const base = AI_PROVIDER_URLS[key];
  if (!base) throw new Error('不支持的 AI 提供方');
  const target = new URL(base);
  const matches = await chrome.tabs.query({ url: `${target.origin}/*` });
  if (matches.length > 0) {
    const tab = [...matches].sort((a, b) => Number(b.lastAccessed || 0) - Number(a.lastAccessed || 0))[0];
    if (tab?.id) {
      await chrome.tabs.update(tab.id, { active: true });
      if (Number.isInteger(tab.windowId)) await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
      return { provider: key, action: 'focused', tabId: tab.id };
    }
  }
  const created = await chrome.tabs.create({ url: target.href, active: true });
  return { provider: key, action: 'opened', tabId: created?.id || null };
}

async function askDesktopAiCustom({ tabId, url, title, selection, prompt, mode } = {}) {
  let finalSelection = String(selection || '').trim();
  let excerpt = '';
  if (!finalSelection && Number.isInteger(tabId)) {
    const captured = await captureTabSelection(tabId);
    finalSelection = captured.selection;
    excerpt = captured.excerpt;
  }
  const contextParts = [
    title ? `网页标题：${title}` : '',
    url ? `网页链接：${url}` : '',
    finalSelection ? `选中内容：\n${finalSelection.slice(0, 2200)}` : (excerpt ? `页面摘要：${excerpt}` : ''),
  ].filter(Boolean);
  let finalPrompt = String(prompt || '').trim();
  if (!finalPrompt) {
    if (mode === 'translate') {
      finalPrompt = '请将上面这段内容精译为地道自然的中文，并在末尾列出 3–5 个关键学术/专业术语对照：';
    } else if (mode === 'cue-card') {
      finalPrompt = '请将上面内容提炼为 1–3 张高价值 CUE 复习/错题卡（每张包含：核心考点、标准思路、易错点提示）：';
    } else {
      finalPrompt = '请结合上面的网页上下文回答我的问题：';
    }
  }
  return openDesktopApp({
    mode: 'float',
    preset: 'ai-quick',
    prompt: finalPrompt,
    context: contextParts.join('\n\n'),
  });
}

async function syncDesktopBridge({ allowAutoRenew = true, forceRenew = false } = {}) {
  try {
    const [res, overview] = await Promise.all([
      fetch(`${DESKTOP_LOCAL_BASE}/seiue/bridge-status?source=companion`, {
        method: 'GET',
        headers: { 'X-JackYun-Companion': VERSION },
        cache: 'no-store',
        signal: AbortSignal.timeout(4000),
      }),
      fetchDesktopOverview(),
    ]);
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) throw new Error(data?.error || `HTTP ${res.status}`);
    const desktopStatus = {
      online: true,
      checkedAt: Date.now(),
      connected: Boolean(data.connected),
      expiresInMinutes: data.expiresInMinutes ?? null,
      needsRenew: Boolean(data.needsRenew),
      renewReason: String(data.renewReason || 'ok'),
      schoolSite: String(data.schoolSite || 'https://chalk-c3.seiue.com/'),
      todayLessonCount: Number(data.todayLessonCount || 0),
    };
    const desktopFocus = data.focus && typeof data.focus === 'object'
      ? { ...data.focus, syncedAt: Date.now() }
      : { active: false, source: 'idle', label: '', strict: false, remainingSec: null, blockedRules: [], allowedRules: [], syncedAt: Date.now() };
    const desktopOverview = overview
      ? {
          version: overview.version || '',
          timetable: overview.timetable || null,
          notesCount: Number(overview.notesCount || 0),
          localAi: overview.localAi || { online: false, servers: [], activeModel: '' },
          checkedAt: overview.checkedAt || Date.now(),
        }
      : null;
    await local.set({ desktopStatus, desktopFocus, ...(desktopOverview ? { desktopOverview } : {}), lastSyncAt: Date.now(), lastSyncError: '' });
    void syncActivityToDesktop();
    void pullWebAiJobsFromDesktop();
    const { seiueBridge } = await local.get(['seiueBridge']);
    if (seiueBridge?.pendingBundle && !seiueBridge.lastSyncOk) {
      await pushSeiueBundleToDesktop(seiueBridge.pendingBundle, false).catch(() => {});
    }
    if ((allowAutoRenew && desktopStatus.needsRenew) || forceRenew) {
      await triggerSeiueAutoRenew(desktopStatus.schoolSite, forceRenew).catch(() => {});
    }
    return { ok: true, desktopStatus, desktopFocus, desktopOverview };
  } catch (err) {
    const offlineStatus = { online: false, checkedAt: Date.now(), error: err instanceof Error ? err.message : 'JackYun Desktop 未运行' };
    await local.set({
      desktopStatus: offlineStatus,
      desktopFocus: { active: false, source: 'idle', label: '', strict: false, remainingSec: null, blockedRules: [], allowedRules: [], syncedAt: Date.now() },
      lastSyncError: offlineStatus.error,
    });
    return { ok: false, desktopStatus: offlineStatus };
  }
}

async function syncNow() {
  return syncDesktopBridge({ allowAutoRenew: true, forceRenew: false });
}

async function getStatus() {
  const [stored, device, prefs] = await Promise.all([local.get(['activity', 'lastSyncAt', 'lastSyncError', 'focus', 'currentAiAutomation', 'desktopStatus', 'desktopFocus']), getDevice(), preferences()]);
  const todayRows = Object.values(stored.activity || {}).filter((item) => item.activityDate === day());
  return { signedIn: true, device, preferences: prefs, todaySeconds: todayRows.reduce((sum, item) => sum + Number(item.activeSeconds || 0), 0), sites: todayRows.sort((a, b) => b.activeSeconds - a.activeSeconds), lastSyncAt: stored.lastSyncAt || 0, lastSyncError: stored.lastSyncError || '', focus: stored.focus || null, desktopStatus: stored.desktopStatus || null, desktopFocus: stored.desktopFocus || null, automation: { available: true, version: VERSION, providers: Object.keys(AI_PROVIDER_URLS), current: stored.currentAiAutomation || null } };
}

function pushSeiueBundleToDesktop(bundle, force = false) {
  const run = seiueSyncQueue.then(async () => {
    if (!bundle || bundle.version !== 1 || bundle.role !== 'student' ||
        typeof bundle.token !== 'string' || bundle.token.length < 16 || bundle.token.length > 4000 ||
        !/^[A-Za-z0-9_-]{1,200}$/.test(bundle.reflectionId || '') ||
        !/^[A-Za-z0-9_-]{1,200}$/.test(bundle.schoolId || '')) {
      throw new Error('SEIUE 连接包字段不完整');
    }
    let school;
    try { school = new URL(bundle.schoolSite); } catch { throw new Error('SEIUE 学校地址无效'); }
    if (school.protocol !== 'https:' || !/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.seiue\.com$/i.test(school.hostname) ||
        ['api.seiue.com', 'passport.seiue.com'].includes(school.hostname.toLowerCase())) {
      throw new Error('SEIUE 学校地址无效');
    }
    const signature = base64url(await sha256(JSON.stringify([bundle.token, bundle.reflectionId, bundle.schoolId, school.origin])));
    const stored = await local.get(['seiueBridge']);
    const prev = stored.seiueBridge || {};
    if (!force && prev.lastSyncOk && prev.lastSignature === signature && Date.now() - Number(prev.lastSyncAt || 0) < 600000) {
      cleanupAutoRenewTempTab();
      return { ...publicSeiueBridge(prev), synced: true, skippedDuplicate: true, syncedLessons: Number(prev.lessonsCount || 0) };
    }
    const base = { ...prev, lastSignature: signature, lastCapturedAt: Date.now(), pendingBundle: bundle };
    await local.set({ seiueBridge: base });
    try {
      const res = await fetch(`${DESKTOP_LOCAL_BASE}/seiue/bridge-sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-JackYun-Companion': VERSION },
        body: JSON.stringify({ helperBundle: bundle }),
        signal: AbortSignal.timeout(30000),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) throw new Error(typeof data?.error === 'string' ? data.error : `HTTP ${res.status}`);
      const next = { ...base, lastSyncOk: true, lastSyncAt: Date.now(), lastError: '', lessonsCount: Number(data.result?.syncedLessons || 0) };
      await local.set({ seiueBridge: next });
      cleanupAutoRenewTempTab();
      await syncDesktopBridge({ allowAutoRenew: false }).catch(() => {});
      return { ...publicSeiueBridge(next), synced: true, skippedDuplicate: false, syncedLessons: next.lessonsCount };
    } catch (err) {
      const failed = { ...base, lastSyncOk: false, lastError: err instanceof Error ? err.message : '未检测到运行中的 JackYun Desktop' };
      await local.set({ seiueBridge: failed });
      return { ...publicSeiueBridge(failed), synced: false, skippedDuplicate: false, syncedLessons: 0 };
    }
  });
  seiueSyncQueue = run.catch(() => {});
  return run;
}

function isSeiueCaptureSender(sender) {
  try {
    const url = new URL(sender.url || '');
    return sender.id === chrome.runtime.id && Boolean(sender.tab) && url.protocol === 'https:' &&
      /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.seiue\.com$/i.test(url.hostname) &&
      !['api.seiue.com', 'passport.seiue.com'].includes(url.hostname.toLowerCase());
  } catch { return false; }
}

function isExtensionPageSender(sender) {
  try {
    return sender.id === chrome.runtime.id && !sender.tab && String(sender.url || '').startsWith(`chrome-extension://${chrome.runtime.id}/`);
  } catch { return false; }
}

async function getPopupBootstrap() {
  await syncDesktopBridge({ allowAutoRenew: false }).catch(() => {});
  const [stored, [currentTab]] = await Promise.all([
    local.get(['activity', 'lastSyncAt', 'lastSyncError', 'focus', 'currentAiAutomation', 'device', 'preferences', 'safeguard', 'tools', 'adblock', 'betaAiLogs', 'seiueBridge', 'desktopStatus', 'desktopFocus', 'desktopOverview']),
    chrome.tabs.query({ active: true, currentWindow: true }),
  ]);
  const previousDevice = stored.device && typeof stored.device === 'object' ? stored.device : {};
  const device = buildDevice(previousDevice);
  if (JSON.stringify(device) !== JSON.stringify(previousDevice)) await local.set({ device });
  const prefs = { ...DEFAULT_PREFERENCES, ...(stored.preferences || {}) };
  const todayRows = Object.values(stored.activity || {}).filter((item) => item.activityDate === day());
  const safeguardRaw = stored.safeguard && typeof stored.safeguard === 'object' ? stored.safeguard : {};
  return {
    status: {
      signedIn: true, device, preferences: prefs,
      todaySeconds: todayRows.reduce((sum, item) => sum + Number(item.activeSeconds || 0), 0),
      sites: todayRows.sort((a, b) => b.activeSeconds - a.activeSeconds),
      lastSyncAt: stored.lastSyncAt || 0, lastSyncError: stored.lastSyncError || '', focus: stored.focus || null,
      desktopStatus: stored.desktopStatus || null,
      desktopFocus: stored.desktopFocus || null,
      desktopOverview: stored.desktopOverview || null,
      automation: { available: true, version: VERSION, providers: Object.keys(AI_PROVIDER_URLS), current: stored.currentAiAutomation || null },
    },
    safeguard: {
      ...DEFAULT_SAFEGUARD, ...safeguardRaw,
      activeCategories: { ...DEFAULT_SAFEGUARD.activeCategories, ...(safeguardRaw.activeCategories || {}) },
      customSites: Array.isArray(safeguardRaw.customSites) ? safeguardRaw.customSites.slice(0, 1000) : [],
      customEducationHosts: normalizeHostList(safeguardRaw.customEducationHosts),
      customEntertainmentHosts: normalizeHostList(safeguardRaw.customEntertainmentHosts),
    },
    tools: { ...DEFAULT_TOOLS, ...(stored.tools || {}) },
    adblock: normalizeAdblockConfig({ ...DEFAULT_ADBLOCK, ...(stored.adblock || {}) }),
    adblockTempAllowlist: await getAdblockTempAllowlist(),
    betaAiLogs: Array.isArray(stored.betaAiLogs) ? stored.betaAiLogs : [],
    seiueBridge: publicSeiueBridge(stored.seiueBridge),
    desktopStatus: stored.desktopStatus || null,
    desktopFocus: stored.desktopFocus || null,
    desktopOverview: stored.desktopOverview || null,
    openAiProviders: await detectOpenAiProviders(),
    currentTab: currentTab || null,
  };
}

async function sendDesktopFocusAction(payload) {
  try {
    const res = await fetch(`${DESKTOP_LOCAL_BASE}/companion/focus-action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-JackYun-Companion': VERSION },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(4000),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.ok) return data;
  } catch { /* Desktop may be offline; local timer still runs. */ }
  return null;
}

async function startFocus(minutes) {
  const focus = { id: uuid(), minutes, startedAt: new Date().toISOString(), endsAt: Date.now() + minutes * 60000 };
  await local.set({ focus });
  chrome.alarms.create('focus-complete', { when: focus.endsAt });
  await sendDesktopFocusAction({ action: 'start', minutes, label: `Companion 专注 ${minutes} 分钟` });
  await syncDesktopBridge({ allowAutoRenew: false }).catch(() => {});
  return focus;
}

async function stopFocus() {
  await local.set({ focus: null });
  chrome.alarms.clear('focus-complete');
  await sendDesktopFocusAction({ action: 'stop' });
  await syncDesktopBridge({ allowAutoRenew: false }).catch(() => {});
  return true;
}

async function importLiteData(payload) {
  if (!payload || typeof payload !== 'object' || !payload.daily || typeof payload.daily !== 'object') throw new Error('不是有效的 Companion Lite 备份');
  const stored = await local.get(['activity']);
  const activity = stored.activity || {};
  let imported = 0;
  for (const [activityDate, record] of Object.entries(payload.daily).slice(-365)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(activityDate) || !record?.sites || typeof record.sites !== 'object') continue;
    for (const [rawHost, rawSeconds] of Object.entries(record.sites).slice(0, 200)) {
      const hostname = String(rawHost).trim().toLowerCase().replace(/^www\./, '');
      const seconds = Math.min(86400, Math.max(0, Math.round(Number(rawSeconds) || 0)));
      if (!hostname || !seconds) continue;
      const key = `${activityDate}|${hostname}`;
      const current = activity[key] || { activityDate, resourceKey: hostname, hostname, category: '其他学习', activeSeconds: 0, visits: 0 };
      current.activeSeconds = Math.max(Number(current.activeSeconds || 0), seconds);
      activity[key] = current;
      imported += 1;
    }
  }
  const currentPreferences = await preferences();
  const liteSettings = payload.settings && typeof payload.settings === 'object' ? payload.settings : {};
  const nextPreferences = {
    ...currentPreferences,
    enabled: liteSettings.enabled !== false,
    countAI: liteSettings.countAI !== false,
    goalMinutes: Math.min(1440, Math.max(10, Math.round(Number(liteSettings.goalMinutes) || currentPreferences.goalMinutes))),
    idleSeconds: [30, 60, 120, 300].includes(Number(liteSettings.idleSeconds)) ? Number(liteSettings.idleSeconds) : currentPreferences.idleSeconds,
  };
  await local.set({ activity, preferences: nextPreferences, liteImportedAt: Date.now() });
  return { imported };
}

function setupContextMenus() {
  if (!chrome.contextMenus?.removeAll) return;
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: 'jy-ask-ai',
      title: '用 JackYun Desktop 悬浮 AI 讲解',
      contexts: ['selection', 'page'],
    });
    chrome.contextMenus.create({
      id: 'jy-translate-ai',
      title: '用悬浮 AI 精译选中内容',
      contexts: ['selection'],
    });
    chrome.contextMenus.create({
      id: 'jy-cue-card-ai',
      title: '用悬浮 AI 提炼为 CUE 错题卡',
      contexts: ['selection', 'page'],
    });
    chrome.contextMenus.create({
      id: 'jy-clip-note',
      title: '剪藏到 JackYun Desktop 笔记库',
      contexts: ['selection', 'page'],
    });
    chrome.contextMenus.create({
      id: 'jy-launch-scanner',
      title: '启动 JackYun Scanner',
      contexts: ['page'],
    });
    chrome.contextMenus.create({
      id: 'jy-open-focus',
      title: '打开 JackYun Desktop 专注中心',
      contexts: ['page'],
    });
  });
}

if (chrome.contextMenus?.onClicked) {
  chrome.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId === 'jy-ask-ai') {
      void askDesktopAiAboutPage({
        tabId: tab?.id,
        url: info.pageUrl || tab?.url || '',
        title: tab?.title || '',
        selection: info.selectionText || '',
      }).catch(() => {});
    } else if (info.menuItemId === 'jy-translate-ai') {
      void askDesktopAiCustom({
        tabId: tab?.id,
        url: info.pageUrl || tab?.url || '',
        title: tab?.title || '',
        selection: info.selectionText || '',
        mode: 'translate',
      }).catch(() => {});
    } else if (info.menuItemId === 'jy-cue-card-ai') {
      void askDesktopAiCustom({
        tabId: tab?.id,
        url: info.pageUrl || tab?.url || '',
        title: tab?.title || '',
        selection: info.selectionText || '',
        mode: 'cue-card',
      }).catch(() => {});
    } else if (info.menuItemId === 'jy-clip-note') {
      void clipPageToDesktop({
        url: info.pageUrl || tab?.url || '',
        title: tab?.title || '',
        selection: info.selectionText || '',
      }).catch(() => {});
    } else if (info.menuItemId === 'jy-launch-scanner') {
      void launchDesktopSoftware('jackyun-scanner', ['--auto-upload']).catch(() => {});
    } else if (info.menuItemId === 'jy-open-focus') {
      void openDesktopApp({ mode: 'main', path: '/focus' }).catch(() => {});
    }
  });
}

chrome.runtime.onInstalled.addListener((details) => {
  chrome.alarms.create('desktop-heartbeat', { periodInMinutes: 1 });
  setupContextMenus();
  reinjectCompanionBridge().catch((error) => local.set({ bridgeInjectionError: error.message || String(error) }));
  getDevice().then(() => syncDesktopBridge({ allowAutoRenew: true })).catch(() => {});
  adblockConfig().then(async (config) => {
    const cleanedSubscribed = sanitizeSubscribedRules(config.subscribedRules);
    const sanitizedConfig = cleanedSubscribed !== config.subscribedRules
      ? { ...config, subscribedRules: cleanedSubscribed, subscribedCount: cleanedSubscribed ? cleanedSubscribed.split('\n').length : 0 }
      : config;
    await local.set({ adblock: sanitizedConfig });
    await applyAdblockRules(sanitizedConfig);
    if (details.reason === 'install') {
      await local.set({ onboardingSeen: false });
    }
  }).catch((error) => local.set({ adblockError: error.message || String(error) }));
});
chrome.runtime.onStartup.addListener(() => {
  chrome.alarms.create('desktop-heartbeat', { periodInMinutes: 1 });
  setupContextMenus();
  syncDesktopBridge({ allowAutoRenew: true }).catch(() => {});
  adblockConfig().then(async (config) => {
    const cleanedSubscribed = sanitizeSubscribedRules(config.subscribedRules);
    const next = cleanedSubscribed !== config.subscribedRules
      ? { ...config, subscribedRules: cleanedSubscribed, subscribedCount: cleanedSubscribed ? cleanedSubscribed.split('\n').length : 0 }
      : config;
    if (next !== config) await local.set({ adblock: next });
    await applyAdblockRules(next);
  }).catch((error) => local.set({ adblockError: error.message || String(error) }));
});
const INBOX_QUEUE_KEY = 'desktopInboxQueueV1';
const INBOX_PAIRING_KEY = 'desktopInboxPairingV1';
let inboxWork = Promise.resolve();
function withInboxLock(work) {
  const next = inboxWork.catch(() => {}).then(work);
  inboxWork = next;
  return next;
}
async function inboxStatus() {
  const stored = await local.get([INBOX_QUEUE_KEY, INBOX_PAIRING_KEY]);
  return { paired: Boolean(stored[INBOX_PAIRING_KEY]), items: (stored[INBOX_QUEUE_KEY] || []).map(({ id, title, status, error, receivedAt }) => ({ id, title, status, error, receivedAt })) };
}
async function syncInboxUnlocked() {
  const stored = await local.get([INBOX_QUEUE_KEY, INBOX_PAIRING_KEY]);
  const queue = stored[INBOX_QUEUE_KEY] || [];
  const key = stored[INBOX_PAIRING_KEY];
  if (!key) return inboxStatus();
  for (const item of queue) {
    if (item.status === 'sent') continue;
    try {
      const hello = await fetch(`${DESKTOP_LOCAL_BASE}/companion-inbox/hello`, { signal: AbortSignal.timeout(5000) });
      const info = await hello.json();
      if (!hello.ok || info.protocol !== 1 || !info.capabilities?.includes('clips')) throw new Error('桌面端版本不兼容，请更新');
      if (item.clip.image && !info.capabilities.includes('images')) throw new Error('桌面端暂不支持图片');
      const response = await fetch(`${DESKTOP_LOCAL_BASE}/companion-inbox/clips`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-JackYun-Pairing': key }, body: JSON.stringify(item.clip), signal: AbortSignal.timeout(15000) });
      if (response.status === 401) throw new Error('配对已失效，请重新输入配对码');
      if (!response.ok) throw new Error(`发送失败（HTTP ${response.status}）`);
      const result = await response.json();
      if (result.protocol !== 1 || result.id !== item.clip.id || !result.receivedAt) throw new Error('桌面端回执无效，内容保留在队列中');
      item.status = 'sent'; item.receivedAt = result.receivedAt; item.error = ''; delete item.clip;
    } catch (error) {
      item.status = 'queued'; item.error = error instanceof TypeError ? '桌面端未连接，稍后自动重试' : String(error.message || error);
      await local.set({ [INBOX_QUEUE_KEY]: queue });
      break;
    }
    await local.set({ [INBOX_QUEUE_KEY]: queue });
  }
  return inboxStatus();
}
function syncInbox() { return withInboxLock(syncInboxUnlocked); }
chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === 'desktop-heartbeat' || alarm.name === 'companion-sync') {
    await Promise.allSettled([syncDesktopBridge({ allowAutoRenew: true }), syncInbox()]);
  }
  if (alarm.name === 'focus-complete') {
    const stored = await local.get(['focus', 'pendingFocus']);
    if (!stored.focus) return;
    const completedAt = new Date().toISOString();
    const entry = { id: stored.focus.id, durationSeconds: stored.focus.minutes * 60, startedAt: stored.focus.startedAt, completedAt };
    await local.set({ focus: null, pendingFocus: [...(stored.pendingFocus || []), entry] });
    try {
      const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      if (tabs[0]?.id) await chrome.tabs.sendMessage(tabs[0].id, { type: 'FOCUS_COMPLETE_REMINDER', message: `已完成 ${stored.focus.minutes} 分钟专注。` });
    } catch { /* Ignore */ }
    await syncDesktopBridge({ allowAutoRenew: false }).catch(() => {});
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    if (typeof message?.type === 'string' && message.type.startsWith('INBOX_')) {
      if (!isExtensionPageSender(sender)) throw new Error('仅扩展页面可操作收件箱');
      if (message.type === 'INBOX_STATUS') return inboxStatus();
      if (message.type === 'INBOX_PAIR') {
        const key = String(message.key || '').trim().toLowerCase();
        if (!/^[a-f0-9]{48}$/i.test(key)) throw new Error('配对码应为 48 位十六进制字符');
        return withInboxLock(async () => { await local.set({ [INBOX_PAIRING_KEY]: key }); return syncInboxUnlocked(); });
      }
      if (message.type === 'INBOX_SYNC') return syncInbox();
      if (message.type === 'INBOX_CAPTURE') return withInboxLock(async () => {
        const clip = message.clip || {};
        const parsed = new URL(String(clip.url || ''));
        if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.href.length > 4096) throw new Error('仅支持保存 HTTP 或 HTTPS 网页');
        if (clip.image && (typeof clip.image.data !== 'string' || clip.image.data.length > 2796204 || !/^image\/(png|jpeg|webp|gif)$/.test(clip.image.type))) throw new Error('图片格式不支持或超过 2 MiB');
        const stored = await local.get([INBOX_QUEUE_KEY]);
        const queue = stored[INBOX_QUEUE_KEY] || [];
        const entry = { id: crypto.randomUUID(), url: parsed.href, title: String(clip.title || '').slice(0, 240), selection: String(clip.selection || '').slice(0, 16000), ...(clip.image ? { image: clip.image } : {}) };
        const newItem = { id: entry.id, title: entry.title || entry.url, status: 'queued', clip: entry };
        // Account for all extension storage and leave room for unrelated settings.
        const usedBytes = await chrome.storage.local.getBytesInUse(null);
        const queueBytes = new TextEncoder().encode(JSON.stringify(queue)).length;
        const maxBytes = 9 * 1024 * 1024;
        let nextQueue = [...queue, newItem];
        let estimate = usedBytes - queueBytes + new TextEncoder().encode(JSON.stringify(nextQueue)).length;
        while (estimate > maxBytes && nextQueue.some(item => item.status === 'sent')) {
          const firstSent = nextQueue.findIndex(item => item.status === 'sent');
          nextQueue.splice(firstSent, 1);
          estimate = usedBytes - queueBytes + new TextEncoder().encode(JSON.stringify(nextQueue)).length;
        }
        if (estimate > maxBytes) throw new Error('扩展存储空间不足，待发送资料均已保留。请先连接桌面端发送后重试');
        try { await local.set({ [INBOX_QUEUE_KEY]: nextQueue }); }
        catch { throw new Error('无法保存资料到扩展存储，待发送资料均已保留。请释放空间后重试'); }
        return syncInboxUnlocked();
      });
    }
    if (message.type === 'SEIUE_TOKEN_CAPTURED') {
      if (!isSeiueCaptureSender(sender)) throw new Error('不允许的 SEIUE 捕获来源');
      let school;
      try { school = new URL(message.bundle?.schoolSite); } catch { throw new Error('SEIUE 学校地址无效'); }
      if (school.origin !== new URL(sender.url).origin) throw new Error('SEIUE 学校地址与当前页面不匹配');
      return pushSeiueBundleToDesktop(message.bundle, false);
    }
    if (message.type === 'SEIUE_BRIDGE_SYNC_NOW') {
      if (!isExtensionPageSender(sender)) throw new Error('仅允许扩展弹窗触发同步');
      const stored = await local.get(['seiueBridge']);
      if (stored.seiueBridge?.pendingBundle) {
        return pushSeiueBundleToDesktop(stored.seiueBridge.pendingBundle, true);
      }
      return syncDesktopBridge({ allowAutoRenew: true, forceRenew: false });
    }
    if (message.type === 'SEIUE_AUTO_RENEW_NOW') {
      const stored = await local.get(['desktopStatus']);
      return triggerSeiueAutoRenew(stored.desktopStatus?.schoolSite || 'https://chalk-c3.seiue.com/', true);
    }
    if (message.type === 'OPEN_DESKTOP_APP') {
      return openDesktopApp(message.payload || {});
    }
    if (message.type === 'CLIP_TO_DESKTOP') {
      const payload = message.payload || {};
      let selection = String(payload.selection || '');
      if (!selection && Number.isInteger(payload.tabId)) {
        selection = (await captureTabSelection(payload.tabId)).selection;
      }
      return clipPageToDesktop({ url: payload.url, title: payload.title, selection });
    }
    if (message.type === 'ASK_DESKTOP_AI_PAGE') {
      return askDesktopAiAboutPage(message.payload || {});
    }
    if (message.type === 'ASK_DESKTOP_AI_CUSTOM') {
      return askDesktopAiCustom(message.payload || {});
    }
    if (message.type === 'LAUNCH_DESKTOP_SOFTWARE') {
      return launchDesktopSoftware(message.payload?.id || 'jackyun-scanner', message.payload?.args || []);
    }
    if (message.type === 'GET_OPEN_AI_PROVIDERS') {
      return detectOpenAiProviders();
    }
    if (message.type === 'OPEN_OR_FOCUS_AI_PROVIDER') {
      return openOrFocusAiProvider(message.provider);
    }
    if (message.type === 'DESKTOP_FOCUS_GET') {
      const stored = await local.get(['desktopFocus']);
      return stored.desktopFocus || { active: false, blockedRules: [], allowedRules: [] };
    }
    if (message.type === 'DESKTOP_FOCUS_LOG_BLOCK') {
      return sendDesktopFocusAction({ action: 'log-block', url: message.payload?.url || '', title: message.payload?.title || '' });
    }
    if (message.type === 'ACTIVITY') return recordActivity(message.payload);
    if (message.type === 'POPUP_BOOTSTRAP') return getPopupBootstrap();
    if (message.type === 'STATUS') return getStatus();
    if (message.type === 'SYNC') return syncDesktopBridge({ allowAutoRenew: true, forceRenew: false });
    if (message.type === 'START_FOCUS') return startFocus(Number(message.minutes) === 50 ? 50 : 25);
    if (message.type === 'STOP_FOCUS') return stopFocus();
    if (message.type === 'SAVE_PREFERENCES') { const next = { ...DEFAULT_PREFERENCES, ...message.preferences }; await local.set({ preferences: next }); return next; }
    if (message.type === 'SAVE_PAGE') return saveLearningQueueItem(message.page);
    if (message.type === 'GET_QUEUE') return getLearningQueue();
    if (message.type === 'IMPORT_LITE') return importLiteData(message.payload);
    if (message.type === 'SAFEGUARD_GET_CONFIG') return safeguardConfig();
    if (message.type === 'SAFEGUARD_SAVE_CONFIG') return saveSafeguardConfig(message.payload);
    if (message.type === 'SAFEGUARD_GET_SESSION') return getSafeguardSession(message.hostname);
    if (message.type === 'SAFEGUARD_SET_SESSION') return setSafeguardSession(message.payload);
    if (message.type === 'TOOLS_GET_CONFIG') return toolsConfig();
    if (message.type === 'TOOLS_SAVE_CONFIG') return saveToolsConfig(message.payload);
    if (message.type === 'ADBLOCK_GET_CONFIG') return adblockConfig();
    if (message.type === 'ADBLOCK_SAVE_CONFIG') return saveAdblockConfig(message.payload);
    if (message.type === 'ADBLOCK_REPORT_COSMETIC') { await reportAdblockCosmetic(sender.tab?.id, message.count); return true; }
    if (message.type === 'ADBLOCK_ADD_CUSTOM_RULE') return addCustomAdblockRule(message.rule);
    if (message.type === 'ADBLOCK_GET_STATS') return getAdblockStats(message.tabId);
    if (message.type === 'ADBLOCK_SYNC_GITHUB_RULES') return syncGithubAdblockRules();
    if (message.type === 'ADBLOCK_GET_SITE_STATE') return getAdblockSiteState(message.hostname || sender.tab?.url);
    if (message.type === 'ADBLOCK_PAUSE_SITE_ONCE') return pauseAdblockSiteOnce(message.hostname || sender.tab?.url);
    if (message.type === 'ADBLOCK_RESUME_SITE_TEMP') return resumeAdblockSiteTemp(message.hostname || sender.tab?.url);
    if (message.type === 'ADBLOCK_ALLOW_SITE_PERMANENT') return allowAdblockSitePermanent(message.hostname || sender.tab?.url);
    if (message.type === 'AI_LIST_CONVERSATIONS') return listAiConversations(message.provider);
    if (message.type === 'AI_LIST_MODELS') return listAiModels(message.provider);
    if (message.type === 'AI_WEB_PROMPT') {
      try { return await sendPromptToAiWebsite(message.payload, sender.tab?.id); }
      catch (error) {
        await notifyAiStatus(sender.tab?.id, message.payload || {}, 'error', '自动处理未完成。', { error: error.message || String(error) });
        throw error;
      }
    }
    if (message.type === 'CUE_QUIZ_PULL') return pullCueQuizFromDesktop(sender.tab?.id);
    if (message.type === 'CUE_QUIZ_COMMAND') return sendCueQuizCommandToDesktop(message.payload || {}, sender.tab?.id);
    if (message.type === 'CUE_QUIZ_SYNC_STATE') {
      try {
        const res = await fetch(`${DESKTOP_LOCAL_BASE}/companion/cue-quiz/sync-state`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-JackYun-Companion': '1' },
          body: JSON.stringify(message.payload || {}),
        });
        return await res.json().catch(() => ({ ok: res.ok }));
      } catch {
        return { ok: false };
      }
    }
    if (message.type === 'OPEN_LAN_BROWSER_SPLIT') {
      try {
        const res = await fetch(`${DESKTOP_LOCAL_BASE}/companion/lan-web-url`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-JackYun-Companion': '1' },
          body: JSON.stringify(message.payload || {}),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.ok || !data?.joinUrl) {
          throw new Error(data?.error || '无法启动 JackYun LAN 服务');
        }
        const openMode = message.payload?.openMode === 'tab' ? 'tab' : 'popup';
        if (openMode === 'popup' && chrome.windows?.create) {
          await chrome.windows.create({
            url: data.joinUrl,
            type: 'popup',
            width: 500,
            height: 860,
          });
        } else {
          await chrome.tabs.create({ url: data.joinUrl, active: true });
        }
        return { ok: true, joinUrl: data.joinUrl, baseUrl: data.baseUrl };
      } catch (err) {
        return { ok: false, error: err?.message || '打开失败' };
      }
    }
    if (message.type === 'STUDY_CONTEXT_FETCH') {
      const res = await fetch(`${DESKTOP_LOCAL_BASE}/companion/study-context`, {
        headers: { 'X-JackYun-Companion': '1' },
      });
      const data = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
      if (!res.ok || !data?.ok) throw new Error(data?.error || `HTTP ${res.status}`);
      return data;
    }
    if (message.type === 'STUDY_CAPTURE') {
      const res = await fetch(`${DESKTOP_LOCAL_BASE}/companion/capture`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-JackYun-Companion': '1' },
        body: JSON.stringify(message.payload || {}),
      });
      const data = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
      if (!res.ok || !data?.ok) throw new Error(data?.error || `HTTP ${res.status}`);
      return data;
    }
    if (message.type === 'CUE_DIRECT_RATE') {
      const res = await fetch(`${DESKTOP_LOCAL_BASE}/companion/cue-direct-rate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-JackYun-Companion': '1' },
        body: JSON.stringify(message.payload || {}),
      });
      const data = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
      if (!res.ok || !data?.ok) throw new Error(data?.error || `HTTP ${res.status}`);
      return data;
    }
    if (message.type === 'STUDY_OPEN_APP') {
      const res = await fetch(`${DESKTOP_LOCAL_BASE}/companion/open-app`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-JackYun-Companion': '1' },
        body: JSON.stringify(message.payload || { mode: 'main', path: '/schedule' }),
      });
      return res.json().catch(() => ({ ok: res.ok }));
    }
    if (message.type === 'STUDY_FOCUS_ACTION') {
      const res = await fetch(`${DESKTOP_LOCAL_BASE}/companion/focus-action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-JackYun-Companion': '1' },
        body: JSON.stringify(message.payload || {}),
      });
      return res.json().catch(() => ({ ok: res.ok }));
    }
    if (message.type === 'WEB_AI_PULL') return pullWebAiJobsFromDesktop();
    if (message.type === 'BETA_AI_LOGS') { const stored = await local.get(['betaAiLogs']); return stored.betaAiLogs || []; }
    if (message.type === 'VPN_GET_STATE') return getVpnDiagnosticsState();
    if (message.type === 'VPN_RUN_DIAGNOSTICS') return runVpnDiagnostics(message.payload || {});
    if (message.type === 'VPN_CLEAR_HISTORY') return clearVpnDiagnosticsHistory();
    if (message.type === 'VPN_RENAME_NODE') return renameVpnNode(message.payload || {});
    if (message.type === 'OPEN_ONBOARDING') return chrome.tabs.create({ url: chrome.runtime.getURL('onboarding.html') });
    if (message.type === 'ONBOARDING_COMPLETE') { await local.set({ onboardingSeen: true }); return true; }
    return null;
  })().then((result) => sendResponse({ ok: true, result })).catch((error) => sendResponse({ ok: false, error: error.message || String(error) }));
  return true;
});

/* ================= ChatGPT CUE Quiz Bidirectional Bridge ================= */
let cueQuizLastHandledSeq = 0;
let cueQuizServerBootId = '';
let cueQuizPullInFlight = false;

async function deliverCueQuizToChatGpt(job, preferredTabId) {
  let targetTab = null;
  let pinnedChat = null;
  try {
    const stored = await local.get(['jy_cue_pinned_chat_v1']);
    if (stored?.jy_cue_pinned_chat_v1?.chatId) {
      pinnedChat = stored.jy_cue_pinned_chat_v1;
    }
  } catch { /* ignore storage read error */ }

  const pinnedUrl = pinnedChat?.chatId ? `https://chatgpt.com/c/${pinnedChat.chatId}` : '';

  const waitForTabComplete = (tabId, timeoutMs = 10_000) => new Promise((resolve) => {
    const deadline = Date.now() + timeoutMs;
    const check = () => {
      chrome.tabs.get(tabId, (tab) => {
        if (chrome.runtime.lastError || !tab || tab.status === 'complete' || Date.now() > deadline) {
          resolve(tab || null);
          return;
        }
        setTimeout(check, 250);
      });
    };
    setTimeout(check, 400);
  });

  if (job.mode !== 'force-new') {
    const tabs = await chrome.tabs.query({ url: ['https://chatgpt.com/*'] });
    const readyTabs = tabs.filter((t) => t.status === 'complete' && !/^\s*chatgpt\.com\s*$/i.test(String(t.title || '')));
    const pool = readyTabs.length ? readyTabs : tabs;
    if (pinnedChat?.chatId && pool.length) {
      targetTab = pool.find((t) => String(t.url || '').includes(`/c/${pinnedChat.chatId}`)) || null;
    }
    if (!targetTab && pool.length) {
      targetTab =
        (Number.isInteger(preferredTabId) ? pool.find((t) => t.id === preferredTabId) : null) ||
        pool.find((t) => t.active && t.lastAccessed) ||
        pool.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))[0];
    }
  }
  if (!targetTab) {
    targetTab = await chrome.tabs.create({ url: (job.mode !== 'force-new' && pinnedUrl) ? pinnedUrl : 'https://chatgpt.com/', active: true });
    await waitForTabComplete(targetTab.id);
  } else {
    try {
      if (job.mode !== 'force-new' && pinnedUrl && !String(targetTab.url || '').includes(`/c/${pinnedChat.chatId}`)) {
        await chrome.tabs.update(targetTab.id, { url: pinnedUrl, active: true });
        await waitForTabComplete(targetTab.id);
      } else {
        await chrome.tabs.update(targetTab.id, { active: true });
      }
      if (Number.isInteger(targetTab.windowId)) {
        await chrome.windows.update(targetTab.windowId, { focused: true }).catch(() => {});
      }
    } catch { /* ignore focus errors */ }
  }

  let delivered = false;
  let lastError = '';
  for (let attempt = 0; attempt < 10; attempt += 1) {
    try {
      const resp = await chrome.tabs.sendMessage(targetTab.id, { type: 'CUE_QUIZ_INJECT', job });
      if (resp?.ok) {
        delivered = true;
        break;
      }
      lastError = resp?.error || '页面尚未准备好';
    } catch (error) {
      lastError = error?.message || String(error);
    }
    await new Promise((r) => setTimeout(r, 350));
  }

  // Refresh latest tab URL (in case ChatGPT created a /c/<id> URL) and auto-bind if none pinned yet
  let finalTabUrl = targetTab?.url || 'https://chatgpt.com/';
  try {
    const latestTab = await chrome.tabs.get(targetTab.id);
    if (latestTab?.url) finalTabUrl = latestTab.url;
    if (delivered && !pinnedChat?.chatId && latestTab?.url) {
      const m = String(latestTab.url).match(/\/c\/([a-zA-Z0-9_-]{6,})/);
      if (m) {
        const autoTitle = String(latestTab.title || '').replace(/\s*[-|–]\s*ChatGPT\s*$/i, '').trim() || 'CUE 专属复习对话';
        await local.set({
          jy_cue_pinned_chat_v1: {
            chatId: m[1],
            url: `https://chatgpt.com/c/${m[1]}`,
            title: autoTitle,
            savedAt: Date.now(),
          },
        }).catch(() => {});
      }
    }
  } catch { /* ignore tab inspect error */ }

  try {
    await fetch(`${DESKTOP_LOCAL_BASE}/companion/cue-quiz/ack`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-JackYun-Companion': '1' },
      body: JSON.stringify({
        seq: job.seq,
        ok: delivered,
        tabUrl: finalTabUrl,
        error: delivered ? '' : lastError,
      }),
    });
  } catch { /* ignore ack network error */ }
  return { delivered, error: delivered ? '' : lastError };
}

async function pullCueQuizFromDesktop(senderTabId) {
  if (cueQuizPullInFlight) return { ok: true, skipped: true };
  cueQuizPullInFlight = true;
  try {
    const res = await fetch(`${DESKTOP_LOCAL_BASE}/companion/cue-quiz/pull?afterSeq=${cueQuizLastHandledSeq}`, {
      method: 'GET',
      headers: { 'X-JackYun-Companion': '1' },
    });
    if (!res.ok) return { ok: false };
    const data = await res.json().catch(() => null);
    if (!data || !data.ok) return { ok: false };
    if (typeof data.serverBootId === 'string' && data.serverBootId && cueQuizServerBootId && data.serverBootId !== cueQuizServerBootId) {
      cueQuizLastHandledSeq = 0;
    }
    if (typeof data.serverBootId === 'string' && data.serverBootId) {
      cueQuizServerBootId = data.serverBootId;
    }
    if (data.pendingSend && data.pendingSend.seq > cueQuizLastHandledSeq) {
      cueQuizLastHandledSeq = data.pendingSend.seq;
      const outcome = await deliverCueQuizToChatGpt(data.pendingSend, senderTabId);
      if (!outcome.delivered) {
        // Allow retry if delivery failed transiently while tab was still loading
        cueQuizLastHandledSeq = Math.max(0, data.pendingSend.seq - 1);
      }
    }
    return { ok: true, sessionMeta: data.sessionMeta || null };
  } catch {
    return { ok: false };
  } finally {
    cueQuizPullInFlight = false;
  }
}

async function sendCueQuizCommandToDesktop(payload, senderTabId) {
  const res = await fetch(`${DESKTOP_LOCAL_BASE}/companion/cue-quiz/command`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-JackYun-Companion': '1' },
    body: JSON.stringify(payload || {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) throw new Error(data.error || '无法同步指令到 JackYun Desktop');
  if (typeof data.serverBootId === 'string' && data.serverBootId && cueQuizServerBootId && data.serverBootId !== cueQuizServerBootId) {
    cueQuizLastHandledSeq = 0;
  }
  if (typeof data.serverBootId === 'string' && data.serverBootId) {
    cueQuizServerBootId = data.serverBootId;
  }
  if (data.immediateJob && data.immediateJob.promptText) {
    cueQuizLastHandledSeq = data.immediateJob.seq;
    const outcome = await deliverCueQuizToChatGpt(data.immediateJob, senderTabId);
    if (!outcome.delivered) {
      cueQuizLastHandledSeq = Math.max(0, data.immediateJob.seq - 1);
      throw new Error(outcome.error || '发送本题到 ChatGPT 失败，请重试');
    }
    return { ...data, delivered: true };
  }
  if (payload?.type === 'send-current' || payload?.autoSendNext === true) {
    for (const delay of [220, 650, 1300, 2400]) {
      setTimeout(() => { void pullCueQuizFromDesktop(senderTabId); }, delay);
    }
  }
  return data;
}

/* ================= Desktop Web AI Relay (ChatGPT / Gemini / Claude / DeepSeek / Qwen / Perplexity) ================= */
let webAiPullInFlight = false;
let webAiRunningRequestId = null;

async function postWebAiRelayProgress(requestId, stage, detail, extra = {}) {
  try {
    await fetch(`${DESKTOP_LOCAL_BASE}/companion/web-ai/progress`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-JackYun-Companion': VERSION },
      body: JSON.stringify({
        requestId,
        stage,
        detail: String(detail || ''),
        ...(typeof extra.reply === 'string' ? { reply: extra.reply } : {}),
        ...(typeof extra.conversationUrl === 'string' && extra.conversationUrl ? { conversationUrl: extra.conversationUrl } : {}),
        ...(typeof extra.error === 'string' && extra.error ? { error: extra.error } : {}),
      }),
      signal: AbortSignal.timeout(5000),
    });
  } catch { /* ignore desktop offline */ }
}

async function detectOpenAiProviders() {
  try {
    if (!chrome.tabs?.query) return [];
    const tabs = await chrome.tabs.query({});
    const found = new Set();
    for (const tab of tabs) {
      if (!tab?.url) continue;
      for (const [provider, base] of Object.entries(AI_PROVIDER_URLS)) {
        try {
          if (tab.url.startsWith(new URL(base).origin)) found.add(provider);
        } catch {}
      }
    }
    return [...found];
  } catch {
    return [];
  }
}

async function pullWebAiJobsFromDesktop() {
  if (webAiPullInFlight || webAiRunningRequestId) return { ok: true, busy: true };
  webAiPullInFlight = true;
  try {
    const openProviders = await detectOpenAiProviders();
    const qs = new URLSearchParams({ openProviders: openProviders.join(',') });
    const res = await fetch(`${DESKTOP_LOCAL_BASE}/companion/web-ai/pull?${qs.toString()}`, {
      method: 'GET',
      headers: { 'X-JackYun-Companion': VERSION },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return { ok: false };
    const data = await res.json().catch(() => null);
    const syncAction = data?.syncAction;
    if (syncAction && syncAction.provider && AI_PROVIDER_URLS[syncAction.provider]) {
      void (async () => {
        try {
          const target = new URL(AI_PROVIDER_URLS[syncAction.provider]);
          const matches = await chrome.tabs.query({ url: `${target.origin}/*` });
          if (matches.length === 0) return; // Only sync already-open provider tabs silently
          const destUrl = syncAction.mode === 'open' && syncAction.conversationUrl && isConversationUrl(syncAction.provider, syncAction.conversationUrl)
            ? providerConversationUrl(syncAction.provider, syncAction.conversationUrl)
            : target.href;
          const exact = matches.find((t) => t.url && providerConversationUrl(syncAction.provider, t.url) === destUrl);
          if (exact?.id) {
            await chrome.tabs.update(exact.id, { active: false }).catch(() => {});
            return;
          }
          const tab = [...matches].sort((a, b) => Number(b.lastAccessed || 0) - Number(a.lastAccessed || 0))[0];
          if (tab?.id) {
            await chrome.tabs.update(tab.id, { url: destUrl }).catch(() => {});
          }
        } catch {}
      })();
    }
    const listModelsAction = data?.listModelsAction;
    if (listModelsAction && listModelsAction.provider && AI_PROVIDER_URLS[listModelsAction.provider]) {
      void (async () => {
        try {
          const target = new URL(AI_PROVIDER_URLS[listModelsAction.provider]);
          const matches = await chrome.tabs.query({ url: `${target.origin}/*` });
          const tab = [...matches].sort((a, b) => Number(b.lastAccessed || 0) - Number(a.lastAccessed || 0))[0];
          if (!tab?.id) return;
          const resModels = await chrome.tabs.sendMessage(tab.id, { type: 'AI_LIST_MODELS' }).catch(() => null);
          if (resModels?.ok && Array.isArray(resModels.models)) {
            await fetch(`${DESKTOP_LOCAL_BASE}/companion/web-ai/models`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'X-JackYun-Companion': VERSION },
              body: JSON.stringify({ provider: listModelsAction.provider, models: resModels.models }),
              signal: AbortSignal.timeout(5000),
            }).catch(() => {});
          }
        } catch {}
      })();
    }
    const job = data?.job;
    if (!job || !job.requestId) return { ok: true, job: null };

    webAiRunningRequestId = job.requestId;
    void (async () => {
      try {
        await sendPromptToAiWebsite({ ...job, desktopRelay: true }, null);
      } catch (error) {
        await postWebAiRelayProgress(
          job.requestId,
          'error',
          '网页大模型执行失败',
          { error: error instanceof Error ? error.message : String(error) },
        );
      } finally {
        webAiRunningRequestId = null;
      }
    })();
    return { ok: true, started: job.requestId };
  } catch {
    return { ok: false };
  } finally {
    webAiPullInFlight = false;
  }
}

// Keep a gentle background check so even if ChatGPT/Gemini isn't open yet, Desktop push opens it automatically
if (typeof chrome !== 'undefined' && chrome.alarms?.create) {
  chrome.alarms.create('jackyun-cue-quiz-poll', { periodInMinutes: 0.5 });
}
if (typeof chrome !== 'undefined' && chrome.alarms?.onAlarm?.addListener) {
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm?.name === 'jackyun-cue-quiz-poll' || alarm?.name === 'desktop-heartbeat') {
      void pullCueQuizFromDesktop();
      void pullWebAiJobsFromDesktop();
    }
  });
}
// Immediate heartbeat + fast polling while the MV3 service worker is active so Desktop Web AI Relay responds within seconds
void pullWebAiJobsFromDesktop();
setInterval(() => { void pullWebAiJobsFromDesktop(); }, 3000);
