'use client';

import { useEffect, useState } from 'react';

interface AndroidBridge {
  getPlatformInfo?: () => string;
  syncTheme?: (theme: string) => void;
  saveExportedFile?: (fileName: string, mimeType: string, base64Data: string) => boolean;
  openMacConnectHub?: () => void;
  openNativeSettings?: () => void;
  setKeepAwake?: (enabled: boolean) => void;
  haptic?: (style: string) => void;
  shareText?: (title: string, text: string) => void;
  showToast?: (msg: string) => void;
}

declare global {
  interface Window {
    JackYunAndroid?: AndroidBridge;
    __JACKYUN_EXPORT_SNAPSHOT__?: () => { fileName: string; json: string };
    __JACKYUN_OPEN_INTEROP__?: () => void;
  }
}

function buildCrossDeviceExportJson(): { fileName: string; json: string } {
  const storageDump: Record<string, string> = {};
  try {
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (!k) continue;
      if (k.startsWith('sb-') || k.includes('auth-token') || k.includes('refresh_token')) continue;
      const v = window.localStorage.getItem(k);
      if (v !== null) storageDump[k] = v;
    }
  } catch {
    // ignore storage read issues
  }

  let cues: unknown[] = [];
  for (const key of ['jackyun_cues', 'cue_cards', 'jackyun-cue-cards']) {
    if (storageDump[key]) {
      try {
        const parsed = JSON.parse(storageDump[key]);
        if (Array.isArray(parsed)) {
          cues = parsed;
          break;
        }
      } catch {
        // ignore
      }
    }
  }

  const stamp = new Date().toISOString().slice(0, 10);
  const payload = {
    format: 'jackyun-cross-device-export-v1',
    compatibleWith: ['jackyun-desktop-macos', 'jackyun-web', 'jackyun-android'],
    exportedAt: new Date().toISOString(),
    sourcePlatform: window.JackYunAndroid ? 'android' : 'web',
    cues,
    localStorage: storageDump,
  };
  return {
    fileName: `jackyun-export-${stamp}.json`,
    json: JSON.stringify(payload, null, 2),
  };
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function normalizeLanBase(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return ['http', '://', trimmed].join('');
}

export default function CrossDeviceBridge() {
  const [isAndroid, setIsAndroid] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [macHost, setMacHost] = useState('');
  const [macPin, setMacPin] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const bridge = window.JackYunAndroid;
    const androidEnv = Boolean(bridge);
    setIsAndroid(androidEnv);

    try {
      setMacHost(window.localStorage.getItem('jackyun_mac_lan_url') || '');
      setMacPin(window.localStorage.getItem('jackyun_mac_lan_pin') || '');
    } catch {
      // ignore
    }

    // 1. Live theme sync to Android system status & navigation bars
    const pushTheme = () => {
      const theme = document.documentElement.getAttribute('data-theme') || 'light';
      try {
        bridge?.syncTheme?.(theme);
      } catch {
        // ignore
      }
    };
    pushTheme();
    const observer = new MutationObserver(pushTheme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });

    // 2. Expose standard snapshot exporter & interop modal trigger
    window.__JACKYUN_EXPORT_SNAPSHOT__ = buildCrossDeviceExportJson;
    window.__JACKYUN_OPEN_INTEROP__ = () => {
      if (window.JackYunAndroid?.openMacConnectHub) {
        window.JackYunAndroid.openMacConnectHub();
      } else {
        setModalOpen(true);
      }
    };

    const onOpenInterop = () => setModalOpen(true);
    window.addEventListener('jackyun:open-interop', onOpenInterop);

    // 3. Intercept blob:/data: downloads inside Android WebView so exports save natively & can send to Mac
    const onAnchorClick = (ev: MouseEvent) => {
      if (!window.JackYunAndroid?.saveExportedFile) return;
      const target = ev.target as HTMLElement | null;
      const anchor = target?.closest?.('a[download]') as HTMLAnchorElement | null;
      if (!anchor) return;
      const href = anchor.getAttribute('href') || '';
      if (!href.startsWith('blob:') && !href.startsWith('data:')) return;
      ev.preventDefault();
      const fileName = anchor.getAttribute('download') || `jackyun-export-${Date.now()}.json`;
      void (async () => {
        try {
          const res = await fetch(href);
          const blob = await res.blob();
          const buf = await blob.arrayBuffer();
          const b64 = arrayBufferToBase64(buf);
          window.JackYunAndroid?.saveExportedFile?.(
            fileName,
            blob.type || 'application/octet-stream',
            b64,
          );
        } catch {
          window.JackYunAndroid?.showToast?.('导出文件处理失败，请重试');
        }
      })();
    };
    document.addEventListener('click', onAnchorClick, true);

    return () => {
      observer.disconnect();
      window.removeEventListener('jackyun:open-interop', onOpenInterop);
      document.removeEventListener('click', onAnchorClick, true);
    };
  }, []);

  async function handleExportToDevice() {
    const { fileName, json } = buildCrossDeviceExportJson();
    if (window.JackYunAndroid?.saveExportedFile) {
      const b64 = btoa(unescape(encodeURIComponent(json)));
      window.JackYunAndroid.saveExportedFile(fileName, 'application/json', b64);
      setStatusMsg(`已导出 ${fileName} 到手机下载目录，可直接发送到 Mac。`);
      return;
    }
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setStatusMsg(`已下载 ${fileName}，可在 Mac 桌面端「设置 → 数据导入」中直接导入。`);
  }

  async function handlePushToMacLan() {
    const cleanBase = normalizeLanBase(macHost);
    const cleanPin = macPin.trim();
    if (!cleanBase || !/^\d{6}$/.test(cleanPin)) {
      setStatusMsg('请填写 Mac 局域网 LocalDrop 地址（例如 192.168.1.x:45818）与 6 位配对码。');
      return;
    }
    try {
      window.localStorage.setItem('jackyun_mac_lan_url', macHost.trim());
      window.localStorage.setItem('jackyun_mac_lan_pin', cleanPin);
    } catch {
      // ignore
    }
    setBusy(true);
    setStatusMsg('正在推送数据到 Mac 桌面端…');
    try {
      const { fileName, json } = buildCrossDeviceExportJson();
      const res = await fetch(`${cleanBase}/lan/files/upload`, {
        method: 'POST',
        headers: {
          'X-JackYun-Pin': cleanPin,
          'X-File-Name': encodeURIComponent(fileName),
          'Content-Type': 'application/json',
        },
        body: json,
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      setStatusMsg(`已成功推送 ${fileName} 到 Mac 桌面端 LocalDrop！`);
      window.JackYunAndroid?.haptic?.('success');
    } catch (err) {
      setStatusMsg(
        `推送失败（${err instanceof Error ? err.message : '网络不可达'}）。请确认 Mac 与本机在同一 Wi-Fi，且 Mac 已开启局域网快传。`,
      );
    } finally {
      setBusy(false);
    }
  }

  function handleImportFile(ev: React.ChangeEvent<HTMLInputElement>) {
    const file = ev.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '{}'));
        let restoredKeys = 0;
        if (parsed.localStorage && typeof parsed.localStorage === 'object') {
          for (const [k, v] of Object.entries(parsed.localStorage)) {
            if (typeof v === 'string' && !k.startsWith('sb-')) {
              window.localStorage.setItem(k, v);
              restoredKeys += 1;
            }
          }
        }
        setStatusMsg(`导入成功（已恢复 ${restoredKeys} 项本地配置），刷新页面后生效。`);
        window.JackYunAndroid?.haptic?.('success');
      } catch {
        setStatusMsg('JSON 文件格式无效，请选择 JackYun 导出的备份文件。');
      }
    };
    reader.readAsText(file);
  }

  return (
    <>
      {/* macOS Obsidian & Alabaster Fluid Ambient Mesh Backdrop */}
      <div className="jy-portal-fluid-backdrop" aria-hidden="true">
        <div className="jy-portal-fluid-orb jy-portal-fluid-orb-a" />
        <div className="jy-portal-fluid-orb jy-portal-fluid-orb-b" />
        <div className="jy-portal-fluid-orb jy-portal-fluid-orb-c" />
      </div>

      {/* Subtle Obsidian Floating Interop Trigger on Android (compact, never blocks content) */}
      {isAndroid && (
        <button
          type="button"
          onClick={() => {
            window.JackYunAndroid?.haptic?.('light');
            window.JackYunAndroid?.openMacConnectHub?.();
          }}
          title="Mac 互联与原生设置"
          aria-label="Mac 互联与原生设置"
          className="fixed left-3 top-[max(0.5rem,var(--jy-safe-top))] z-50 hidden h-8 items-center gap-1.5 rounded-full border border-[var(--card-border)] bg-[var(--card-elevated)] px-2.5 text-[11px] font-medium text-[var(--foreground)] shadow-sm backdrop-blur-xl sm:inline-flex"
        >
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
          Mac 互联
        </button>
      )}

      {/* Cross-Device Interop Modal (Web & Android) */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/55 p-4 backdrop-blur-md"
          onClick={() => setModalOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="JackYun 跨端数据互通"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-3xl border border-[var(--card-border)] bg-[var(--card-elevated)] p-6 text-[var(--foreground)] shadow-2xl"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-lg font-semibold">Mac · Android · Web 数据互通</h2>
                <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                  导出兼容 Mac 桌面端的备份包，或通过局域网 LocalDrop 直接互传到 Mac。
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-xl border border-[var(--card-border)] px-2.5 py-1 text-xs"
              >
                关闭
              </button>
            </div>

            <div className="mt-5 space-y-4">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void handleExportToDevice()}
                  className="flex-1 rounded-xl bg-[var(--brand)] px-4 py-2.5 text-sm font-medium text-white"
                >
                  导出数据文件（Mac 可导入）
                </button>
                <label className="flex cursor-pointer items-center justify-center rounded-xl border border-[var(--card-border)] px-4 py-2.5 text-sm font-medium">
                  导入备份
                  <input
                    type="file"
                    accept="application/json,.json"
                    onChange={handleImportFile}
                    className="hidden"
                  />
                </label>
              </div>

              <div className="rounded-2xl border border-[var(--card-border)] bg-[var(--card)] p-4">
                <div className="text-xs font-semibold">局域网直传 Mac（LocalDrop · 端口 45818）</div>
                <div className="mt-2.5 grid gap-2 sm:grid-cols-[1fr_130px]">
                  <input
                    type="text"
                    value={macHost}
                    onChange={(e) => setMacHost(e.target.value)}
                    placeholder="192.168.1.x:45818"
                    className="rounded-xl border border-[var(--card-border)] bg-transparent px-3 py-2 text-sm"
                  />
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={macPin}
                    onChange={(e) => setMacPin(e.target.value)}
                    placeholder="6 位配对码"
                    className="rounded-xl border border-[var(--card-border)] bg-transparent px-3 py-2 text-sm"
                  />
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handlePushToMacLan()}
                  className="mt-3 w-full rounded-xl border border-[var(--card-border)] bg-[var(--foreground)] px-4 py-2 text-sm font-medium text-[var(--background)] disabled:opacity-50"
                >
                  {busy ? '正在推送…' : '一键推送当前数据到 Mac'}
                </button>
              </div>

              {statusMsg && (
                <p className="rounded-xl border border-[var(--card-border)] bg-[var(--card)] px-3 py-2 text-xs text-[var(--muted-foreground)]">
                  {statusMsg}
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
