'use client';

import { useMemo, useState } from 'react';
import type { CueReview, StudyCue } from '@/lib/learning/schedule-control';

interface Props {
  cue: StudyCue;
  allCues: StudyCue[];
  reviews: CueReview[];
  currentDraft?: string;
}

function tokenize(text: string): Set<string> {
  const words = String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
  return new Set(words);
}

function overlapScore(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let hits = 0;
  for (const token of a) {
    if (b.has(token)) hits += 1;
  }
  return hits / Math.sqrt(a.size * b.size);
}

function statusLabel(status?: string) {
  if (status === 'stable') return '掌握 / 想起';
  if (status === 'partial') return '模糊';
  if (status === 'unclear') return '忘了';
  return '已评';
}

export default function CueContrastAndHistoryBar({ cue, allCues, reviews, currentDraft }: Props) {
  const [contrastOpen, setContrastOpen] = useState(false);

  const lastReview = useMemo(() => {
    const list = reviews.filter((r) => r.cueId === cue.id);
    if (!list.length) return null;
    return [...list].sort((a, b) => String(b.reviewedAt || '').localeCompare(String(a.reviewedAt || '')))[0];
  }, [reviews, cue.id]);

  const siblingContrast = useMemo(() => {
    const baseTokens = tokenize(`${cue.prompt} ${cue.answer} ${(cue.markingPoints || []).join(' ')}`);
    const candidates = allCues
      .filter((other) => other.id !== cue.id && other.subjectName === cue.subjectName && !other.reviewSuspended)
      .map((other) => {
        const sameUnitBonus = other.unit && cue.unit && other.unit === cue.unit ? 0.35 : 0;
        const sim = overlapScore(baseTokens, tokenize(`${other.prompt} ${other.answer} ${(other.markingPoints || []).join(' ')}`));
        return { cue: other, score: sim + sameUnitBonus };
      })
      .filter((item) => item.score >= 0.25)
      .sort((a, b) => b.score - a.score);
    return candidates[0]?.cue ?? null;
  }, [allCues, cue]);

  const hasHistory = Boolean(lastReview || cue.stuckStep || (cue.weakPoints && cue.weakPoints.length > 0) || currentDraft?.trim());
  if (!hasHistory && !siblingContrast) return null;

  return (
    <div className="mt-2.5 space-y-2 text-xs">
      {/* Last Attempt & Blind-Spot Comparison */}
      {hasHistory && (
        <div className="rounded-xl border border-[var(--card-border)] bg-[var(--background)] px-3.5 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-[var(--foreground)]">上次作答与薄弱点对照</span>
            {lastReview && (
              <span className="font-mono text-[11px] text-[var(--muted-foreground)]">
                {String(lastReview.reviewedAt || '').slice(0, 10)} · {statusLabel(lastReview.status)} · 间隔 {lastReview.intervalDays} 天
              </span>
            )}
          </div>
          {currentDraft?.trim() && (
            <div className="mt-1.5 rounded-lg border border-[var(--brand)]/25 bg-[var(--brand)]/[0.06] px-2.5 py-1.5 text-[11.5px] text-[var(--foreground)]">
              <span className="font-semibold text-[var(--brand)]">本次思路：</span>
              {currentDraft.trim()}
            </div>
          )}
          {(cue.stuckStep || (cue.weakPoints && cue.weakPoints.length > 0)) && (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {cue.stuckStep && (
                <span className="rounded-md border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 text-[11px] text-amber-700 dark:text-amber-300">
                  上次卡点：{cue.stuckStep}
                </span>
              )}
              {(cue.weakPoints || []).slice(-3).map((wp, idx) => (
                <span
                  key={idx}
                  className="rounded-md border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 text-[11px] text-rose-700 dark:text-rose-300"
                >
                  {typeof wp === 'string' ? wp : wp.text}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Side-by-Side Confusion Contrast Card (易混辨析) */}
      {siblingContrast && (
        <div className="rounded-xl border border-[var(--card-border)] bg-[var(--background)] px-3.5 py-2">
          <button
            type="button"
            onClick={() => setContrastOpen((v) => !v)}
            className="flex w-full items-center justify-between gap-2 text-left font-semibold text-[var(--foreground)]"
          >
            <span className="inline-flex items-center gap-1.5">
              <span className="rounded bg-[var(--accent)]/15 px-1.5 py-0.5 text-[10px] font-bold text-[var(--accent)]">易混辨析</span>
              <span className="truncate">对比同单元相近概念：{siblingContrast.prompt.slice(0, 38)}{siblingContrast.prompt.length > 38 ? '…' : ''}</span>
            </span>
            <span className="shrink-0 text-[11px] text-[var(--muted-foreground)]">{contrastOpen ? '收起 ▴' : '双栏对照 ▾'}</span>
          </button>

          {contrastOpen && (
            <div className="mt-2.5 grid gap-2.5 border-t border-[var(--card-border)] pt-2.5 sm:grid-cols-2">
              <div className="rounded-lg border border-[var(--brand)]/30 bg-[var(--card)] p-2.5">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--brand)]">01 · 当前卡片</div>
                <div className="mt-1 font-semibold leading-5 text-[var(--foreground)]">{cue.prompt}</div>
                {cue.markingPoints?.length > 0 ? (
                  <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-[11px] leading-4 text-[var(--muted-foreground)]">
                    {cue.markingPoints.slice(0, 4).map((pt, i) => (
                      <li key={i}>{pt}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1.5 text-[11px] leading-4 text-[var(--muted-foreground)]">{(cue.answer ?? '').slice(0, 160)}</p>
                )}
              </div>

              <div className="rounded-lg border border-amber-500/30 bg-[var(--card)] p-2.5">
                <div className="text-[10px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">02 · 易混概念</div>
                <div className="mt-1 font-semibold leading-5 text-[var(--foreground)]">{siblingContrast.prompt}</div>
                {siblingContrast.markingPoints?.length > 0 ? (
                  <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-[11px] leading-4 text-[var(--muted-foreground)]">
                    {siblingContrast.markingPoints.slice(0, 4).map((pt, i) => (
                      <li key={i}>{pt}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1.5 text-[11px] leading-4 text-[var(--muted-foreground)]">{(siblingContrast.answer ?? '').slice(0, 160)}</p>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
