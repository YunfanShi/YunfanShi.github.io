'use client';

import Link from 'next/link';
import { useLanguage } from '@/components/language-provider';

const GITHUB_RELEASE_BASE = 'https://github.com/YunfanShi/JackYun/releases/download/v0.4.10';
const LIVE_PRODUCTS_URL = 'https://jackyun.top/products';

const PRODUCTS = [
  {
    id: 'macos',
    badge: 'macOS · v0.4.10',
    tone: 'bg-blue-500/18 text-blue-400',
    icon: 'laptop_mac',
    titleZh: 'JackYun Desktop',
    titleEn: 'JackYun Desktop',
    taglineZh: 'Apple Silicon 原生旗舰工作台，本地优先 SQLite 引擎',
    taglineEn: 'Native Apple Silicon flagship workspace with local-first SQLite',
    highlightsZh: [
      'SQLite WAL + FTS5 中英文毫秒级全文检索、7 天回收站与智能合并撤销',
      'LM Studio / Ollama / MLX 本地 AI（瞬断重试、上下文预算裁剪、AI 悬浮快问）',
      '双轨等功率 Crossfade 音乐工作室、物理媒体键接管与 macOS 菜单栏常驻微控',
      '课表灵动岛、7 大娱乐防分心词库与 12 款官方插件生态',
    ],
    highlightsEn: [
      'SQLite WAL + FTS5 trigram search, 7-day trash, and 1-click merge undo',
      'Local AI gateway (LM Studio / Ollama / MLX) with retry and token budget guard',
      'Dual-deck Crossfade Music Studio, media keys, and macOS menu bar tray',
      'Dynamic Timetable Island, focus blocklists, and 12 official plugins',
    ],
    primaryHref: `${GITHUB_RELEASE_BASE}/JackYun-Desktop-0.4.10-macos-arm64.dmg`,
    primaryLabelZh: '下载 macOS DMG',
    primaryLabelEn: 'Download DMG',
    external: true,
  },
  {
    id: 'lan-mobile',
    badge: 'LAN /m · v0.4.10',
    tone: 'bg-indigo-500/18 text-indigo-400',
    icon: 'smartphone',
    titleZh: 'Mac LAN 本地服务器 & 移动端 /m',
    titleEn: 'Mac LAN Server & Mobile /m',
    taglineZh: '把 Mac 变成局域网 / 热点私人服务器，手机扫码秒变原生 App',
    taglineEn: 'Turn your Mac into a Wi-Fi / Hotspot server with a dedicated /m mobile app',
    highlightsZh: [
      '自动屏蔽虚拟机与 VPN 虚拟网卡，精准识别个人热点与真实 Wi-Fi，多网一键切码',
      '专属 5-Tab 商业移动端 /m：今日节奏、错题闪卡、AI 对话、专注与 Mac 音乐遥控',
      '64 MB 流式文件快传（带进度与速率）、跨设备剪贴板接力、拍照直传 CUE',
      '2s→15s 指数退避自动重连、弱网降级保护、离线读缓存与断网自动补传队列',
    ],
    highlightsEn: [
      'Filters VM/VPN interfaces and ranks Personal Hotspot & Wi-Fi automatically',
      'Native-feel 5-tab /m app: Today, CUE Flashcards, AI, Focus + Music Remote',
      '64 MB streaming file transfer with progress, clipboard relay & camera-to-CUE',
      'Exponential-backoff auto-reconnect, weak-network mode & offline sync queue',
    ],
    primaryHref: '/m',
    primaryLabelZh: '立即打开 /m 移动版',
    primaryLabelEn: 'Open /m App',
    external: false,
  },
  {
    id: 'scanner',
    badge: 'macOS Native · CoreML',
    tone: 'bg-sky-500/18 text-sky-400',
    icon: 'document_scanner',
    titleZh: 'JackYun Scanner',
    titleEn: 'JackYun Scanner',
    taglineZh: 'Swift + Metal + CoreML Neural Engine 试卷扫描与错题提取',
    taglineEn: 'Native Swift + Metal + CoreML document scanner & mistake extractor',
    highlightsZh: [
      '内置 DocAligner LCNet100 深度学习四角识别，浅桌/斜拍/阴影稳锁纸边',
      '画布框选错题一键直推 JackYun CUE，打通「纸面试卷 → 错题复习」闭环',
      '试卷页码自动识别与缺页提醒、微信小文件压缩 PDF、15 步无损撤销重做',
      '支持手机扫码变身 4K 无线高拍仪，连入自动休眠电脑镜头',
    ],
    highlightsEn: [
      'DocAligner LCNet100 CoreML corner detection on Apple Neural Engine',
      'Drag-marquee mistake crop directly into JackYun CUE bank with OCR',
      'Missing page detection, WeChat compact PDF mode & 15-step Undo/Redo',
      'Wireless phone companion camera with automatic Mac camera standby',
    ],
    primaryHref: '/plugins',
    primaryLabelZh: '前往插件中心启用',
    primaryLabelEn: 'Open Plugins',
    external: false,
  },
  {
    id: 'android',
    badge: 'Android · v0.4.10',
    tone: 'bg-emerald-500/18 text-emerald-400',
    icon: 'android',
    titleZh: 'JackYun Android 客户端',
    titleEn: 'JackYun Android App',
    taglineZh: '手机 / 折叠屏 / 平板通用，支持云端与 Mac LAN 双模式',
    taglineEn: 'Phone, foldable & tablet APK with Cloud + Mac LAN dual modes',
    highlightsZh: [
      '内置 Bonjour 与个人热点并发探测，屏蔽 mDNS 的校园网也能 1 秒找到 Mac',
      '切 Wi-Fi / 个人热点自动追回 Mac 新 IP，离线守护页支持倒计时自动重连',
      '手机连接自动进入 /m 原生界面，平板自动展开多栏工作台，支持专注防息屏',
    ],
    highlightsEn: [
      'Bonjour + Personal Hotspot fast-probe works even on restricted campus Wi-Fi',
      'Auto-rediscovers Mac IP on Wi-Fi/Hotspot switches with auto-reconnect',
      'Phone routes to /m, tablets get full multi-pane workspace + keep-awake',
    ],
    primaryHref: `${GITHUB_RELEASE_BASE}/JackYun-Android-0.4.10-universal.apk`,
    primaryLabelZh: '下载 Android APK',
    primaryLabelEn: 'Download APK',
    external: true,
  },
  {
    id: 'companion',
    badge: 'Chrome / Edge · v2.8.0',
    tone: 'bg-purple-500/18 text-purple-400',
    icon: 'extension',
    titleZh: 'JackYun Companion 扩展',
    titleEn: 'JackYun Companion Extension',
    taglineZh: 'ChatGPT 费曼分屏工作台、Obsidian Glass 专注拦截与净网护航',
    taglineEn: 'ChatGPT Feynman split workbench, Obsidian Glass focus shield & adblock',
    highlightsZh: [
      'ChatGPT 右侧沉浸式费曼复习分屏：防剧透遮罩、采分点标绿/标红、[[JY:]] 折叠',
      '统一 Obsidian Glass 专注拦截遮罩，支持长按 2 秒应急放行与分心计数',
      '本地净网拦截、有效学习时长统计与 SEIUE 希悦课表桥接',
    ],
    highlightsEn: [
      'ChatGPT Feynman split workbench with spoiler shield & marking-point grading',
      'Unified Obsidian Glass focus block overlay with 2s hold emergency bypass',
      'Local ad/tracker blocking, active study timer & SEIUE timetable bridge',
    ],
    primaryHref: '/downloads/jackyun-companion-v2.8.0.zip',
    primaryLabelZh: '下载 Companion v2.8.0',
    primaryLabelEn: 'Download Extension',
    external: true,
  },
  {
    id: 'pwa',
    badge: 'Web / PWA · v0.4.10',
    tone: 'bg-amber-500/18 text-amber-400',
    icon: 'devices',
    titleZh: 'Web 自托管版 & PWA',
    titleEn: 'Web Self-Hosted & PWA',
    taglineZh: '任意浏览器即开即用、Docker / NAS 自托管与全平台 PWA',
    taglineEn: 'Installable PWA and cross-platform Node / Docker self-hosted bundle',
    highlightsZh: [
      '跨平台自托管压缩包 jackyun-web-0.4.7.tar.gz，一条命令在任意主机启动',
      '支持 iOS / iPadOS / macOS / Android 浏览器添加至主屏幕全屏运行',
      '与桌面端共享本地 SQLite (WAL + FTS5)、AI 桥接与 GitHub 插件市场',
    ],
    highlightsEn: [
      'Cross-platform self-hosted jackyun-web-0.4.7.tar.gz bundle',
      'Installable standalone PWA across iOS, iPadOS, macOS & Android',
      'Shares SQLite (WAL + FTS5), AI bridge, and GitHub plugin registry',
    ],
    primaryHref: `${GITHUB_RELEASE_BASE}/jackyun-web-0.4.10.tar.gz`,
    primaryLabelZh: '下载 Web 自托管包',
    primaryLabelEn: 'Download Web Bundle',
    external: true,
  },
  {
    id: 'watch',
    badge: 'HUAWEI WATCH 4 · v3.4.0',
    tone: 'bg-cyan-500/18 text-cyan-400',
    icon: 'watch',
    titleZh: 'JackYun Watch 手表端',
    titleEn: 'JackYun Watch',
    taglineZh: 'Obsidian Glass OLED 圆屏端 · 课表闹钟、Mac 局域网遥控与离线公式阅读',
    taglineEn: 'Obsidian Glass OLED watch app with timetable alarms & Mac Mesh remote',
    highlightsZh: [
      'v3.4.0 全新 Obsidian Glass OLED 视觉，圆屏首页优先展示下节课程与逐秒倒计时',
      '接入 Mac Platform Mesh（:45820）：抬腕遥控 Mac 音乐播放与一键开启专注守护',
      '上下课系统闹钟 + 离线 KaTeX 数学公式、流式 AI 问答与原生书架阅读器',
    ],
    highlightsEn: [
      'v3.4.0 Obsidian Glass OLED UI with round-screen next-class countdown',
      'Mac Platform Mesh (:45820) remote for music playback and Focus Guard',
      'Exact class alarms, offline KaTeX math, streaming AI & native reader',
    ],
    primaryHref: 'https://jackyun.top/products#watch',
    primaryLabelZh: '查看 Watch 3.4.0 与下载',
    primaryLabelEn: 'Get Watch 3.4.0',
    external: true,
  },
];

export default function DesktopProductsPanel() {
  const { lang } = useLanguage();
  const isEn = lang === 'en';
  const isLocalDesktop =
    typeof window !== 'undefined' &&
    process.env.NEXT_PUBLIC_JACKYUN_DESKTOP === '1' &&
    (window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost');

  const liveProductsHref = (hash = '') => `${LIVE_PRODUCTS_URL}${hash}`;

  return (
    <div className="space-y-5">
      {/* Hero Banner */}
      <section className="relative overflow-hidden rounded-3xl border border-[var(--card-border)] bg-[var(--card)] p-6">
        <div className="pointer-events-none absolute -right-14 -top-14 h-44 w-44 rounded-full bg-indigo-500/15 blur-3xl" />
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div className="max-w-xl">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-500/15 px-3 py-1 text-[11px] font-semibold text-blue-400">
              JackYun Product Family · v0.4.10
            </span>
            <h2 className="mt-3 text-xl font-bold tracking-tight text-[var(--foreground)]">
              {isEn ? 'One Learning Space, Native on Every Device' : '同一个学习空间，原生陪伴你的每一台设备'}
            </h2>
            <p className="mt-1.5 text-sm leading-6 text-[var(--muted-foreground)]">
              {isEn
                ? 'macOS Desktop, Mac LAN Server & Mobile, JackYun Scanner, Android, Companion Extension, Web & Watch — unified under Obsidian Glass.'
                : '从 macOS 旗舰桌面端、Mac 局域网移动端、JackYun Scanner，到 Android、ChatGPT 费曼扩展与手表端，全端统一 Obsidian Glass 视觉语言与本地优先数据同步。'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <a
              href={liveProductsHref()}
              target={isLocalDesktop ? undefined : '_blank'}
              rel={isLocalDesktop ? undefined : 'noopener noreferrer'}
              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--foreground)] px-4 py-2 text-xs font-semibold text-[var(--background)] transition-opacity hover:opacity-90"
            >
              <span className="material-icons-round text-sm">open_in_new</span>
              <span>{isEn ? 'Open jackyun.top/products' : '打开在线产品展示页'}</span>
            </a>
            <a
              href="https://github.com/YunfanShi/JackYun/releases/latest"
              target={isLocalDesktop ? undefined : '_blank'}
              rel={isLocalDesktop ? undefined : 'noopener noreferrer'}
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--card-border)] bg-[var(--background)]/60 px-4 py-2 text-xs font-medium text-[var(--foreground)] hover:border-[var(--foreground)]/30"
            >
              <span>GitHub Releases ↗</span>
            </a>
          </div>
        </div>
      </section>

      {/* Product Family Grid */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {PRODUCTS.map((item) => (
          <article
            key={item.id}
            className="flex flex-col justify-between rounded-2xl border border-[var(--card-border)] bg-[var(--card)] p-5 transition-colors hover:border-[var(--foreground)]/20"
          >
            <div>
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${item.tone}`}>
                    <span className="material-icons-round text-[22px]">{item.icon}</span>
                  </div>
                  <div>
                    <h3 className="text-[15px] font-semibold text-[var(--foreground)]">
                      {isEn ? item.titleEn : item.titleZh}
                    </h3>
                    <span className="text-[11px] font-medium text-[var(--muted-foreground)]">{item.badge}</span>
                  </div>
                </div>
              </div>
              <p className="mt-3 text-xs font-medium text-[var(--foreground)]/85">
                {isEn ? item.taglineEn : item.taglineZh}
              </p>
              <ul className="mt-3 space-y-1.5 text-xs leading-5 text-[var(--muted-foreground)]">
                {(isEn ? item.highlightsEn : item.highlightsZh).map((line, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--foreground)]/35" />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="mt-4 flex items-center justify-between border-t border-[var(--card-border)]/70 pt-3.5">
              {item.external ? (
                <a
                  href={item.primaryHref}
                  download={item.primaryHref.endsWith('.zip') ? '' : undefined}
                  target={isLocalDesktop || item.primaryHref.endsWith('.zip') ? undefined : '_blank'}
                  rel={isLocalDesktop || item.primaryHref.endsWith('.zip') ? undefined : 'noopener noreferrer'}
                  className="inline-flex items-center gap-1 rounded-full bg-[var(--foreground)]/10 px-3.5 py-1.5 text-xs font-semibold text-[var(--foreground)] transition-colors hover:bg-[var(--foreground)]/18"
                >
                  <span>{isEn ? item.primaryLabelEn : item.primaryLabelZh}</span>
                  <span aria-hidden="true">↗</span>
                </a>
              ) : (
                <Link
                  href={item.primaryHref}
                  className="inline-flex items-center gap-1 rounded-full bg-[var(--foreground)]/10 px-3.5 py-1.5 text-xs font-semibold text-[var(--foreground)] transition-colors hover:bg-[var(--foreground)]/18"
                >
                  <span>{isEn ? item.primaryLabelEn : item.primaryLabelZh}</span>
                  <span aria-hidden="true">→</span>
                </Link>
              )}
              <a
                href={liveProductsHref(`#${item.id}`)}
                target={isLocalDesktop ? undefined : '_blank'}
                rel={isLocalDesktop ? undefined : 'noopener noreferrer'}
                className="text-[11px] text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
              >
                {isEn ? 'Details' : '详细介绍'} ↗
              </a>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
