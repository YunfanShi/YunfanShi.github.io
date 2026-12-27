'use client';

import Link from 'next/link';
import { useLanguage } from '@/components/language-provider';

const GITHUB_RELEASE_BASE = 'https://github.com/YunfanShi/JackYun/releases/download/v0.5.10';
const LIVE_PRODUCTS_URL = 'https://jackyun.top/products';

interface ProductFeature {
  titleZh: string;
  descZh: string;
  titleEn: string;
  descEn: string;
}

interface ProductEntry {
  id: string;
  shortLabelZh: string;
  shortLabelEn: string;
  badge: string;
  tone: string;
  icon: string;
  titleZh: string;
  titleEn: string;
  taglineZh: string;
  taglineEn: string;
  features: ProductFeature[];
  primaryHref: string;
  primaryLabelZh: string;
  primaryLabelEn: string;
  external: boolean;
}

const PRODUCTS: ProductEntry[] = [
  {
    id: 'macos',
    shortLabelZh: 'Desktop',
    shortLabelEn: 'Desktop',
    badge: 'macOS · v0.5.10',
    tone: 'bg-blue-500/18 text-blue-400',
    icon: 'laptop_mac',
    titleZh: 'JackYun Desktop',
    titleEn: 'JackYun Desktop',
    taglineZh: 'Apple Silicon 旗舰工作台 · Codex 级 Harness、120fps AI 与 Edexcel 严格模考看板',
    taglineEn: 'Apple Silicon flagship workspace with Codex Harness, 120fps AI & Edexcel Exam Board',
    features: [
      {
        titleZh: 'Codex 级 Agent Harness',
        descZh: '工作区红绿 Diff 审批、检查点一键回滚与受控终端执行卡片。',
        titleEn: 'Codex Agent Harness',
        descEn: 'Workspace Unified Diff approval, 1-click checkpoint rollback & terminal cards.',
      },
      {
        titleZh: '120fps AI & DeepSeek 双胶囊',
        descZh: '段落增量 Markdown、计时思考框、⌘L 分割线、@ 引用与 Canvas ⌘K。',
        titleEn: '120fps AI & DeepSeek Pills',
        descEn: 'Incremental Markdown, stopwatch thinking, ⌘L divider, @ mentions & Canvas ⌘K.',
      },
      {
        titleZh: 'Edexcel 严格模考看板',
        descZh: '开考即锁死（不可暂停/改时）、15m/5m 预警铃声，兼容练习模式。',
        titleEn: 'Edexcel Exam Hall Board',
        descEn: 'Strict locked mock exam mode with 15m/5m alerts + flexible practice mode.',
      },
      {
        titleZh: 'SQLite WAL + FTS5 & 灵动岛',
        descZh: '毫秒级全文检索、精准歌词/课表灵动岛、7 天回收站与 12 款插件。',
        titleEn: 'SQLite WAL+FTS5 & Island',
        descEn: 'Instant full-text search, synced lyrics/timetable island & 12 official plugins.',
      },
    ],
    primaryHref: `${GITHUB_RELEASE_BASE}/JackYun-Desktop-0.5.10-macos-arm64.dmg`,
    primaryLabelZh: '下载 macOS DMG',
    primaryLabelEn: 'Download DMG',
    external: true,
  },
  {
    id: 'lan-mobile',
    shortLabelZh: 'LAN 移动端',
    shortLabelEn: 'LAN Mobile',
    badge: 'Platform Mesh · :45820',
    tone: 'bg-indigo-500/18 text-indigo-400',
    icon: 'smartphone',
    titleZh: 'Mac LAN 本地服务器 & 移动端',
    titleEn: 'Mac LAN Server & Mobile',
    taglineZh: '把 Mac 变成局域网 / 热点私人服务器，手机平板扫码直达全功能自适应工作台',
    taglineEn: 'Turn your Mac into a Wi-Fi / Hotspot server with full-feature adaptive mobile UI',
    features: [
      {
        titleZh: '全功能移动自适应 UI',
        descZh: '解锁完整工作台，配输入法自动避让底部毛玻璃 Dock 与 15 模块抽屉。',
        titleEn: 'Full Adaptive Mobile UI',
        descEn: 'Full workspace with keyboard-aware floating glass dock & 15-module drawer.',
      },
      {
        titleZh: '智能多网识别与安全硬化',
        descZh: '自动过滤 VPN/虚拟机网卡、一次性扫码 Token 与 7 天持久会话。',
        titleEn: 'Smart Network & Security',
        descEn: 'Filters VM/VPN interfaces, one-time QR token & 7-day persistent sessions.',
      },
      {
        titleZh: '64 MB 快传与实时状态',
        descZh: '双向流式传文件、跨设备剪贴板接力与右上角移动端实时动态胶囊。',
        titleEn: '64 MB Relay & Live Pill',
        descEn: 'Streaming file upload, clipboard relay & top-right live activity indicator.',
      },
      {
        titleZh: '弱网重连与离线补传',
        descZh: '2s→15s 指数退避重连、离线读缓存与断网编辑自动排队补传。',
        titleEn: 'Weak-Net Auto-Reconnect',
        descEn: 'Exponential-backoff reconnect, offline cache & queued sync recovery.',
      },
    ],
    primaryHref: '/dashboard',
    primaryLabelZh: '打开工作台',
    primaryLabelEn: 'Open Workspace',
    external: false,
  },
  {
    id: 'scanner',
    shortLabelZh: 'Scanner',
    shortLabelEn: 'Scanner',
    badge: 'Swift + Metal + CoreML',
    tone: 'bg-sky-500/18 text-sky-400',
    icon: 'document_scanner',
    titleZh: 'JackYun Scanner',
    titleEn: 'JackYun Scanner',
    taglineZh: 'Apple Silicon 原生试卷扫描仪 · CoreML 锁边、苹果扫描自动关镜与统一网关接力',
    taglineEn: 'Native Apple Silicon scanner with CoreML alignment & Continuity camera auto-sleep',
    features: [
      {
        titleZh: 'CoreML 神经引擎锁边',
        descZh: '内置 DocAligner LCNet100 模型，浅色桌面与斜拍稳锁纸张四角。',
        titleEn: 'CoreML Neural Alignment',
        descEn: 'DocAligner LCNet100 on Apple Neural Engine locks corners on light desks.',
      },
      {
        titleZh: '苹果扫描关镜 & 3m 自动休眠',
        descZh: '点击苹果原生扫描立即熄灭 Mac 镜头绿灯，3 分钟无操作自动休眠。',
        titleEn: 'Auto Camera Off & 3m Sleep',
        descEn: 'Stops Mac webcam immediately for iPhone scan + 3-minute idle auto-sleep.',
      },
      {
        titleZh: '统一 LAN 网关接力（免二次扫码）',
        descZh: '自动注册至桌面端网关，一键呼叫已连手机直接接力拍照回传。',
        titleEn: 'Unified LAN Handoff',
        descEn: 'Registers to Desktop Mesh so already-paired phones capture without re-scanning.',
      },
      {
        titleZh: '错题直推 CUE & Drive 归档',
        descZh: '15 步无损撤销重做、框选错题带 OCR 进 CUE，支持 Drive 自动归档。',
        titleEn: 'CUE Crop & Drive Sync',
        descEn: '15-step Undo/Redo, drag-crop mistake directly to CUE & Google Drive sync.',
      },
    ],
    primaryHref: '/plugins',
    primaryLabelZh: '前往插件中心启动',
    primaryLabelEn: 'Open Plugins',
    external: false,
  },
  {
    id: 'android',
    shortLabelZh: 'Android',
    shortLabelEn: 'Android',
    badge: 'Android · v0.5.10',
    tone: 'bg-emerald-500/18 text-emerald-400',
    icon: 'android',
    titleZh: 'JackYun Android 客户端',
    titleEn: 'JackYun Android App',
    taglineZh: '手机 / 折叠屏 / 平板通用原生端，支持云端与 Mac LAN 双模式无缝互联',
    taglineEn: 'Phone, foldable & tablet APK with Cloud + Mac LAN dual modes',
    features: [
      {
        titleZh: 'Bonjour + 热点并发探测',
        descZh: '校园网屏蔽 mDNS 时依然能在 1 秒内精准发现 Mac 主机。',
        titleEn: 'Bonjour + Hotspot Probe',
        descEn: 'Finds your Mac in under 1s even on mDNS-blocked campus Wi-Fi.',
      },
      {
        titleZh: '手机/平板全功能适配',
        descZh: '直达完整工作台，平板自动展开多栏布局，专注模式自动防息屏。',
        titleEn: 'Phone & Tablet Adaptive',
        descEn: 'Full workspace on phones & multi-pane tablets with focus keep-awake.',
      },
      {
        titleZh: '切网自动追回新 IP',
        descZh: 'Wi-Fi 与个人热点切换自动重寻主机，离线页支持倒计时自动重连。',
        titleEn: 'Auto IP Recovery',
        descEn: 'Auto-rediscovers Mac IP across network switches with countdown retry.',
      },
      {
        titleZh: '传输安全策略硬化',
        descZh: '公网域名强制 HTTPS，关闭系统自动云备份保护学习数据与凭证。',
        titleEn: 'Hardened Security',
        descEn: 'Enforces HTTPS for public hosts and disables cloud auto-backup.',
      },
    ],
    primaryHref: `${GITHUB_RELEASE_BASE}/JackYun-Android-0.5.10-universal.apk`,
    primaryLabelZh: '下载 Android APK',
    primaryLabelEn: 'Download APK',
    external: true,
  },
  {
    id: 'companion',
    shortLabelZh: 'Companion',
    shortLabelEn: 'Companion',
    badge: 'Chrome / Edge · v2.10.1',
    tone: 'bg-purple-500/18 text-purple-400',
    icon: 'extension',
    titleZh: 'JackYun Companion 扩展',
    titleEn: 'JackYun Companion Extension',
    taglineZh: 'ChatGPT 费曼分屏工作台、专属 CUE 对话管理与 Obsidian Glass 专注护航',
    taglineEn: 'ChatGPT Feynman split workbench, pinned CUE thread & focus shield',
    features: [
      {
        titleZh: '专属 CUE 对话绑定与重命名',
        descZh: '按 /c/<id> 锁定单一 ChatGPT 复习线程，每次派题自动跳回不丢上下文。',
        titleEn: 'Pinned CUE Thread Manager',
        descEn: 'Locks one ChatGPT /c/<id> thread with custom rename & auto-routing.',
      },
      {
        titleZh: 'A/B/C/D 档位 + OWTE 意译判分',
        descZh: '杜绝 2/2 误判与死板八股文，1–3 轮苏格拉底追问讲透再进下一题。',
        titleEn: 'A/B/C/D + OWTE Grading',
        descEn: 'Meaning-based OWTE marking with 1–3 turn Socratic follow-ups.',
      },
      {
        titleZh: '划词避让 + 浏览器 LAN 分屏',
        descZh: '划词工具条自动下移避开 ChatGPT 原生按钮，一键开启双栏伴读。',
        titleEn: 'Non-Overlapping Selection Bar',
        descEn: 'Positions below selection to clear native Ask ChatGPT + 1-click LAN split.',
      },
      {
        titleZh: '专注拦截与净网护航',
        descZh: '7 大娱乐防分心词库、长按 2 秒应急放行、广告拦截与 SEIUE 桥接。',
        titleEn: 'Focus Shield & Adblock',
        descEn: '7 entertainment blocklists, 2s emergency bypass & SEIUE timetable bridge.',
      },
    ],
    primaryHref: '/downloads/jackyun-companion-v2.10.1.zip',
    primaryLabelZh: '下载 Companion v2.10.1',
    primaryLabelEn: 'Download Extension',
    external: true,
  },
  {
    id: 'pwa',
    shortLabelZh: 'Web / PWA',
    shortLabelEn: 'Web / PWA',
    badge: 'Web / PWA · v0.5.10',
    tone: 'bg-amber-500/18 text-amber-400',
    icon: 'devices',
    titleZh: 'Web 自托管版 & PWA',
    titleEn: 'Web Self-Hosted & PWA',
    taglineZh: '任意浏览器即开即用、Docker / NAS 单包自托管与全端 PWA 安装',
    taglineEn: 'Installable PWA and cross-platform Node / Docker self-hosted bundle',
    features: [
      {
        titleZh: '跨平台单包自托管',
        descZh: 'jackyun-web-0.5.10.tar.gz 一条命令启动，适配 Windows / Linux / Docker。',
        titleEn: 'Single-Bundle Self-Host',
        descEn: 'jackyun-web-0.5.10.tar.gz starts in one command on Linux/Windows/Docker.',
      },
      {
        titleZh: '全平台 PWA 主屏安装',
        descZh: 'iOS / iPadOS / Android / 桌面浏览器一键添加主屏幕全屏运行。',
        titleEn: 'Installable Standalone PWA',
        descEn: 'Add to Home Screen across iOS, iPadOS, Android & desktop browsers.',
      },
      {
        titleZh: '共享 SQLite 与插件市场',
        descZh: '复用本地 SQLite (WAL + FTS5)、统一备份格式与 GitHub 插件库。',
        titleEn: 'Shared SQLite & Plugins',
        descEn: 'Shares WAL+FTS5 SQLite engine, unified backups & plugin registry.',
      },
      {
        titleZh: '远程访问口令鉴权',
        descZh: '支持 JACKYUN_WEB_PASSCODE 一键开启公网/内网访问保护。',
        titleEn: 'Passcode Protection',
        descEn: 'Optional JACKYUN_WEB_PASSCODE gate for secure remote deployments.',
      },
    ],
    primaryHref: `${GITHUB_RELEASE_BASE}/jackyun-web-0.5.10.tar.gz`,
    primaryLabelZh: '下载 Web 自托管包',
    primaryLabelEn: 'Download Web Bundle',
    external: true,
  },
  {
    id: 'watch',
    shortLabelZh: 'Watch',
    shortLabelEn: 'Watch',
    badge: 'HUAWEI WATCH 4 · v3.4.0',
    tone: 'bg-cyan-500/18 text-cyan-400',
    icon: 'watch',
    titleZh: 'JackYun Watch 手表端',
    titleEn: 'JackYun Watch',
    taglineZh: 'Obsidian Glass OLED 圆屏端 · 课表闹钟、Mac Platform Mesh 遥控与离线公式',
    taglineEn: 'Obsidian Glass OLED watch app with timetable alarms & Mac Mesh remote',
    features: [
      {
        titleZh: 'Obsidian Glass OLED 圆屏',
        descZh: '高对比纯黑圆屏首页，抬腕即看下节课程、教室与逐秒倒计时。',
        titleEn: 'Obsidian Glass OLED UI',
        descEn: 'High-contrast round OLED home showing next class & live countdown.',
      },
      {
        titleZh: 'Mac Platform Mesh 遥控',
        descZh: '直连 Mac :45820 网关，抬腕遥控音乐播放与一键开启专注守护。',
        titleEn: 'Mac Mesh LAN Remote',
        descEn: 'Controls Mac music playback & Focus Guard directly over :45820.',
      },
      {
        titleZh: '离线精确上下课闹钟',
        descZh: '写入系统级精确闹钟，脱离手机依然准点震动提醒。',
        titleEn: 'Exact Offline Class Alarms',
        descEn: 'System-level exact alarms work reliably even without a phone nearby.',
      },
      {
        titleZh: '离线 KaTeX 公式 & 阅读',
        descZh: '内置离线数学公式渲染、流式 AI 问答与腕上原生书架阅读器。',
        titleEn: 'Offline KaTeX & Reader',
        descEn: 'Offline math formula rendering, streaming AI & native e-reader.',
      },
    ],
    primaryHref: 'https://jackyun.top/products#watch',
    primaryLabelZh: '查看 Watch v3.4.0',
    primaryLabelEn: 'View Watch v3.4.0',
    external: true,
  },
];

export default function DesktopProductsPanel() {
  const { lang } = useLanguage();
  const isEn = lang === 'en';

  return (
    <div className="space-y-4">
      {/* Google Products Style Horizontal Icon Strip + Hero */}
      <div className="jy-glass-card rounded-[24px] p-5 md:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full bg-indigo-500/15 px-3 py-1 text-[11px] font-semibold text-indigo-300">
              <span>JackYun Product Family · v0.5.10</span>
            </div>
            <h2 className="mt-2.5 text-xl font-bold tracking-tight text-[var(--foreground)] md:text-2xl">
              {isEn ? 'Helpful study tools, built across every device' : '同一个学习空间，横跨你的每一台设备'}
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={LIVE_PRODUCTS_URL}
              target="_blank"
              rel="noreferrer"
              className="jy-spring-btn inline-flex items-center gap-1.5 rounded-full bg-[var(--foreground)] px-4 py-2 text-xs font-semibold text-[var(--background)] hover:opacity-90"
            >
              <span className="material-icons-round text-[15px]">open_in_new</span>
              {isEn ? 'Open jackyun.top/products' : '打开完整产品展示页'}
            </a>
            <a
              href="https://github.com/YunfanShi/JackYun/releases"
              target="_blank"
              rel="noreferrer"
              className="jy-spring-btn inline-flex items-center gap-1.5 rounded-full bg-[var(--foreground)]/[0.08] px-3.5 py-2 text-xs font-medium text-[var(--foreground)] hover:bg-[var(--foreground)]/[0.14]"
            >
              GitHub Releases ↗
            </a>
          </div>
        </div>

        {/* Horizontal Product Icon Jump Ribbon */}
        <div className="mt-5 flex items-center gap-2 overflow-x-auto pb-1">
          {PRODUCTS.map((item) => (
            <a
              key={item.id}
              href={`#prod-${item.id}`}
              className="group flex shrink-0 items-center gap-2 rounded-full bg-[var(--foreground)]/[0.05] px-3 py-1.5 text-xs font-medium text-[var(--muted-foreground)] transition-all hover:bg-[var(--foreground)]/[0.11] hover:text-[var(--foreground)]"
            >
              <span className={`grid h-6 w-6 place-items-center rounded-full ${item.tone}`}>
                <span className="material-icons-round text-[14px]">{item.icon}</span>
              </span>
              <span>{isEn ? item.shortLabelEn : item.shortLabelZh}</span>
            </a>
          ))}
        </div>
      </div>

      {/* Horizontal Wide Product Showcase Rows */}
      <div className="space-y-3">
        {PRODUCTS.map((item) => (
          <section
            key={item.id}
            id={`prod-${item.id}`}
            className="jy-glass-card grid grid-cols-1 items-center gap-4 rounded-[22px] p-5 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.35fr)]"
          >
            {/* Left: Identity + Tagline + Actions */}
            <div className="flex flex-col gap-3">
              <div className="flex items-center gap-3">
                <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-2xl ${item.tone}`}>
                  <span className="material-icons-round text-[20px]">{item.icon}</span>
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="truncate text-[15px] font-bold text-[var(--foreground)]">
                      {isEn ? item.titleEn : item.titleZh}
                    </h3>
                    <span className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${item.tone}`}>
                      {item.badge}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-[var(--muted-foreground)]">
                    {isEn ? item.taglineEn : item.taglineZh}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                {item.external ? (
                  <a
                    href={item.primaryHref}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-full bg-[var(--foreground)] px-3.5 py-1.5 text-[11.5px] font-semibold text-[var(--background)] transition-opacity hover:opacity-90"
                  >
                    {isEn ? item.primaryLabelEn : item.primaryLabelZh}
                    <span>↗</span>
                  </a>
                ) : (
                  <Link
                    href={item.primaryHref}
                    className="inline-flex items-center gap-1 rounded-full bg-[var(--foreground)] px-3.5 py-1.5 text-[11.5px] font-semibold text-[var(--background)] transition-opacity hover:opacity-90"
                  >
                    {isEn ? item.primaryLabelEn : item.primaryLabelZh}
                    <span>→</span>
                  </Link>
                )}
                <a
                  href={`${LIVE_PRODUCTS_URL}#${item.id === 'macos' ? 'desktop' : item.id === 'pwa' ? 'web' : item.id}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-full bg-[var(--foreground)]/[0.07] px-3 py-1.5 text-[11.5px] font-medium text-[var(--muted-foreground)] transition-colors hover:bg-[var(--foreground)]/[0.12] hover:text-[var(--foreground)]"
                >
                  {isEn ? 'Details' : '详细介绍'} ↗
                </a>
              </div>
            </div>

            {/* Right: 2x2 Horizontal Feature Cards */}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {item.features.map((feat, idx) => (
                <div
                  key={idx}
                  className="rounded-2xl bg-[var(--foreground)]/[0.04] px-3.5 py-2.5"
                >
                  <div className="text-[12px] font-semibold text-[var(--foreground)]">
                    {isEn ? feat.titleEn : feat.titleZh}
                  </div>
                  <div className="mt-0.5 text-[11px] leading-relaxed text-[var(--muted-foreground)]">
                    {isEn ? feat.descEn : feat.descZh}
                  </div>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
