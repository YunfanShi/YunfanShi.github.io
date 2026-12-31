'use client';

import { useEffect, useState } from 'react';

const DEFAULT_NOTICE = '云端连接异常，当前显示最近一次本地缓存数据，未保存草稿已保留';

export default function ServerFailureNotice() {
  const isDesktop = process.env.NEXT_PUBLIC_JACKYUN_DESKTOP === '1';
  const [degraded, setDegraded] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [message, setMessage] = useState(DEFAULT_NOTICE);

  useEffect(() => {
    if (isDesktop || typeof window === 'undefined') return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setDegraded(true);
    }

    const onServerDegraded = (event: Event) => {
      const detail = (event as CustomEvent<{ message?: string }>).detail;
      setMessage(detail?.message?.trim() || DEFAULT_NOTICE);
      setDegraded(true);
      setDismissed(false);
    };
    const onOffline = () => {
      setMessage(DEFAULT_NOTICE);
      setDegraded(true);
      setDismissed(false);
    };
    const onOnline = () => {
      setDegraded(false);
      setDismissed(false);
    };

    window.addEventListener('jackyun:server-degraded', onServerDegraded);
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('jackyun:server-degraded', onServerDegraded);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, [isDesktop]);

  if (isDesktop || !degraded || dismissed) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed left-1/2 top-3 z-[9995] flex w-[min(94vw,680px)] -translate-x-1/2 items-center justify-between gap-3 rounded-2xl border border-amber-400/40 bg-amber-500/15 px-4 py-2.5 text-xs font-medium text-amber-950 shadow-lg backdrop-blur-md dark:border-amber-400/35 dark:bg-amber-950/85 dark:text-amber-100"
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="h-2 w-2 shrink-0 rounded-full bg-amber-500 dark:bg-amber-400" aria-hidden="true" />
        <span className="leading-relaxed">{message}</span>
      </div>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        aria-label="关闭提示"
        className="shrink-0 rounded-lg px-2 py-1 text-[11px] font-semibold text-amber-900/80 transition hover:bg-amber-500/20 dark:text-amber-200 dark:hover:bg-amber-400/15"
      >
        关闭
      </button>
    </div>
  );
}
