export const ADBLOCK_SAFETY_RULE_START = 199000;
export const ADBLOCK_ALLOW_RULE_START = 200000;
export const ADBLOCK_CUSTOM_RULE_START = 210000;
export const ADBLOCK_MAX_CUSTOM_DNR = 1200;
export const ADBLOCK_ALL_RULESETS = [
  'ads_core',
  'privacy_strict',
  'china_ads',
  'annoyances_cookies',
  'video_ads',
];

export const ADBLOCK_RESOURCE_TYPES = [
  'sub_frame', 'script', 'image', 'stylesheet', 'object',
  'xmlhttprequest', 'ping', 'media', 'font', 'websocket', 'other',
];

const PROTECTED_SUBTREE_DOMAINS = [
  'x.com', 'twitter.com', 'twimg.com',
  'challenges.cloudflare.com', 'arkoselabs.com', 'funcaptcha.com', 'hcaptcha.com', 'recaptcha.net',
  'accounts.google.com', 'gstatic.com', 'googleapis.com', 'googleusercontent.com',
  'icloud.com', 'login.microsoftonline.com',
  'github.com', 'githubusercontent.com',
  'openai.com', 'chatgpt.com', 'claude.ai', 'anthropic.com',
  'pinimg.com', 'pinterest.com', 'reddit.com', 'redditstatic.com',
  'discord.com', 'discordapp.com',
  'ytimg.com', 'googlevideo.com', 'hdslb.com', 'zhimg.com', 'seiue.com',
  'stripe.com', 'paypal.com',
  'jsdelivr.net', 'unpkg.com', 'cdnjs.cloudflare.com',
  'byteoversea.com',
];

const PROTECTED_EXACT_DOMAINS = new Set([
  'google.com', 'youtube.com', 'apple.com', 'microsoft.com', 'live.com',
  'cloudflare.com', 'amazonaws.com', 'cloudfront.net', 'fastly.net', 'akamaized.net',
  'bilibili.com', 'zhihu.com', 'baidu.com', 'qq.com', 'taobao.com', 'tmall.com', 'jd.com',
  'facebook.com', 'instagram.com',
]);

const SAFETY_ALLOW_DOMAINS = [
  'x.com', 'twitter.com', 'twimg.com',
  'challenges.cloudflare.com', 'arkoselabs.com', 'funcaptcha.com', 'hcaptcha.com', 'recaptcha.net',
  'accounts.google.com', 'login.microsoftonline.com',
  's.pinimg.com', 'jsdelivr.net', 'unpkg.com', 'cdnjs.cloudflare.com', 'gstatic.com',
  'stripe.com', 'paypal.com', 'byteoversea.com',
];

const SAFETY_AUTH_FRAME_DOMAINS = [
  'challenges.cloudflare.com', 'arkoselabs.com', 'funcaptcha.com', 'hcaptcha.com', 'recaptcha.net',
  'accounts.google.com', 'login.microsoftonline.com',
];

export function isProtectedSafeDomain(rawDomain) {
  const domain = String(rawDomain || '').trim().toLowerCase().replace(/^\.+|\.+$/g, '').replace(/^www\./, '');
  if (!domain || !domain.includes('.')) return false;
  if (PROTECTED_EXACT_DOMAINS.has(domain)) return true;
  return PROTECTED_SUBTREE_DOMAINS.some((safe) => domain === safe || domain.endsWith(`.${safe}`));
}

export function extractDomainFromPattern(pattern) {
  const raw = String(pattern || '').trim();
  if (!raw) return '';
  let candidate = '';
  if (raw.startsWith('||')) {
    candidate = raw.slice(2).split(/[\/^*:?&]/)[0];
  } else {
    const stripped = raw.replace(/^\|+/, '');
    if (stripped.includes('://')) {
      try {
        candidate = new URL(stripped).hostname;
      } catch {
        candidate = stripped.split('://')[1]?.split(/[\/^*:?&]/)[0] || '';
      }
    }
  }
  const clean = candidate.trim().toLowerCase().replace(/^\*\./, '').replace(/^\.+|\.+$/g, '');
  return clean.includes('.') && /^[a-z0-9.-]+$/.test(clean) ? clean : '';
}

export function buildSafetyAllowRules() {
  return [
    {
      id: ADBLOCK_SAFETY_RULE_START,
      priority: 200,
      action: { type: 'allow' },
      condition: {
        requestDomains: [...SAFETY_ALLOW_DOMAINS],
        resourceTypes: ['main_frame', ...ADBLOCK_RESOURCE_TYPES],
      },
    },
    {
      id: ADBLOCK_SAFETY_RULE_START + 1,
      priority: 200,
      action: { type: 'allowAllRequests' },
      condition: {
        requestDomains: [...SAFETY_AUTH_FRAME_DOMAINS],
        resourceTypes: ['main_frame', 'sub_frame'],
      },
    },
  ];
}

export function buildSiteAllowDnrRules(host, baseId, priority = 100) {
  const cleanHost = String(host || '').trim().toLowerCase().replace(/^www\./, '');
  if (!cleanHost || !cleanHost.includes('.')) return [];
  return [
    {
      id: baseId,
      priority,
      action: { type: 'allowAllRequests' },
      condition: {
        requestDomains: [cleanHost],
        resourceTypes: ['main_frame', 'sub_frame'],
      },
    },
    {
      id: baseId + 1,
      priority,
      action: { type: 'allow' },
      condition: {
        initiatorDomains: [cleanHost],
        resourceTypes: ADBLOCK_RESOURCE_TYPES,
      },
    },
  ];
}

export function sanitizeSubscribedRules(rulesText) {
  const out = [];
  const seen = new Set();
  for (const rawLine of String(rulesText || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('!') || line.startsWith('[') || seen.has(line)) continue;
    if (/^@@\|\|[a-z0-9.-]+\^?(?:\$[a-z0-9,~=._|-]+)?$/i.test(line)) {
      seen.add(line);
      out.push(line);
      continue;
    }
    if (/^\|\|[a-z0-9.-]+\^$/i.test(line)) {
      const domain = extractDomainFromPattern(line);
      if (!domain || isProtectedSafeDomain(domain)) continue;
      seen.add(line);
      out.push(line);
      continue;
    }
    if (line.includes('##') && !line.includes('#@#') && !line.includes('#?#') && !line.includes('+js(')) {
      const idx = line.indexOf('##');
      const domainsPart = line.slice(0, idx).trim().toLowerCase();
      const selector = line.slice(idx + 2).trim();
      if (!domainsPart || !selector) continue;
      if (!/^[a-z0-9.,~-]+$/.test(domainsPart) || !/^[a-zA-Z0-9_#.,\s>~+\[\]="':-]+$/.test(selector)) continue;
      const targetDomains = domainsPart.split(',').map((d) => d.trim()).filter((d) => d && !d.startsWith('~'));
      if (!targetDomains.length || targetDomains.some((d) => isProtectedSafeDomain(d))) continue;
      const lowerSel = selector.toLowerCase();
      if (lowerSel.includes('placementtracking')) continue;
      seen.add(line);
      out.push(line);
    }
  }
  return out.join('\n');
}

export function parseAbpNetworkRules(rulesText, options = {}) {
  const startId = Number.isInteger(options.startId) ? options.startId : ADBLOCK_CUSTOM_RULE_START;
  const maxRules = Number.isInteger(options.maxRules) ? Math.max(0, options.maxRules) : ADBLOCK_MAX_CUSTOM_DNR;
  const defaultThirdParty = Boolean(options.defaultThirdParty);
  const rules = [];
  const seen = new Set();
  const typeMap = {
    script: 'script',
    image: 'image',
    stylesheet: 'stylesheet',
    subdocument: 'sub_frame',
    xmlhttprequest: 'xmlhttprequest',
    ping: 'ping',
    media: 'media',
    font: 'font',
    websocket: 'websocket',
    other: 'other',
  };
  for (const rawLine of String(rulesText || '').split(/\r?\n/)) {
    if (rules.length >= maxRules) break;
    const line = rawLine.trim();
    if (!line || line.startsWith('!') || line.startsWith('[') || line.includes('##') || line.includes('#@#') || line.includes('#?#')) continue;
    const isAllow = line.startsWith('@@');
    const body = isAllow ? line.slice(2) : line;
    const dollarIdx = body.indexOf('$');
    const pattern = (dollarIdx >= 0 ? body.slice(0, dollarIdx) : body).trim();
    const optsRaw = dollarIdx >= 0 ? body.slice(dollarIdx + 1) : '';
    if (!pattern || pattern.startsWith('/')) continue;

    const condition = { resourceTypes: ADBLOCK_RESOURCE_TYPES };
    let hasExplicitDomainType = false;
    if (optsRaw) {
      const opts = optsRaw.split(',').map((o) => o.trim().toLowerCase()).filter(Boolean);
      const types = [];
      let unsupported = false;
      for (const opt of opts) {
        if (opt === 'third-party' || opt === '3p') {
          condition.domainType = 'thirdParty';
          hasExplicitDomainType = true;
        } else if (opt === '~third-party' || opt === '1p' || opt === 'first-party') {
          condition.domainType = 'firstParty';
          hasExplicitDomainType = true;
        } else if (typeMap[opt]) {
          types.push(typeMap[opt]);
        } else if (opt.startsWith('domain=')) {
          const parts = opt.slice(7).split('|').map((d) => d.trim()).filter(Boolean);
          const includeDoms = parts.filter((d) => !d.startsWith('~'));
          const excludeDoms = parts.filter((d) => d.startsWith('~')).map((d) => d.slice(1)).filter(Boolean);
          if (includeDoms.length) condition.initiatorDomains = includeDoms.slice(0, 20);
          if (excludeDoms.length) condition.excludedInitiatorDomains = excludeDoms.slice(0, 20);
        } else if (opt === 'important' || opt === 'all') {
          // supported modifier
        } else {
          unsupported = true;
          break;
        }
      }
      if (unsupported) continue;
      if (types.length) condition.resourceTypes = types;
    }
    if (defaultThirdParty && !isAllow && !hasExplicitDomainType) {
      condition.domainType = 'thirdParty';
    }

    if (/^\|\|[a-z0-9.-]+\^?$/i.test(pattern)) {
      const domain = pattern.replace(/^\|\|/, '').replace(/\^$/, '').toLowerCase();
      if (!domain.includes('.') || seen.has(`${isAllow ? 'a' : 'b'}:${domain}`)) continue;
      if (!isAllow && isProtectedSafeDomain(domain)) continue;
      seen.add(`${isAllow ? 'a' : 'b'}:${domain}`);
      condition.requestDomains = [domain];
    } else if (/^[|\w*./:?&=_-]{3,200}$/.test(pattern)) {
      const filterDomain = extractDomainFromPattern(pattern);
      if (!isAllow && filterDomain && isProtectedSafeDomain(filterDomain)) continue;
      if (seen.has(`${isAllow ? 'a' : 'b'}:${pattern}`)) continue;
      seen.add(`${isAllow ? 'a' : 'b'}:${pattern}`);
      condition.urlFilter = pattern;
    } else {
      continue;
    }

    rules.push({
      id: startId + rules.length,
      priority: isAllow ? 50 : 10,
      action: { type: isAllow ? 'allow' : 'block' },
      condition,
    });
  }
  return rules;
}

export async function fetchGithubAdblockRules() {
  const sources = [
    {
      name: 'anti-AD',
      urls: [
        'https://cdn.jsdelivr.net/gh/privacy-protection-tools/anti-AD@master/anti-ad-easylist.txt',
        'https://raw.githubusercontent.com/privacy-protection-tools/anti-AD/master/anti-ad-easylist.txt',
      ],
      limit: 650,
    },
    {
      name: 'CJX Annoyance',
      urls: [
        'https://cdn.jsdelivr.net/gh/cjx82630/cjxlist@master/cjx-annoyance.txt',
        'https://raw.githubusercontent.com/cjx82630/cjxlist/master/cjx-annoyance.txt',
      ],
      limit: 250,
    },
  ];
  const collected = [];
  const fetchedSources = [];
  for (const src of sources) {
    let text = '';
    for (const url of src.urls) {
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(7000) });
        if (res.ok) {
          text = await res.text();
          break;
        }
      } catch {}
    }
    if (!text) continue;
    fetchedSources.push(src.name);
    const sanitized = sanitizeSubscribedRules(text).split('\n').filter(Boolean);
    collected.push(...sanitized.slice(0, src.limit));
  }
  if (!fetchedSources.length) {
    throw new Error('无法连接 GitHub / jsDelivr 镜像，已继续使用本地离线规则');
  }
  return { sources: fetchedSources, rules: [...new Set(collected)] };
}
