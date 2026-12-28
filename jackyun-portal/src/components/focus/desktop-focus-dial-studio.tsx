'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';

interface FocusJot {
  id: string;
  text: string;
  createdAt: string;
  convertedTask?: boolean;
}

interface Props {
  isEn: boolean;
  active: boolean;
  label?: string;
  remainingSec: number | null;
  onStartFocus: (minutes: number, label: string, strict: boolean) => Promise<void>;
  onStopFocus: () => Promise<void>;
}

const JOTS_STORAGE_KEY = 'jackyun_focus_jots_v1';
const JOT_DRAFT_KEY = 'jackyun_focus_jot_draft_v1';

function RollingDigits({ text }: { text: string }) {
  return (
    <span className="inline-flex items-baseline font-mono tabular-nums" aria-live="off">
      {Array.from(text).map((ch, idx) =>
        ch === ':' ? (
          <span key={`sep-${idx}`} className="mx-0.5 opacity-60">
            :
          </span>
        ) : (
          <span key={`slot-${idx}`} className="jy-digit-cell">
            <span key={`${idx}-${ch}`} className="jy-digit-roll">
              {ch}
            </span>
          </span>
        ),
      )}
    </span>
  );
}

function fmtClock(sec: number) {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function fmtEndTime(minutes: number) {
  const d = new Date(Date.now() + minutes * 60_000);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export default function DesktopFocusDialStudio({
  isEn,
  active,
  label,
  remainingSec,
  onStartFocus,
  onStopFocus,
}: Props) {
  const [minutes, setMinutes] = useState(25);
  const [focusTitle, setFocusTitle] = useState('');
  const [strict, setStrict] = useState(false);
  const [starting, setStarting] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [sessionTotalSec, setSessionTotalSec] = useState(25 * 60);

  // Focus Jot (N key)
  const [jotOpen, setJotOpen] = useState(false);
  const [jotDraft, setJotDraft] = useState('');
  const [jots, setJots] = useState<FocusJot[]>([]);
  const [deletedJot, setDeletedJot] = useState<{ item: FocusJot; index: number } | null>(null);
  const [jotFeedback, setJotFeedback] = useState('');

  // Session completion summary & 5-min eye-rest break
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [summaryMinutes, setSummaryMinutes] = useState(0);
  const [breakRemainSec, setBreakRemainSec] = useState<number | null>(null);

  const dialRef = useRef<HTMLDivElement | null>(null);
  const prevActiveRef = useRef(active);
  const lastAngleRef = useRef<number | null>(null);
  const jotInputRef = useRef<HTMLTextAreaElement | null>(null);

  // Load persisted jots & draft
  useEffect(() => {
    try {
      const raw = localStorage.getItem(JOTS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setJots(parsed);
      }
      const draft = localStorage.getItem(JOT_DRAFT_KEY);
      if (draft) setJotDraft(draft);
    } catch {
      /* ignore */
    }
  }, []);

  const persistJots = useCallback((next: FocusJot[]) => {
    setJots(next);
    try {
      localStorage.setItem(JOTS_STORAGE_KEY, JSON.stringify(next.slice(0, 60)));
    } catch {
      /* ignore */
    }
  }, []);

  // Auto-save jot draft
  useEffect(() => {
    const t = window.setTimeout(() => {
      try {
        if (jotDraft) localStorage.setItem(JOT_DRAFT_KEY, jotDraft);
        else localStorage.removeItem(JOT_DRAFT_KEY);
      } catch {
        /* ignore */
      }
    }, 220);
    return () => window.clearTimeout(t);
  }, [jotDraft]);

  // Detect focus session finishing -> open summary card
  useEffect(() => {
    if (prevActiveRef.current && !active) {
      const completedMins = Math.max(1, Math.round(sessionTotalSec / 60));
      setSummaryMinutes(completedMins);
      setSummaryOpen(true);
    }
    prevActiveRef.current = active;
  }, [active, sessionTotalSec]);

  // Keyboard shortcut: press N to open Focus Jot while not typing
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target as HTMLElement | null)?.isContentEditable) return;
      if (e.key === 'n' || e.key === 'N') {
        e.preventDefault();
        setJotOpen(true);
        window.setTimeout(() => jotInputRef.current?.focus(), 40);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // 5-min eye-rest break timer
  useEffect(() => {
    if (breakRemainSec === null) return;
    if (breakRemainSec <= 0) return;
    const id = window.setInterval(() => {
      setBreakRemainSec((prev) => (prev !== null && prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [breakRemainSec]);

  const updateMinutesFromPointer = useCallback((clientX: number, clientY: number) => {
    const el = dialRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const angle = (Math.atan2(clientY - cy, clientX - cx) * 180) / Math.PI + 90;
    const norm = (angle + 360) % 360;
    const rawMin = Math.round(norm / 6) || 60;
    setMinutes((prev) => {
      const prevLap = Math.floor((prev - 1) / 60);
      let nextLap = prevLap;
      if (lastAngleRef.current !== null) {
        const delta = norm - lastAngleRef.current;
        if (delta < -180) nextLap = Math.min(2, prevLap + 1);
        else if (delta > 180) nextLap = Math.max(0, prevLap - 1);
      }
      lastAngleRef.current = norm;
      const candidate = nextLap * 60 + rawMin;
      return Math.max(1, Math.min(180, candidate));
    });
  }, []);

  const handleDialPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (active) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    lastAngleRef.current = null;
    updateMinutesFromPointer(e.clientX, e.clientY);
  };

  const handleDialPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging || active) return;
    updateMinutesFromPointer(e.clientX, e.clientY);
  };

  const handleDialPointerUp = () => {
    setDragging(false);
    lastAngleRef.current = null;
  };

  const handleDialKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (active) return;
    const step = e.shiftKey ? 5 : 1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      setMinutes((m) => Math.min(180, m + step));
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      setMinutes((m) => Math.max(1, m - step));
    }
  };

  const handleSaveJot = () => {
    const clean = jotDraft.trim();
    if (!clean) return;
    const entry: FocusJot = {
      id: `jot_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      text: clean,
      createdAt: new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }),
    };
    persistJots([entry, ...jots]);
    setJotDraft('');
    setJotFeedback(isEn ? 'Jot saved (timer untouched).' : '已保存随记（专注计时不中断）');
    window.setTimeout(() => setJotFeedback(''), 2400);
  };

  const handleConvertJotToTask = async (jot: FocusJot) => {
    try {
      await fetch('/__desktop/v1/sql', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create_manual_tasks',
          tasks: [
            {
              title: jot.text.split('\n')[0].slice(0, 140),
              date: new Date().toISOString().slice(0, 10),
              priorityTier: 'should',
              durationMinutes: 20,
            },
          ],
        }),
      });
      persistJots(jots.map((j) => (j.id === jot.id ? { ...j, convertedTask: true } : j)));
      setJotFeedback(isEn ? 'Added to Task Workbench.' : '已一键转为今日待办');
      window.setTimeout(() => setJotFeedback(''), 2400);
    } catch {
      setJotFeedback(isEn ? 'Failed to add task.' : '转待办失败，请稍后重试');
    }
  };

  const handleRemoveJot = (id: string) => {
    const idx = jots.findIndex((j) => j.id === id);
    if (idx === -1) return;
    const item = jots[idx];
    setDeletedJot({ item, index: idx });
    persistJots(jots.filter((j) => j.id !== id));
  };

  const handleUndoDeleteJot = () => {
    if (!deletedJot) return;
    const copy = [...jots];
    copy.splice(Math.min(deletedJot.index, copy.length), 0, deletedJot.item);
    persistJots(copy);
    setDeletedJot(null);
  };

  const lap = Math.ceil(minutes / 60);
  const lapMinutes = minutes - (lap - 1) * 60;
  const activeElapsedPct = useMemo(() => {
    if (!active || remainingSec === null || sessionTotalSec <= 0) return 0;
    return Math.max(0, Math.min(100, ((sessionTotalSec - remainingSec) / sessionTotalSec) * 100));
  }, [active, remainingSec, sessionTotalSec]);

  const dialArcOffset = active ? activeElapsedPct : 100 - (lapMinutes / 60) * 100;
  const knobDeg = active ? -activeElapsedPct * 3.6 : lapMinutes * 6;
  const displayClock = active ? fmtClock(remainingSec ?? 0) : `${String(minutes).padStart(2, '0')}:00`;

  const handleStart = async () => {
    setStarting(true);
    try {
      setSessionTotalSec(minutes * 60);
      await onStartFocus(minutes, focusTitle.trim() || (isEn ? 'Deep Focus' : '深度专注'), strict);
    } finally {
      setStarting(false);
    }
  };

  const ticks = useMemo(() => {
    return Array.from({ length: 60 }, (_, i) => (
      <path
        key={i}
        transform={`rotate(${i * 6} 120 120)`}
        d={`M120 14v${i % 5 === 0 ? 9 : 4}`}
        stroke="currentColor"
        strokeOpacity={i % 5 === 0 ? 0.45 : 0.18}
        strokeWidth={i % 5 === 0 ? 1.6 : 0.9}
        strokeLinecap="round"
      />
    ));
  }, []);

  return (
    <section className="rounded-2xl border border-[var(--card-border)] bg-[var(--card)] p-5">
      <div className="grid items-center gap-6 lg:grid-cols-[260px_minmax(0,1fr)]">
        {/* Rotary Physical Dial */}
        <div className="flex flex-col items-center">
          <div
            ref={dialRef}
            role="slider"
            tabIndex={0}
            aria-label={isEn ? 'Focus Duration Dial' : '专注时长旋转表盘'}
            aria-valuemin={1}
            aria-valuemax={180}
            aria-valuenow={minutes}
            onPointerDown={handleDialPointerDown}
            onPointerMove={handleDialPointerMove}
            onPointerUp={handleDialPointerUp}
            onPointerCancel={handleDialPointerUp}
            onKeyDown={handleDialKeyDown}
            className={`relative h-[220px] w-[220px] select-none touch-none rounded-full outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)] ${
              active ? 'cursor-default' : dragging ? 'cursor-grabbing' : 'cursor-grab'
            }`}
          >
            <svg viewBox="0 0 240 240" className="h-full w-full text-[var(--foreground)]">
              <circle cx="120" cy="120" r="102" fill="none" stroke="currentColor" strokeOpacity="0.1" strokeWidth="4" />
              {ticks}
              <circle
                cx="120"
                cy="120"
                r="102"
                fill="none"
                stroke={active ? '#10b981' : 'var(--accent, #60a5fa)'}
                strokeWidth="4.5"
                strokeLinecap="round"
                pathLength="100"
                strokeDasharray="100 100"
                strokeDashoffset={dialArcOffset}
                transform="rotate(-90 120 120)"
                style={{ transition: dragging ? 'none' : 'stroke-dashoffset 260ms cubic-bezier(0.22,1,0.36,1)' }}
              />
              <g
                transform={`rotate(${knobDeg} 120 120)`}
                style={{ transition: dragging ? 'none' : 'transform 260ms cubic-bezier(0.22,1,0.36,1)' }}
              >
                <circle
                  cx="120"
                  cy="18"
                  r="6.5"
                  fill="var(--card-elevated)"
                  stroke={active ? '#10b981' : 'var(--accent, #60a5fa)'}
                  strokeWidth="2.4"
                />
              </g>
            </svg>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <div className="text-[36px] font-semibold tracking-[-0.04em] text-[var(--foreground)]">
                <RollingDigits text={displayClock} />
              </div>
              <div className="mt-0.5 text-[11px] font-medium text-[var(--muted-foreground)]">
                {active
                  ? (label || (isEn ? 'Focusing…' : '专注运行中'))
                  : (isEn ? `Ends at ${fmtEndTime(minutes)}` : `${fmtEndTime(minutes)} 结束`)}
              </div>
            </div>
          </div>
          <p className="mt-1.5 text-[11px] text-[var(--muted-foreground)]">
            {active
              ? (isEn ? 'Press N anytime for Focus Jot' : '专注中随时按 N 打开「专注随记」')
              : lap === 1
                ? (isEn ? 'Drag ring or ↑/↓ (Shift ±5m)' : '沿外圈拖动旋钮 · 每圈 60 分钟')
                : (isEn ? `Lap ${lap} · ${minutes} min total` : `第 ${lap} 圈 · 共 ${minutes} 分钟`)}
          </p>
        </div>

        {/* Right Controls + Quick Presets + Focus Jot Trigger */}
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--muted-foreground)]">
                {isEn ? 'ROTARY FOCUS STUDIO · JOT & RECOVERY' : '物理表盘专注台 · N 键随记与护眼结算'}
              </div>
              <h2 className="mt-0.5 text-lg font-semibold text-[var(--foreground)]">
                {active
                  ? (isEn ? 'Deep Focus Session Active' : '当前专注会话进行中')
                  : (isEn ? 'Dial in your focus duration' : '拨动表盘设定本轮专注')}
              </h2>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setJotOpen((v) => !v);
                  window.setTimeout(() => jotInputRef.current?.focus(), 40);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--card-border)] bg-[var(--background)] px-3 py-1.5 text-xs font-medium text-[var(--foreground)] hover:border-[var(--foreground)]/30"
              >
                <span className="material-icons-round text-sm">edit_note</span>
                <span>{isEn ? 'Focus Jot' : '专注随记'}</span>
                <kbd className="rounded bg-black/10 px-1 py-0.5 text-[10px] dark:bg-white/10">N</kbd>
                {jots.length > 0 && (
                  <span className="rounded-full bg-[var(--brand)]/15 px-1.5 text-[10px] font-semibold text-[var(--brand)]">
                    {jots.length}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setBreakRemainSec(300)}
                className="inline-flex items-center gap-1 rounded-xl border border-[var(--card-border)] bg-[var(--background)] px-3 py-1.5 text-xs font-medium text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
              >
                <span className="material-icons-round text-sm">air</span>
                <span>{isEn ? '5m Break' : '休息 5 分钟'}</span>
              </button>
            </div>
          </div>

          {!active ? (
            <>
              <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
                <input
                  value={focusTitle}
                  onChange={(e) => setFocusTitle(e.target.value)}
                  maxLength={120}
                  placeholder={isEn ? 'Session goal (e.g. Pure Math P2 past paper)…' : '本轮专注目标（如：Pure Math P2 真题 / 物理错题回炉）…'}
                  className="rounded-xl border border-[var(--card-border)] bg-[var(--background)] px-3.5 py-2 text-xs text-[var(--foreground)] outline-none focus:border-[var(--brand)]"
                />
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-[var(--card-border)] bg-[var(--background)] px-3 py-2 text-xs text-[var(--muted-foreground)]">
                  <input
                    type="checkbox"
                    checked={strict}
                    onChange={(e) => setStrict(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[var(--brand)]"
                  />
                  <span>{isEn ? 'Strict Shield' : '严格锁死模式'}</span>
                </label>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {[15, 25, 45, 60, 90].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setMinutes(preset)}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                      minutes === preset
                        ? 'border-[var(--foreground)] bg-[var(--foreground)] text-[var(--background)]'
                        : 'border-[var(--card-border)] bg-[var(--background)] text-[var(--muted-foreground)] hover:text-[var(--foreground)]'
                    }`}
                  >
                    {preset} {isEn ? 'min' : '分钟'}
                  </button>
                ))}
                <button
                  type="button"
                  disabled={starting}
                  onClick={() => void handleStart()}
                  className="ml-auto inline-flex items-center gap-1.5 rounded-xl bg-[var(--foreground)] px-5 py-2 text-xs font-semibold text-[var(--background)] hover:opacity-90 disabled:opacity-50"
                >
                  <span className="material-icons-round text-base">play_arrow</span>
                  <span>{starting ? (isEn ? 'Starting…' : '启动中…') : (isEn ? 'Start Focus' : '开始专注')}</span>
                </button>
              </div>
            </>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/[0.08] px-4 py-3">
              <div className="text-xs text-emerald-700 dark:text-emerald-300">
                <span className="font-semibold">{label || (isEn ? 'Focus Shield Running' : '专注管控运行中')}</span>
                <span className="ml-2 opacity-80">
                  {isEn ? 'Distracting apps & websites are shielded.' : '娱乐软件与分心网站已自动屏蔽，按 N 随时记灵感。'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => void onStopFocus()}
                className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-500/20 dark:text-rose-300"
              >
                {isEn ? 'End Session' : '提前结束并结算'}
              </button>
            </div>
          )}

          {/* Inline 5-Minute Eye-Rest Break Strip */}
          {breakRemainSec !== null && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-500/30 bg-sky-500/[0.08] px-4 py-2.5 text-xs">
              <div className="flex items-center gap-2.5">
                <span className="material-icons-round text-sky-500">air</span>
                <span className="font-semibold text-sky-700 dark:text-sky-300">
                  {breakRemainSec > 0
                    ? (isEn ? `Eye-rest break · ${fmtClock(breakRemainSec)}` : `护眼休息倒计时 · ${fmtClock(breakRemainSec)}`)
                    : (isEn ? 'Break finished! Ready for the next round.' : '休息结束！起身喝口水，准备下一轮专注。')}
                </span>
                <span className="text-[11px] text-[var(--muted-foreground)]">
                  {isEn ? 'Does not count toward focus time' : '不计入专注时长'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setBreakRemainSec(null)}
                className="rounded-lg border border-[var(--card-border)] bg-[var(--card)] px-2.5 py-1 text-[11px] font-medium text-[var(--foreground)]"
              >
                {isEn ? 'Close' : '结束休息'}
              </button>
            </div>
          )}

          {/* Session Completion Summary Card */}
          {summaryOpen && (
            <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/[0.07] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                    {isEn ? 'SESSION COMPLETE · NICE WORK' : '本轮专注已结算 · 干得漂亮'}
                  </div>
                  <div className="mt-1 text-sm font-semibold text-[var(--foreground)]">
                    {isEn ? `Logged ${summaryMinutes} minutes of focused study.` : `已记录 ${summaryMinutes} 分钟深度专注，建议起身远眺 5 分钟。`}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSummaryOpen(false);
                      setBreakRemainSec(300);
                    }}
                    className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-zinc-950"
                  >
                    {isEn ? 'Take 5m Break' : '休息 5 分钟'}
                  </button>
                  <Link
                    prefetch={false}
                    href="/schedule"
                    className="rounded-lg border border-[var(--card-border)] bg-[var(--card)] px-3 py-1.5 text-xs font-medium text-[var(--foreground)]"
                  >
                    {isEn ? 'Active Recall →' : '去做一轮 CUE 主动回想 →'}
                  </Link>
                  <button
                    type="button"
                    onClick={() => setSummaryOpen(false)}
                    className="px-2 py-1 text-xs text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                  >
                    {isEn ? 'Dismiss' : '关闭'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Focus Jot Drawer (N-Key) */}
          {jotOpen && (
            <div className="rounded-xl border border-[var(--card-border)] bg-[var(--background)] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[var(--foreground)]">
                  {isEn ? 'Focus Jot (Auto-saved draft · Enter to capture)' : '专注随记（草稿自动保存 · 回车速记，Shift+回车换行）'}
                </span>
                <button
                  type="button"
                  onClick={() => setJotOpen(false)}
                  className="text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                >
                  ×
                </button>
              </div>
              <div className="flex gap-2">
                <textarea
                  ref={jotInputRef}
                  rows={2}
                  maxLength={600}
                  value={jotDraft}
                  onChange={(e) => setJotDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      handleSaveJot();
                    }
                  }}
                  placeholder={isEn ? 'Park distracting thoughts or study questions here…' : '突然想到的杂事、错题疑问先丢在这里，专注完再处理…'}
                  className="flex-1 resize-none rounded-lg border border-[var(--card-border)] bg-[var(--card)] px-3 py-2 text-xs text-[var(--foreground)] outline-none focus:border-[var(--brand)]"
                />
                <button
                  type="button"
                  onClick={handleSaveJot}
                  className="self-end rounded-lg bg-[var(--foreground)] px-3.5 py-2 text-xs font-semibold text-[var(--background)]"
                >
                  {isEn ? 'Save' : '记下'}
                </button>
              </div>
              {(jotFeedback || deletedJot) && (
                <div className="flex items-center justify-between text-[11px] text-emerald-600 dark:text-emerald-400">
                  <span>{jotFeedback || (isEn ? 'Jot removed.' : '随记已移除')}</span>
                  {deletedJot && (
                    <button type="button" onClick={handleUndoDeleteJot} className="font-semibold underline">
                      {isEn ? 'Undo' : '撤销删除'}
                    </button>
                  )}
                </div>
              )}
              {jots.length > 0 && (
                <div className="max-h-40 space-y-1.5 overflow-y-auto pt-1">
                  {jots.slice(0, 12).map((jot) => (
                    <div
                      key={jot.id}
                      className="flex items-start justify-between gap-2 rounded-lg border border-[var(--card-border)] bg-[var(--card)] px-2.5 py-2 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <span className="mr-2 font-mono text-[10px] text-[var(--muted-foreground)]">{jot.createdAt}</span>
                        <span className="break-words text-[var(--foreground)]">{jot.text}</span>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {jot.convertedTask ? (
                          <span className="text-[10px] text-emerald-500">{isEn ? 'In Tasks' : '已转待办'}</span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handleConvertJotToTask(jot)}
                            className="rounded border border-[var(--card-border)] px-2 py-0.5 text-[10px] font-medium text-[var(--foreground)] hover:border-[var(--brand)]"
                          >
                            {isEn ? '+ Task' : '转待办'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleRemoveJot(jot.id)}
                          className="text-[var(--muted-foreground)] hover:text-rose-500"
                          title={isEn ? 'Remove' : '移除'}
                        >
                          ×
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
