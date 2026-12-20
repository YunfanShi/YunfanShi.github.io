'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';

interface GitHubPluginEntry {
  id: string;
  name: string;
  version: string;
  description?: string;
  entry?: string;
  platforms?: string[];
  rawBaseUrl?: string;
  releaseDownloadUrl?: string;
  kind?: string;
}

interface InstalledWebPlugin {
  id: string;
  name: string;
  version: string;
  description: string;
  entry: string;
  html: string;
  installedAt: number;
}

const STORAGE_KEY = 'jackyun_web_github_plugins_v1';
const DEFAULT_REPO = 'YunfanShi/JackYun';
const DEFAULT_BRANCH = 'main';
const RAW_HOST = ['raw', 'githubusercontent', 'com'].join('.');

function compareSemver(a: string, b: string): number {
  const pa = String(a || '0.0.0').replace(/^v/, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '0.0.0').replace(/^v/, '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i += 1) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  }
  return 0;
}

export default function WebPluginsPage() {
  const [repo, setRepo] = useState(DEFAULT_REPO);
  const [branch, setBranch] = useState(DEFAULT_BRANCH);
  const [catalog, setCatalog] = useState<GitHubPluginEntry[]>([]);
  const [installed, setInstalled] = useState<Record<string, InstalledWebPlugin>>({});
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<string>('');
  const [runningPlugin, setRunningPlugin] = useState<InstalledWebPlugin | null>(null);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      if (saved && typeof saved === 'object') setInstalled(saved);
    } catch {}
  }, []);

  const persistInstalled = useCallback((next: Record<string, InstalledWebPlugin>) => {
    setInstalled(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {}
  }, []);

  const fetchCatalog = useCallback(async () => {
    setLoading(true);
    setMessage('正在从 GitHub 拉取官方插件目录...');
    try {
      const url = `https://${RAW_HOST}/${repo.trim()}/${branch.trim()}/plugins/registry.json`;
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const list: GitHubPluginEntry[] = Array.isArray(data?.plugins) ? data.plugins : [];
      setCatalog(list);
      setMessage(`已加载 ${list.length} 款官方插件（来源：${repo} @ ${branch}）`);
    } catch (err) {
      setMessage(`拉取 GitHub 插件目录失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setLoading(false);
    }
  }, [repo, branch]);

  useEffect(() => {
    void fetchCatalog();
  }, [fetchCatalog]);

  const installPlugin = useCallback(async (plugin: GitHubPluginEntry) => {
    setBusyId(plugin.id);
    setMessage(`正在从 GitHub 下载 ${plugin.name} v${plugin.version}...`);
    try {
      const base = plugin.rawBaseUrl || `https://${RAW_HOST}/${repo.trim()}/${branch.trim()}/plugins/${plugin.id}`;
      const entry = plugin.entry || 'index.html';
      const res = await fetch(`${base}/${entry}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`下载入口文件失败（HTTP ${res.status}）`);
      const html = await res.text();
      const next: Record<string, InstalledWebPlugin> = {
        ...installed,
        [plugin.id]: {
          id: plugin.id,
          name: plugin.name,
          version: plugin.version,
          description: plugin.description || '',
          entry,
          html,
          installedAt: Date.now(),
        },
      };
      persistInstalled(next);
      setMessage(`${plugin.name} v${plugin.version} 已安装到当前浏览器。`);
    } catch (err) {
      setMessage(`安装 ${plugin.name} 失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyId(null);
    }
  }, [branch, installed, persistInstalled, repo]);

  const updateAll = useCallback(async () => {
    const targets = catalog.filter((p) => {
      const cur = installed[p.id];
      return cur && compareSemver(p.version, cur.version) > 0;
    });
    if (!targets.length) {
      setMessage('所有已安装的插件均为最新版本。');
      return;
    }
    for (const p of targets) {
      await installPlugin(p);
    }
    setMessage(`已完成 ${targets.length} 款插件的批量更新。`);
  }, [catalog, installPlugin, installed]);

  const removePlugin = useCallback((id: string) => {
    const next = { ...installed };
    delete next[id];
    persistInstalled(next);
    if (runningPlugin?.id === id) setRunningPlugin(null);
    setMessage('插件已卸载。');
  }, [installed, persistInstalled, runningPlugin]);

  const updateCount = catalog.filter((p) => {
    const cur = installed[p.id];
    return cur && compareSemver(p.version, cur.version) > 0;
  }).length;

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[var(--card-border)] bg-[var(--card)] p-5">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-[var(--muted-foreground)]">
            GitHub Plugin Store · Web Edition
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-[var(--foreground)]">
            GitHub 插件市场
          </h1>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">
            直接从 GitHub 独立 <code>plugins/</code> 目录拉取、安装与更新官方插件；需要原生系统能力（如防休眠、文档扫描）的插件可下载 macOS 客户端使用。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/products"
            className="inline-flex h-10 items-center rounded-xl border border-[var(--card-border)] px-4 text-sm font-medium text-[var(--foreground)] hover:bg-white/5"
          >
            下载 macOS / Android 客户端 ↗
          </Link>
          <button
            type="button"
            onClick={() => void fetchCatalog()}
            disabled={loading}
            className="h-10 rounded-xl bg-[var(--brand)] px-4 text-sm font-semibold text-white disabled:opacity-50"
          >
            {loading ? '检查中...' : '检查 GitHub 更新'}
          </button>
          {updateCount > 0 && (
            <button
              type="button"
              onClick={() => void updateAll()}
              className="h-10 rounded-xl bg-amber-500 px-4 text-sm font-semibold text-black"
            >
              一键全部更新 ({updateCount})
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-[var(--card-border)] bg-[var(--card)] p-4 text-sm">
        <label className="flex items-center gap-2">
          <span className="text-[var(--muted-foreground)]">仓库</span>
          <input
            value={repo}
            onChange={(e) => setRepo(e.target.value)}
            className="rounded-lg border border-[var(--card-border)] bg-transparent px-3 py-1.5 text-[var(--foreground)]"
          />
        </label>
        <label className="flex items-center gap-2">
          <span className="text-[var(--muted-foreground)]">分支</span>
          <input
            value={branch}
            onChange={(e) => setBranch(e.target.value)}
            className="w-28 rounded-lg border border-[var(--card-border)] bg-transparent px-3 py-1.5 text-[var(--foreground)]"
          />
        </label>
        {message && <span className="ml-auto text-xs text-[var(--muted-foreground)]">{message}</span>}
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {catalog.map((plugin) => {
          const cur = installed[plugin.id];
          const hasUpdate = Boolean(cur && compareSemver(plugin.version, cur.version) > 0);
          const platforms = Array.isArray(plugin.platforms) ? plugin.platforms : ['macos', 'web'];
          const webSupported = platforms.includes('web');
          const isBusy = busyId === plugin.id;

          return (
            <div
              key={plugin.id}
              className="flex flex-col justify-between rounded-2xl border border-[var(--card-border)] bg-[var(--card)] p-5"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <h2 className="text-base font-bold text-[var(--foreground)]">{plugin.name}</h2>
                  <span className="rounded-full border border-[var(--card-border)] px-2.5 py-0.5 text-xs text-[var(--muted-foreground)]">
                    v{plugin.version}
                  </span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-[var(--muted-foreground)]">
                  {plugin.description || '官方插件'}
                </p>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {platforms.map((pf) => (
                    <span
                      key={pf}
                      className="rounded-md bg-white/5 px-2 py-0.5 text-[11px] font-medium uppercase text-[var(--muted-foreground)]"
                    >
                      {pf}
                    </span>
                  ))}
                  {hasUpdate && cur && (
                    <span className="rounded-md bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-400">
                      可更新 v{cur.version} → v{plugin.version}
                    </span>
                  )}
                  {cur && !hasUpdate && (
                    <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-400">
                      已安装 v{cur.version}
                    </span>
                  )}
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[var(--card-border)] pt-3">
                {webSupported ? (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void installPlugin(plugin)}
                    className="rounded-lg bg-[var(--brand)] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                  >
                    {isBusy ? '下载中...' : hasUpdate ? '更新插件' : cur ? '重新下载' : '从 GitHub 安装'}
                  </button>
                ) : (
                  <Link
                    href="/products#macos"
                    className="rounded-lg border border-[var(--card-border)] px-3 py-1.5 text-xs font-medium text-[var(--muted-foreground)]"
                  >
                    仅限 macOS 客户端
                  </Link>
                )}
                {cur && (
                  <>
                    <button
                      type="button"
                      onClick={() => setRunningPlugin(cur)}
                      className="rounded-lg border border-[var(--card-border)] px-3 py-1.5 text-xs font-semibold text-[var(--foreground)]"
                    >
                      运行
                    </button>
                    <button
                      type="button"
                      onClick={() => removePlugin(plugin.id)}
                      className="ml-auto rounded-lg px-2.5 py-1.5 text-xs font-medium text-red-400 hover:bg-red-500/10"
                    >
                      卸载
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {runningPlugin && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="flex h-[84vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#0a0a0c]">
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
              <div className="text-sm font-semibold text-white">
                {runningPlugin.name} <span className="text-xs text-zinc-400">v{runningPlugin.version}</span>
              </div>
              <button
                type="button"
                onClick={() => setRunningPlugin(null)}
                className="rounded-lg border border-white/15 px-3 py-1 text-xs font-semibold text-white"
              >
                关闭
              </button>
            </div>
            <iframe
              title={runningPlugin.name}
              srcDoc={runningPlugin.html}
              sandbox="allow-scripts allow-forms"
              className="h-full w-full flex-1 border-0 bg-[#0a0a0c]"
            />
          </div>
        </div>
      )}
    </div>
  );
}
