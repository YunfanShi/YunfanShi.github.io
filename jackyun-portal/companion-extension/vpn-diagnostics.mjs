/* ================= VPN & Node Diagnostics Engine ================= */
const AI_PROVIDER_URLS = {
  chatgpt: 'https://chatgpt.com/',
  deepseek: 'https://chat.deepseek.com/',
  claude: 'https://claude.ai/new',
  gemini: 'https://gemini.google.com/app',
  qwen: 'https://chat.qwen.ai/',
  perplexity: 'https://www.perplexity.ai/',
};
const VPN_STORAGE_KEY = 'vpnDiagnosticsState';
const VPN_MAX_HISTORY = 12;

const VPN_DC_KEYWORDS = [
  'amazon', 'aws', 'google cloud', 'microsoft', 'azure', 'digitalocean', 'vultr',
  'linode', 'akamai', 'hetzner', 'ovh', 'choopa', 'oracle', 'alibaba', 'aliyun',
  'tencent', 'huawei', 'cloudflare', 'fastly', 'leaseweb', 'datacamp', 'm247',
  'zenlayer', 'packet', 'equinix', 'hosting', 'datacenter', 'data center', 'server',
  'cloud', 'vps', 'colocation', 'dedi', 'scaleway', 'upcloud', 'racknerd', 'bandwagon',
  'it7', 'dmit', 'misaka', 'xtom', 'gcore', 'cdn77',
];

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function uuid() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

async function vpnFetchWithTimeout(url, options = {}, timeoutMs = 5000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { cache: 'no-store', redirect: 'follow', ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function classifyVpnIpQuality(globalGeo, cfTrace, domesticGeo, crossSources = [], ipv6 = null) {
  const notes = [];
  const ispText = `${globalGeo?.isp || ''} ${globalGeo?.org || ''}`.toLowerCase();
  const isDatacenter = VPN_DC_KEYWORDS.some((kw) => ispText.includes(kw));
  let ipType = '待识别';
  if (globalGeo?.ip) {
    ipType = isDatacenter ? '机房 / 云服务器 IP' : 'ISP / 家宽倾向';
  }

  const countryCodes = new Set();
  for (const src of crossSources) {
    if (src.countryCode) countryCodes.add(src.countryCode);
  }
  if (cfTrace?.loc) countryCodes.add(cfTrace.loc);
  const mismatch = countryCodes.size > 1;
  if (mismatch) {
    notes.push(`多源归属地不一致（检测到 ${[...countryCodes].join(' / ')}），可能为广播 IP 或 Anycast 路由`);
  } else if (countryCodes.size === 1 && crossSources.length >= 2) {
    notes.push(`多源交叉核验一致（${crossSources.length} 个定位源均指向 ${[...countryCodes][0]}）`);
  }

  if (cfTrace?.warp && cfTrace.warp !== 'off') {
    notes.push(`检测到 Cloudflare WARP（${cfTrace.warp}）叠加出口`);
  }

  let riskScore = 0;
  if (isDatacenter) riskScore += 2;
  if (mismatch) riskScore += 2;
  if (cfTrace?.warp && cfTrace.warp !== 'off') riskScore += 1;
  const riskLevel = riskScore >= 4 ? '高风险' : (riskScore >= 2 ? '中等风险' : '低风险');
  if (isDatacenter) {
    notes.push('出口属于机房/云服务商段，部分 AI 或流媒体风控可能更严格');
  } else if (globalGeo?.ip) {
    notes.push('运营商特征偏向普通 ISP，纯净度与解锁兼容性相对更好');
  }

  let routingMode = '未知';
  const overseasIp = globalGeo?.ip || cfTrace?.ip || '';
  const domesticIp = domesticGeo?.ip || '';
  if (overseasIp && domesticIp) {
    if (overseasIp === domesticIp) {
      if ((globalGeo?.countryCode || cfTrace?.loc) === 'CN') {
        routingMode = '直连模式（未走海外代理）';
        notes.push('国内外出口 IP 一致且位于中国大陆，当前未启用海外代理');
      } else {
        routingMode = '全局代理';
        notes.push('国内外探针均走同一海外出口，访问国内网站可能绕路');
      }
    } else {
      routingMode = '智能分流';
      notes.push('海外与国内出口分离，规则分流工作正常');
    }
  } else if (overseasIp) {
    routingMode = (globalGeo?.countryCode || cfTrace?.loc) === 'CN' ? '疑似直连' : '仅检测到海外出口';
  } else if (domesticIp) {
    routingMode = '仅检测到国内直连';
  }

  if (ipv6?.supported) {
    notes.push(`检测到 IPv6 双栈出口（${ipv6.ip}），建议确认代理规则已同步接管 IPv6`);
  }

  return { routingMode, ipType, riskLevel, isDatacenter, mismatch, notes };
}

function isVpnIpv4(ip) {
  return typeof ip === 'string' && /^(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}$/.test(ip.trim());
}

function isVpnIpv6(ip) {
  return typeof ip === 'string' && (ip.match(/:/g) || []).length >= 2 && /^[0-9a-f:]+$/i.test(ip.trim());
}

function evaluateVpnPrivacy(geo, clientChecks = {}) {
  const webrtc = clientChecks?.webrtc || null;
  const browserTz = String(clientChecks?.browserTimezone || '').trim();
  const nodeTz = String(geo?.global?.timezone || '').trim();
  const knownProxyIps = new Set([
    geo?.ipv4,
    geo?.ipv6?.ip,
    geo?.global?.ip,
    geo?.cfTrace?.ip,
    ...(Array.isArray(geo?.crossSources) ? geo.crossSources.map((s) => s.ip) : []),
  ].filter(Boolean));
  const domesticIp = geo?.domestic?.ip || '';

  const checks = [];
  if (webrtc) {
    const publicIps = (Array.isArray(webrtc.publicIps) ? webrtc.publicIps : []).filter((ip) => isVpnIpv4(ip) || isVpnIpv6(ip));
    const localIps = Array.isArray(webrtc.localIps) ? webrtc.localIps : [];
    const leakedDomestic = domesticIp && publicIps.includes(domesticIp) && !knownProxyIps.has(domesticIp);
    const leakedOther = knownProxyIps.size > 0 && publicIps.some((ip) => !knownProxyIps.has(ip));
    if (leakedDomestic || leakedOther) {
      checks.push({ id: 'webrtc', name: 'WebRTC 泄漏', status: 'bad', value: '检测到公网 IP 暴露', detail: `STUN 返回 ${publicIps.join(', ')}，与代理出口不一致` });
    } else if (publicIps.length > 0) {
      checks.push({ id: 'webrtc', name: 'WebRTC 泄漏', status: 'ok', value: '无泄漏（与代理一致）', detail: `返回出口 ${publicIps[0]}` });
    } else if (localIps.length > 0) {
      checks.push({ id: 'webrtc', name: 'WebRTC 泄漏', status: 'ok', value: '安全（仅内网 / mDNS）', detail: '未暴露公网真实 IP' });
    } else {
      checks.push({ id: 'webrtc', name: 'WebRTC 泄漏', status: 'ok', value: webrtc.supported === false ? '浏览器已禁用' : '安全（无暴露）', detail: '未发现 STUN 公网候选地址' });
    }
  } else {
    checks.push({ id: 'webrtc', name: 'WebRTC 泄漏', status: 'unknown', value: '待检测', detail: '点击隐私泄漏检测运行' });
  }

  if (browserTz && nodeTz) {
    const same = browserTz === nodeTz;
    checks.push({ id: 'timezone', name: '时区一致性', status: same ? 'ok' : 'warn', value: same ? '完全一致' : '存在时区偏移', detail: `系统 ${browserTz} vs 节点 ${nodeTz}` });
  } else {
    checks.push({ id: 'timezone', name: '时区一致性', status: 'unknown', value: browserTz || '待检测', detail: nodeTz ? `节点时区 ${nodeTz}` : '需先完成定位检测' });
  }

  if (geo?.ipv6) {
    checks.push({ id: 'ipv6', name: 'IPv6 暴露', status: geo.ipv6.supported ? 'warn' : 'ok', value: geo.ipv6.supported ? '已启用双栈' : '未暴露（纯 IPv4）', detail: geo.ipv6.supported ? `出口 ${geo.ipv6.ip.slice(0, 24)}…` : '避免 IPv6 绕过代理直连' });
  } else {
    checks.push({ id: 'ipv6', name: 'IPv6 暴露', status: 'unknown', value: '待检测', detail: '需先运行定位检测' });
  }

  if (geo?.routingMode && geo.routingMode !== '未知') {
    const isSmart = geo.routingMode === '智能分流';
    const isDirect = geo.routingMode.includes('直连');
    checks.push({ id: 'routing', name: '分流与出口安全', status: isSmart ? 'ok' : (isDirect ? 'bad' : 'warn'), value: geo.routingMode, detail: isSmart ? '国内外出口清晰分离' : (isDirect ? '海外流量未走代理' : '建议检查分流规则') });
  } else {
    checks.push({ id: 'routing', name: '分流与出口安全', status: 'unknown', value: '待检测', detail: '需先运行定位检测' });
  }

  const okCount = checks.filter((c) => c.status === 'ok').length;
  const badCount = checks.filter((c) => c.status === 'bad').length;
  const summary = badCount > 0 ? `发现 ${badCount} 项风险` : (okCount === checks.length ? '全部通过' : `${okCount}/${checks.length} 正常`);
  return { checks, summary, okCount, badCount };
}

function scoreVpnNodeQuality({ geo, latency, speed, services, privacy }) {
  let score = 0;
  let maxWeight = 0;
  const reasons = [];
  const breakdown = { latency: null, speed: null, services: null, purity: null, privacy: null };

  if (latency && latency.avgMs != null) {
    maxWeight += 30;
    let pts = 30;
    if (latency.avgMs > 600) pts -= 22;
    else if (latency.avgMs > 350) pts -= 14;
    else if (latency.avgMs > 200) pts -= 7;
    else if (latency.avgMs > 120) pts -= 3;
    if ((latency.jitterMs || 0) > 100) pts -= 6;
    else if ((latency.jitterMs || 0) > 45) pts -= 3;
    if ((latency.lossPct || 0) >= 40) pts -= 12;
    else if ((latency.lossPct || 0) > 0) pts -= 6;
    const clamped = Math.max(0, pts);
    score += clamped;
    breakdown.latency = Math.round((clamped / 30) * 100);
    if (latency.avgMs > 350) reasons.push(`节点延迟偏高（${latency.avgMs} ms）`);
    if ((latency.jitterMs || 0) > 50) reasons.push(`网络抖动较大（${latency.jitterMs} ms）`);
    if ((latency.lossPct || 0) > 0) reasons.push(`检测到 ${latency.lossPct}% 探针超时/丢包`);
  }

  if (speed && speed.downloadMbps != null) {
    maxWeight += 25;
    const effectiveMbps = speed.uploadMbps != null
      ? Math.max(speed.downloadMbps, Number(((speed.downloadMbps + speed.uploadMbps) / 2).toFixed(1)))
      : speed.downloadMbps;
    let pts = 0;
    if (effectiveMbps >= 80) pts = 25;
    else if (effectiveMbps >= 45) pts = 22;
    else if (effectiveMbps >= 20) pts = 18;
    else if (effectiveMbps >= 8) pts = 12;
    else if (effectiveMbps >= 2) pts = 7;
    else pts = 3;
    score += pts;
    breakdown.speed = Math.round((pts / 25) * 100);
    if (effectiveMbps < 8) reasons.push(`下载带宽偏低（${effectiveMbps} Mbps）`);
  }

  if (Array.isArray(services) && services.length) {
    maxWeight += 25;
    const globalSvcs = services.filter((s) => s.category !== 'domestic');
    const okCount = globalSvcs.filter((s) => s.ok).length;
    const ratio = globalSvcs.length ? okCount / globalSvcs.length : 0;
    score += Math.round(ratio * 25);
    breakdown.services = Math.round(ratio * 100);
    const blockedAi = services.filter((s) => s.category === 'ai' && !s.ok).map((s) => s.name);
    if (blockedAi.length) reasons.push(`AI 服务访问受限或不可达：${blockedAi.join('、')}`);
  }

  if (geo) {
    maxWeight += 10;
    let pts = 10;
    if (geo.quality?.isDatacenter) pts -= 3;
    if (geo.quality?.mismatch) pts -= 3;
    if (geo.routingMode === '直连模式（未走海外代理）') pts -= 4;
    const clamped = Math.max(0, pts);
    score += clamped;
    breakdown.purity = Math.round((clamped / 10) * 100);
  }

  if (privacy && Array.isArray(privacy.checks)) {
    const known = privacy.checks.filter((c) => c.status !== 'unknown');
    if (known.length) {
      maxWeight += 10;
      let pts = 10;
      for (const c of known) {
        if (c.status === 'bad') pts -= 5;
        else if (c.status === 'warn') pts -= 2;
      }
      const clamped = Math.max(0, pts);
      score += clamped;
      breakdown.privacy = Math.round((clamped / 10) * 100);
      if (privacy.badCount > 0) reasons.push('存在 WebRTC 泄漏或未走代理风险');
    }
  }

  const normalized = maxWeight > 0 ? Math.min(100, Math.max(0, Math.round((score / maxWeight) * 100))) : 0;
  let grade = 'D';
  let label = '较差';
  let verdict = '节点延迟、连通性或隐私安全存在明显短板，建议更换其他地区或线路。';
  if (normalized >= 90) {
    grade = 'S'; label = '极佳';
    verdict = '低延迟、高带宽、解锁全面且无泄漏风险，适合长期主力与 AI 高频使用。';
  } else if (normalized >= 78) {
    grade = 'A'; label = '优秀';
    verdict = '整体表现稳定流畅，日常查阅学术资料、视频与 AI 对话体验良好。';
  } else if (normalized >= 62) {
    grade = 'B'; label = '良好';
    verdict = '基本可用，但在高峰期带宽、抖动、纯净度或个别服务解锁上存在一定妥协。';
  } else if (normalized >= 45) {
    grade = 'C'; label = '一般';
    verdict = '存在明显延迟、限速或部分服务受限，建议作为备用节点。';
  }
  return { score: normalized, grade, label, verdict, reasons, breakdown };
}

function computeVpnNodeKey(geo, fallbackIp = '') {
  if (geo?.ipv4) return `v4:${geo.ipv4}`;
  if (geo?.global?.ip && isVpnIpv4(geo.global.ip)) return `v4:${geo.global.ip}`;
  if (geo?.ipv6?.ip) return `v6:${geo.ipv6.ip.split(':').slice(0, 4).join(':')}`;
  if (geo?.global?.asn || geo?.cfTrace?.colo) return `asn:${geo?.global?.asn || ''}|${geo?.cfTrace?.colo || ''}`;
  return fallbackIp ? `ip:${fallbackIp}` : 'unknown';
}

export async function getVpnDiagnosticsState() {
  const stored = await chrome.storage.local.get([VPN_STORAGE_KEY]);
  const state = stored[VPN_STORAGE_KEY];
  if (!state || typeof state !== 'object') return { latest: null, history: [], nodeLabels: {} };
  return {
    latest: state.latest || null,
    history: Array.isArray(state.history) ? state.history.slice(0, VPN_MAX_HISTORY) : [],
    nodeLabels: state.nodeLabels && typeof state.nodeLabels === 'object' ? state.nodeLabels : {},
  };
}

export async function clearVpnDiagnosticsHistory() {
  const current = await getVpnDiagnosticsState();
  const next = { latest: current.latest, history: [], nodeLabels: current.nodeLabels || {} };
  await chrome.storage.local.set({ [VPN_STORAGE_KEY]: next });
  return next;
}

export async function renameVpnNode(payload = {}) {
  const current = await getVpnDiagnosticsState();
  const id = String(payload.id || '').trim();
  const nodeKey = String(payload.nodeKey || '').trim();
  const ip = String(payload.ip || '').trim();
  const newLabel = String(payload.newLabel || '').trim().slice(0, 60);
  if (!newLabel) throw new Error('节点名称不能为空');

  const matches = (item) => Boolean(
    item && (
      (id && item.id === id)
      || (nodeKey && nodeKey !== 'unknown' && item.nodeKey === nodeKey)
      || (ip && item.ip === ip)
    ),
  );

  const nodeLabels = { ...(current.nodeLabels || {}) };
  const resolvedKey = (nodeKey && nodeKey !== 'unknown') ? nodeKey : (ip ? `ip:${ip}` : '');
  if (resolvedKey) nodeLabels[resolvedKey] = newLabel;

  const history = (current.history || []).map((row) => {
    if (!matches(row)) return row;
    if (row.nodeKey && row.nodeKey !== 'unknown') nodeLabels[row.nodeKey] = newLabel;
    return { ...row, nodeLabel: newLabel };
  });
  const latest = current.latest && matches(current.latest)
    ? { ...current.latest, nodeLabel: newLabel }
    : current.latest;
  if (latest?.nodeKey && latest.nodeKey !== 'unknown' && matches(latest)) {
    nodeLabels[latest.nodeKey] = newLabel;
  }

  const next = { latest, history, nodeLabels };
  await chrome.storage.local.set({ [VPN_STORAGE_KEY]: next });
  return next;
}

export async function runVpnDiagnostics(payload = {}) {
  const mode = ['full', 'geo', 'speed', 'services', 'privacy'].includes(payload.mode) ? payload.mode : 'full';
  const customLabel = String(payload.nodeLabel || '').trim().slice(0, 60);
  const clientChecks = payload.clientChecks && typeof payload.clientChecks === 'object' ? payload.clientChecks : null;
  const prevState = await getVpnDiagnosticsState();
  const prev = prevState.latest;

  let geo = prev?.geo || null;
  let latency = prev?.latency || null;
  let speed = prev?.speed || null;
  let services = Array.isArray(prev?.services) ? prev.services : [];
  let privacy = prev?.privacy || null;

  if (mode === 'geo') {
    geo = await probeVpnGeolocation();
    privacy = evaluateVpnPrivacy(geo, clientChecks || prev?.clientChecks || {});
  } else if (mode === 'speed') {
    latency = await probeVpnLatency(6);
    speed = await probeVpnSpeed();
  } else if (mode === 'services') {
    services = await probeVpnServices();
  } else if (mode === 'privacy') {
    if (!geo) geo = await probeVpnGeolocation();
    privacy = evaluateVpnPrivacy(geo, clientChecks || {});
  } else {
    const [geoRes, svcRes] = await Promise.all([
      probeVpnGeolocation(),
      probeVpnServices(),
    ]);
    geo = geoRes;
    services = svcRes;
    // Run latency and speed sequentially after probes so concurrent connections never inflate RTT/jitter
    latency = await probeVpnLatency(6);
    speed = await probeVpnSpeed();
    privacy = evaluateVpnPrivacy(geo, clientChecks || {});
  }

  const quality = scoreVpnNodeQuality({ geo, latency, speed, services, privacy });
  const ip = geo?.ipv4 || geo?.global?.ip || geo?.cfTrace?.ip || prev?.ip || '';
  const nodeKey = computeVpnNodeKey(geo, ip);
  const nodeLabels = { ...(prevState.nodeLabels || {}) };
  if (customLabel && nodeKey !== 'unknown') nodeLabels[nodeKey] = customLabel;
  const autoLabel = geo?.global
    ? [geo.global.country || geo.global.countryCode, geo.global.city].filter(Boolean).join(' · ')
    : (geo?.cfTrace?.loc ? `${geo.cfTrace.loc} · ${geo.cfTrace.colo || ''}`.replace(/\s*·\s*$/, '') : ip || '当前节点');
  const nodeLabel = customLabel || nodeLabels[nodeKey] || autoLabel;
  const checkedAt = new Date().toISOString();

  const latest = {
    id: uuid(), checkedAt, mode, nodeKey, nodeLabel, ip,
    geo, latency, speed, services, privacy,
    clientChecks: clientChecks || prev?.clientChecks || null,
    quality,
  };

  const existingHistory = Array.isArray(prevState.history) ? prevState.history : [];
  const prevSame = existingHistory.find((r) => (r.nodeKey && r.nodeKey === nodeKey) || (ip && r.ip === ip));
  const summaryRow = {
    id: latest.id, checkedAt, nodeKey, nodeLabel, ip,
    colo: geo?.cfTrace?.colo || '',
    routingMode: geo?.routingMode || '',
    downloadMbps: speed?.downloadMbps ?? null,
    uploadMbps: speed?.uploadMbps ?? null,
    avgMs: latency?.avgMs ?? null,
    jitterMs: latency?.jitterMs ?? null,
    score: quality.score,
    grade: quality.grade,
    testCount: (prevSame?.testCount || 0) + 1,
    prevScore: prevSame ? prevSame.score : null,
  };
  // Deduplicate by nodeKey so re-testing the same exit node updates its single comparison row
  const rest = existingHistory.filter((r) => !((r.nodeKey && r.nodeKey === nodeKey) || (ip && r.ip === ip)));
  const history = [summaryRow, ...rest].slice(0, VPN_MAX_HISTORY);
  const next = { latest, history, nodeLabels };
  await chrome.storage.local.set({ [VPN_STORAGE_KEY]: next });
  return next;
}

const VPN_SERVICE_PROBES = [
  // AI 大模型与开发 (6)
  { id: 'chatgpt', name: 'ChatGPT', category: 'ai', url: AI_PROVIDER_URLS.chatgpt, method: 'HEAD' },
  { id: 'gemini', name: 'Gemini', category: 'ai', url: AI_PROVIDER_URLS.gemini, method: 'HEAD' },
  { id: 'claude', name: 'Claude', category: 'ai', url: AI_PROVIDER_URLS.claude, method: 'HEAD' },
  { id: 'perplexity', name: 'Perplexity', category: 'ai', url: 'https://www.perplexity.ai/favicon.ico', method: 'GET' },
  { id: 'deepseek', name: 'DeepSeek', category: 'ai', url: AI_PROVIDER_URLS.deepseek, method: 'HEAD' },
  { id: 'github', name: 'GitHub', category: 'ai', url: 'https://github.com/favicon.ico', method: 'HEAD' },
  // 学术与知识检索 (4)
  { id: 'google', name: 'Google', category: 'academic', url: 'https://www.google.com/generate_204', method: 'GET' },
  { id: 'scholar', name: 'Scholar', category: 'academic', url: 'https://scholar.google.com/favicon.ico', method: 'HEAD' },
  { id: 'wikipedia', name: 'Wikipedia', category: 'academic', url: 'https://en.wikipedia.org/favicon.ico', method: 'HEAD' },
  { id: 'arxiv', name: 'arXiv', category: 'academic', url: 'https://arxiv.org/favicon.ico', method: 'HEAD' },
  // 流媒体与国际社交 (4)
  { id: 'youtube', name: 'YouTube', category: 'media', url: 'https://www.youtube.com/generate_204', method: 'GET' },
  { id: 'netflix', name: 'Netflix', category: 'media', url: 'https://www.netflix.com/favicon.ico', method: 'GET' },
  { id: 'reddit', name: 'Reddit', category: 'media', url: 'https://www.reddit.com/favicon.ico', method: 'HEAD' },
  { id: 'spotify', name: 'Spotify', category: 'media', url: 'https://open.spotify.com/favicon.ico', method: 'HEAD' },
  // 国内直连对照 (3)
  { id: 'bilibili', name: 'Bilibili', category: 'domestic', url: 'https://www.bilibili.com/favicon.ico', method: 'HEAD' },
  { id: 'baidu', name: '百度直连', category: 'domestic', url: 'https://www.baidu.com/favicon.ico', method: 'GET' },
  { id: 'qq', name: '腾讯直连', category: 'domestic', url: 'https://www.qq.com/favicon.ico', method: 'HEAD' },
];

const VPN_LATENCY_TARGETS = [
  { id: 'google', name: 'Google (国际)', url: 'https://www.google.com/generate_204', method: 'GET' },
  { id: 'cloudflare', name: 'Cloudflare', url: 'https://www.cloudflare.com/cdn-cgi/trace', method: 'GET' },
  { id: 'github', name: 'GitHub', url: 'https://github.com/favicon.ico', method: 'HEAD' },
  { id: 'bilibili', name: 'Bilibili (国内)', url: 'https://www.bilibili.com/favicon.ico', method: 'HEAD' },
];

async function probeSingleService(svc) {
  let lastRes = null;
  let method = svc.method;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const t0 = performance.now();
    try {
      const res = await vpnFetchWithTimeout(svc.url, { method }, 5000);
      const latencyMs = Math.round(performance.now() - t0);
      const status = res.status;
      if (status === 405 && method === 'HEAD' && attempt === 0) {
        method = 'GET';
        continue;
      }
      const cfChallenge = status === 403 && String(res.headers.get('cf-mitigated') || '').toLowerCase() === 'challenge';
      const ok = (status >= 200 && status < 400) || cfChallenge;
      const blocked = !ok && (status === 403 || status === 451 || status === 429);
      lastRes = { id: svc.id, name: svc.name, category: svc.category, ok, blocked, status, latencyMs, error: ok ? (cfChallenge ? 'CF质询' : '') : `HTTP ${status}` };
      if (ok || blocked) return lastRes;
    } catch (err) {
      lastRes = {
        id: svc.id, name: svc.name, category: svc.category, ok: false, blocked: false, status: 0,
        latencyMs: Math.round(performance.now() - t0), error: err?.name === 'AbortError' ? '超时' : '不可达',
      };
    }
    if (attempt === 0) await delay(180);
  }
  return lastRes;
}

async function probeVpnServices() {
  return Promise.all(VPN_SERVICE_PROBES.map((svc) => probeSingleService(svc)));
}

async function probeVpnLatency(rounds = 6) {
  // Warmup TCP/TLS tunnel before sampling to eliminate cold-start jitter spikes
  await vpnFetchWithTimeout('https://www.google.com/generate_204', { method: 'GET' }, 4000).catch(() => {});
  const samples = [];
  let failed = 0;
  for (let i = 0; i < rounds; i += 1) {
    const t0 = performance.now();
    try {
      await vpnFetchWithTimeout('https://www.google.com/generate_204', { method: 'GET' }, 4000);
      samples.push(Math.round(performance.now() - t0));
    } catch { failed += 1; }
    if (i < rounds - 1) await delay(80);
  }
  const lossPct = Math.round((failed / rounds) * 100);
  let avgMs = null, minMs = null, maxMs = null, jitterMs = null;
  if (samples.length) {
    const sorted = [...samples].sort((a, b) => a - b);
    // Trim single highest outlier when >= 4 samples for stable repeatable RTT
    const trimmed = sorted.length >= 4 ? sorted.slice(0, -1) : sorted;
    avgMs = Math.round(trimmed.reduce((a, b) => a + b, 0) / trimmed.length);
    minMs = sorted[0];
    maxMs = sorted[sorted.length - 1];
    if (trimmed.length > 1) {
      const median = trimmed[Math.floor(trimmed.length / 2)];
      const mad = trimmed.reduce((sum, v) => sum + Math.abs(v - median), 0) / trimmed.length;
      jitterMs = Math.round(mad);
    } else {
      jitterMs = 0;
    }
  }

  const targets = await Promise.all(VPN_LATENCY_TARGETS.map(async (t) => {
    await vpnFetchWithTimeout(t.url, { method: t.method }, 3500).catch(() => {});
    const rtts = [];
    for (let k = 0; k < 2; k += 1) {
      const ts = performance.now();
      try {
        await vpnFetchWithTimeout(t.url, { method: t.method }, 4000);
        rtts.push(Math.round(performance.now() - ts));
      } catch {}
    }
    return {
      id: t.id, name: t.name, ok: rtts.length > 0,
      avgMs: rtts.length ? Math.min(...rtts) : null,
    };
  }));

  return { avgMs, minMs, maxMs, jitterMs, lossPct, samples, targets, target: 'Google 204' };
}

async function probeCloudflareTrace() {
  try {
    const res = await vpnFetchWithTimeout('https://www.cloudflare.com/cdn-cgi/trace', {}, 4500);
    if (!res.ok) return null;
    const text = await res.text();
    const map = {};
    for (const line of text.split(/\r?\n/)) {
      const idx = line.indexOf('=');
      if (idx > 0) map[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
    }
    return { ip: map.ip || '', loc: map.loc || '', colo: map.colo || '', http: map.http || '', warp: map.warp || 'off', tls: map.tls || '' };
  } catch { return null; }
}

async function probeAllGlobalGeoSources() {
  const endpoints = [
    async () => {
      const res = await vpnFetchWithTimeout('https://ipwho.is/', {}, 5000);
      if (!res.ok) return null;
      const d = await res.json();
      if (d?.success === false || !d?.ip) return null;
      return {
        ip: String(d.ip || ''), country: String(d.country || ''), countryCode: String(d.country_code || '').toUpperCase(),
        region: String(d.region || ''), city: String(d.city || ''),
        isp: String(d.connection?.isp || ''), org: String(d.connection?.org || ''),
        asn: d.connection?.asn ? `AS${d.connection.asn}` : '', timezone: String(d.timezone?.id || ''), provider: 'ipwho.is',
      };
    },
    async () => {
      const res = await vpnFetchWithTimeout('https://ipapi.co/json/', {}, 5000);
      if (!res.ok) return null;
      const d = await res.json();
      if (!d?.ip || d?.error) return null;
      return {
        ip: String(d.ip || ''), country: String(d.country_name || ''), countryCode: String(d.country_code || '').toUpperCase(),
        region: String(d.region || ''), city: String(d.city || ''),
        isp: String(d.org || ''), org: String(d.org || ''), asn: String(d.asn || ''), timezone: String(d.timezone || ''), provider: 'ipapi.co',
      };
    },
    async () => {
      const res = await vpnFetchWithTimeout('https://ipinfo.io/json', {}, 5000);
      if (!res.ok) return null;
      const d = await res.json();
      if (!d?.ip) return null;
      const orgRaw = String(d.org || '');
      const asnMatch = orgRaw.match(/^(AS\d+)\s*(.*)$/i);
      return {
        ip: String(d.ip || ''), country: String(d.country || ''), countryCode: String(d.country || '').toUpperCase(),
        region: String(d.region || ''), city: String(d.city || ''),
        isp: asnMatch ? asnMatch[2] : orgRaw, org: orgRaw, asn: asnMatch ? asnMatch[1].toUpperCase() : '', timezone: String(d.timezone || ''), provider: 'ipinfo.io',
      };
    },
  ];
  const results = await Promise.all(endpoints.map((fn) => fn().catch(() => null)));
  return results.filter((r) => r && r.ip);
}

async function probeDomesticGeo() {
  try {
    const res = await vpnFetchWithTimeout('https://myip.ipip.net/json', {}, 4000);
    if (res.ok) {
      const d = await res.json();
      if (d?.ret === 'ok' && d?.data?.ip) {
        const parts = Array.isArray(d.data.location) ? d.data.location.filter(Boolean) : [];
        const isp = parts.length >= 4 ? parts[parts.length - 1] : '';
        const loc = (isp ? parts.slice(0, -1) : parts).join(' · ') || '中国';
        return { ip: String(d.data.ip), location: loc, isp: String(isp), provider: 'ipip.net' };
      }
    }
  } catch {}
  return null;
}

async function probeIpv4Only() {
  try {
    const res = await vpnFetchWithTimeout('https://api4.ipify.org?format=json', {}, 3500);
    if (res.ok) {
      const d = await res.json();
      if (d?.ip && isVpnIpv4(String(d.ip))) return String(d.ip).trim();
    }
  } catch {}
  return '';
}

async function probeIpv6Support() {
  try {
    const res = await vpnFetchWithTimeout('https://api6.ipify.org?format=json', {}, 3000);
    if (res.ok) {
      const d = await res.json();
      if (d?.ip && isVpnIpv6(String(d.ip))) {
        return { supported: true, ip: String(d.ip).trim() };
      }
    }
  } catch {}
  return { supported: false, ip: '' };
}

async function probeVpnGeolocation() {
  const [globalSources, cfTrace, domesticGeo, ipv6Direct] = await Promise.all([
    probeAllGlobalGeoSources(),
    probeCloudflareTrace(),
    probeDomesticGeo(),
    probeIpv6Support(),
  ]);
  const allGlobalIps = [...globalSources.map((s) => s.ip), cfTrace?.ip].filter(Boolean);
  let ipv4 = allGlobalIps.find((ip) => isVpnIpv4(ip)) || '';
  if (!ipv4) ipv4 = await probeIpv4Only();
  const detectedIpv6 = (ipv6Direct.supported ? ipv6Direct.ip : '') || allGlobalIps.find((ip) => isVpnIpv6(ip)) || '';
  const ipv6 = { supported: Boolean(detectedIpv6), ip: detectedIpv6 };

  // Prefer a source that has full metadata (country/isp/asn), enriching with canonical ipv4 if available
  const primaryGeo = globalSources.find((s) => isVpnIpv4(s.ip) && s.asn) || globalSources[0] || null;
  const globalGeo = primaryGeo ? { ...primaryGeo, ip: ipv4 || primaryGeo.ip } : null;
  const crossSources = [
    ...globalSources.map((s) => ({
      provider: s.provider,
      ip: s.ip,
      loc: [s.countryCode, s.city].filter(Boolean).join(' · ') || s.country || '--',
      countryCode: s.countryCode,
    })),
    ...(cfTrace?.ip ? [{
      provider: 'Cloudflare',
      ip: cfTrace.ip,
      loc: [cfTrace.loc, cfTrace.colo].filter(Boolean).join(' · ') || '--',
      countryCode: cfTrace.loc,
    }] : []),
  ];
  const quality = classifyVpnIpQuality(globalGeo, cfTrace, domesticGeo, crossSources, ipv6);
  return {
    global: globalGeo,
    ipv4,
    cfTrace,
    domestic: domesticGeo,
    ipv6,
    crossSources,
    routingMode: quality.routingMode,
    quality: {
      ipType: quality.ipType,
      riskLevel: quality.riskLevel,
      isDatacenter: quality.isDatacenter,
      mismatch: quality.mismatch,
      notes: quality.notes,
    },
  };
}

async function probeVpnSpeed() {
  let downloadMbps = null;
  let downloadMs = null;
  let downloadBytes = 0;
  let downloadSource = '';

  // TCP/HTTP2 congestion-window warmup so first speed burst isn't penalized by cold start
  await vpnFetchWithTimeout('https://speed.cloudflare.com/__down?bytes=500000', { method: 'GET' }, 5000)
    .then((r) => (r.ok ? r.arrayBuffer() : null))
    .catch(() => null);

  const downCandidates = [
    { source: 'Cloudflare', url: 'https://speed.cloudflare.com/__down?bytes=5000000' },
    { source: 'Cloudflare', url: 'https://speed.cloudflare.com/__down?bytes=2000000' },
    { source: 'jsDelivr CDN', url: 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js' },
  ];

  for (const item of downCandidates) {
    try {
      const t0 = performance.now();
      const res = await vpnFetchWithTimeout(item.url, { method: 'GET' }, 12000);
      if (!res.ok) continue;
      const buf = await res.arrayBuffer();
      const elapsedMs = Math.max(1, performance.now() - t0);
      if (buf.byteLength < 100_000) continue;
      downloadBytes = buf.byteLength;
      downloadMs = Math.round(elapsedMs);
      downloadMbps = Number(((downloadBytes * 8) / (elapsedMs / 1000) / 1_000_000).toFixed(1));
      downloadSource = item.source;
      break;
    } catch { /* try fallback */ }
  }

  let warmMbps = null;
  if (downloadSource === 'Cloudflare') {
    try {
      const t0 = performance.now();
      const res = await vpnFetchWithTimeout('https://speed.cloudflare.com/__down?bytes=2000000', { method: 'GET' }, 10000);
      if (res.ok) {
        const buf = await res.arrayBuffer();
        const elapsedMs = Math.max(1, performance.now() - t0);
        if (buf.byteLength >= 100_000) {
          warmMbps = Number(((buf.byteLength * 8) / (elapsedMs / 1000) / 1_000_000).toFixed(1));
        }
      }
    } catch { /* optional */ }
  }

  let concurrencyMs = null;
  let concurrencyOk = 0;
  try {
    const burstUrls = [
      'https://www.google.com/generate_204',
      'https://www.youtube.com/generate_204',
      'https://github.com/favicon.ico',
      'https://www.cloudflare.com/cdn-cgi/trace',
    ];
    const t0 = performance.now();
    const resList = await Promise.all(burstUrls.map((u) => vpnFetchWithTimeout(u, { method: 'GET' }, 4500).then((r) => r.ok || r.status === 204).catch(() => false)));
    concurrencyOk = resList.filter(Boolean).length;
    concurrencyMs = Math.round(performance.now() - t0);
  } catch {}

  return {
    downloadMbps,
    downloadMs,
    downloadBytes,
    downloadSource,
    uploadMbps: warmMbps,
    uploadMs: null,
    uploadBytes: 0,
    uploadSource: warmMbps != null ? '持续吞吐' : '',
    concurrencyMs,
    concurrencyOk,
  };
}

