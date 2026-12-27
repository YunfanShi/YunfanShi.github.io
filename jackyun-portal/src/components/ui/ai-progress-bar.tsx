'use client';

import { useEffect, useState } from 'react';

export interface AiProgressProps {
  active: boolean;
  stepIndex: number;
  totalSteps: number;
  stepLabel: string;
  percent: number;
  detail?: string;
  compact?: boolean;
  className?: string;
}

/**
 * Unified, live Step + Percentage progress indicator for all JackYun AI operations
 * (semantic grading, streaming chat, multi-step Agent Harness, Whisper STT, study toolkit).
 */
export function AiProgressBar({
  active,
  stepIndex,
  totalSteps,
  stepLabel,
  percent,
  detail,
  compact = false,
  className = '',
}: AiProgressProps) {
  if (!active) return null;
  const clampedPct = Math.max(2, Math.min(100, Math.round(percent)));
  const safeTotal = Math.max(1, totalSteps);
  const safeStep = Math.max(1, Math.min(safeTotal, stepIndex));

  return (
    <div
      role="status"
      aria-live="polite"
      className={`rounded-2xl border border-[var(--card-border)]/70 bg-[var(--foreground)]/[0.045] backdrop-blur-md ${
        compact ? 'px-3 py-2' : 'px-3.5 py-2.5'
      } ${className}`}
    >
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-[var(--foreground)] opacity-80" />
          <span className="shrink-0 rounded-full bg-[var(--foreground)]/[0.08] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--foreground)] tabular-nums">
            {safeStep}/{safeTotal}
          </span>
          <span className="truncate font-medium text-[var(--foreground)]">{stepLabel}</span>
        </div>
        <div className="flex shrink-0 items-center gap-2 font-mono text-[10px] tabular-nums">
          {detail && <span className="hidden text-[var(--muted-foreground)] sm:inline">{detail}</span>}
          <span className="font-semibold text-[var(--foreground)]">{clampedPct}%</span>
        </div>
      </div>
      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--foreground)]/[0.1]">
        <div
          className="h-full rounded-full bg-[var(--foreground)]/80 transition-all duration-300 ease-out"
          style={{ width: `${clampedPct}%` }}
        />
      </div>
    </div>
  );
}

/**
 * Smoothly advances an estimated percentage toward a stage ceiling while an async AI step runs,
 * returning both the animated percentage and elapsed seconds.
 */
export function useSmoothAiProgress(
  active: boolean,
  minPct: number,
  maxPct: number,
): { percent: number; elapsedSec: number } {
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => {
    if (!active) {
      setElapsedMs(0);
      return;
    }
    const started = Date.now();
    setElapsedMs(0);
    const id = window.setInterval(() => {
      setElapsedMs(Date.now() - started);
    }, 180);
    return () => window.clearInterval(id);
  }, [active]);

  if (!active) return { percent: 0, elapsedSec: 0 };
  const sec = elapsedMs / 1000;
  // Asymptotic curve: reaches ~65% of remaining span in 4s, ~88% in 10s, never stalls
  const span = Math.max(0, maxPct - minPct);
  const eased = minPct + span * (1 - Math.exp(-sec / 4.2));
  return {
    percent: Math.min(maxPct, Math.max(minPct, Math.round(eased))),
    elapsedSec: Number(sec.toFixed(1)),
  };
}
