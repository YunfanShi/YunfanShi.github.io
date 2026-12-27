'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AiProgressBar, useSmoothAiProgress } from '@/components/ui/ai-progress-bar';
import type { LearningStatus, StudyCue } from '@/lib/learning/schedule-control';
import type { FsrsGrade } from '@/lib/learning/cue-fsrs';
import {
  findRelatedCues,
  generateCueCloze,
  recommendGradeFromChecklist,
} from '@/lib/learning/cue-toolkit';
import { discoverLocalModelForTask } from '@/lib/learning/local-model-router';
import { useLanguage } from '@/components/language-provider';
import { getTtsConfig, speakWithConfig, stopSpeaking, subscribeTtsConfig } from '@/lib/tts-config';

type ToolkitTab = 'cloze' | 'checklist' | 'mnemonic' | 'related';

const MNEMONIC_CACHE_KEY = 'jackyun_cue_mnemonic_cache_v1';

function readMnemonicCache(cueId: string): string {
  if (typeof window === 'undefined') return '';
  try {
    const map = JSON.parse(window.localStorage.getItem(MNEMONIC_CACHE_KEY) || '{}') as Record<string, string>;
    return map[cueId] || '';
  } catch {
    return '';
  }
}

function writeMnemonicCache(cueId: string, content: string) {
  if (typeof window === 'undefined') return;
  try {
    const map = JSON.parse(window.localStorage.getItem(MNEMONIC_CACHE_KEY) || '{}') as Record<string, string>;
    map[cueId] = content;
    window.localStorage.setItem(MNEMONIC_CACHE_KEY, JSON.stringify(map));
  } catch {
    // ignore quota errors
  }
}

export default function CueStudyToolkit({
  cue,
  allCues,
  onClose,
  onQuickRate,
}: {
  cue: StudyCue;
  allCues: StudyCue[];
  onClose: () => void;
  onQuickRate?: (status: LearningStatus, grade: FsrsGrade) => void;
}) {
  const { lang } = useLanguage();
  const isEn = lang === 'en';
  const [tab, setTab] = useState<ToolkitTab>('cloze');

  // 1. Cloze state
  const [clozeDensity, setClozeDensity] = useState<'light' | 'medium' | 'hard'>('medium');
  const [revealedBlanks, setRevealedBlanks] = useState<Set<number>>(new Set());

  // 2. Checklist & Scratchpad state
  const [checkedPoints, setCheckedPoints] = useState<Set<number>>(new Set());
  const [scratchpad, setScratchpad] = useState('');

  // 3. AI Mnemonic state
  const [mnemonic, setMnemonic] = useState('');
  const [mnemonicLoading, setMnemonicLoading] = useState(false);
  const [mnemonicStep, setMnemonicStep] = useState<1 | 2>(1);
  const mnemonicSmooth = useSmoothAiProgress(mnemonicLoading, mnemonicStep === 1 ? 15 : 32, mnemonicStep === 1 ? 30 : 94);
  const [mnemonicError, setMnemonicError] = useState('');

  // 4. Related CUE expanded map
  const [expandedRelated, setExpandedRelated] = useState<Record<string, boolean>>({});

  // 5. TTS Audio Read-Aloud state (follows Settings TTS config unless overridden locally)
  const [speakingPart, setSpeakingPart] = useState<'prompt' | 'answer' | null>(null);
  const [settingsSpeechRate, setSettingsSpeechRate] = useState<number>(() => getTtsConfig().rate);
  const [speechRateOverride, setSpeechRateOverride] = useState<0.85 | 1 | 1.25 | null>(null);
  const effectiveSpeechRate = speechRateOverride ?? settingsSpeechRate;

  useEffect(() => {
    setSettingsSpeechRate(getTtsConfig().rate);
    return subscribeTtsConfig((cfg) => {
      setSettingsSpeechRate(cfg.rate);
    });
  }, []);

  // 6. Exam Recall Sprint Timer state
  const [sprintSeconds, setSprintSeconds] = useState<0 | 15 | 30 | 60>(0);
  const [remaining, setRemaining] = useState(0);
  const timerRef = useRef<number | null>(null);

  // Reset per-card states when switching CUE
  useEffect(() => {
    setRevealedBlanks(new Set());
    setCheckedPoints(new Set());
    setScratchpad('');
    setMnemonic(readMnemonicCache(cue.id));
    setMnemonicError('');
    setExpandedRelated({});
    stopSpeaking();
    setSpeakingPart(null);
    if (sprintSeconds > 0) {
      setRemaining(sprintSeconds);
    }
  }, [cue.id, sprintSeconds]);

  // Countdown tick
  useEffect(() => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (sprintSeconds <= 0) {
      setRemaining(0);
      return;
    }
    setRemaining(sprintSeconds);
    timerRef.current = window.setInterval(() => {
      setRemaining((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
    };
  }, [sprintSeconds, cue.id]);

  // Stop speech on unmount
  useEffect(() => {
    return () => {
      stopSpeaking();
    };
  }, []);

  const cloze = useMemo(() => generateCueCloze(cue, clozeDensity), [cue, clozeDensity]);

  const checklistItems = useMemo(() => {
    if (cue.markingPoints?.length) return cue.markingPoints;
    if (cue.answer?.trim()) {
      return cue.answer
        .split(/\n+/)
        .map((line) => line.replace(/^[-•*\d.)\s]+/, '').trim())
        .filter(Boolean);
    }
    return [];
  }, [cue.markingPoints, cue.answer]);

  const checklistRecommendation = useMemo(
    () => recommendGradeFromChecklist(checkedPoints.size, checklistItems.length),
    [checkedPoints.size, checklistItems.length],
  );

  const related = useMemo(() => findRelatedCues(cue, allCues, 5), [cue, allCues]);

  const speakText = useCallback(
    (part: 'prompt' | 'answer') => {
      if (typeof window === 'undefined') return;
      if (speakingPart === part) {
        stopSpeaking();
        setSpeakingPart(null);
        return;
      }
      stopSpeaking();
      const text =
        part === 'prompt'
          ? [cue.prompt, cue.subtitle].filter(Boolean).join('. ')
          : [cue.answer, ...(cue.markingPoints ?? [])].filter(Boolean).join('. ');
      if (!text.trim()) return;

      setSpeakingPart(part);
      speakWithConfig(
        text,
        undefined,
        () => setSpeakingPart((cur) => (cur === part ? null : cur)),
        speechRateOverride !== null ? { rate: speechRateOverride } : undefined,
      );
    },
    [cue, speakingPart, speechRateOverride],
  );

  const generateMnemonic = useCallback(async () => {
    setMnemonicLoading(true);
    setMnemonicError('');
    try {
      setMnemonicStep(1);
      const { picked } = await discoverLocalModelForTask('fast-compare');
      if (!picked) {
        throw new Error('未检测到运行中的本地大模型（请先开启 LM Studio Model Server 或 Ollama）。');
      }
      setMnemonicStep(2);

      const prompt = [
        `请为以下学习卡片生成高度凝练的记忆工具（总字数 200 字以内，清晰分 3 点，中文输出，保留英文专业术语）：`,
        `1. 🎯 记忆口诀 / 首字母联想（朗朗上口，方便考场瞬间提取）`,
        `2. 💡 一句话生活类比（直觉秒懂原理）`,
        `3. ⚠️ 考场高频失分坑点（最容易漏写的关键词）`,
        ``,
        `学科：${cue.subjectName}${cue.unit ? ` · ${cue.unit}` : ''}`,
        `题目：${cue.prompt}`,
        cue.answer ? `参考答案：${cue.answer}` : '',
        cue.markingPoints?.length ? `得分点：${cue.markingPoints.join('；')}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      const res = await fetch('/__desktop/v1/local-ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          port: picked.port,
          protocol: picked.protocol,
          model: picked.id,
          messages: [{ role: 'user', content: prompt }],
          stream: true,
          temperature: 0.65,
          maxTokens: 600,
          enableThinking: false,
        }),
      });
      if (!res.ok || !res.body) {
        throw new Error(`本地模型请求失败 (HTTP ${res.status})`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let fullText = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith('data:')) continue;
          const dataStr = line.slice(5).trim();
          if (!dataStr || dataStr === '[DONE]') continue;
          try {
            const parsed = JSON.parse(dataStr);
            const delta =
              parsed?.delta ??
              parsed?.choices?.[0]?.delta?.content ??
              parsed?.message?.content ??
              '';
            if (delta) {
              fullText += delta;
              setMnemonic(fullText);
            }
          } catch {
            // ignore
          }
        }
      }
      if (fullText.trim()) {
        writeMnemonicCache(cue.id, fullText.trim());
      }
    } catch (err) {
      setMnemonicError(err instanceof Error ? err.message : '生成记忆口诀失败');
    } finally {
      setMnemonicLoading(false);
    }
  }, [cue]);

  return (
    <aside
      aria-label={isEn ? 'CUE Study Toolkit' : 'CUE 学习工具箱'}
      className="flex flex-col rounded-3xl border border-[var(--card-border)] bg-[var(--card)] shadow-xl"
    >
      {/* Header + Audio TTS + Sprint Timer */}
      <div className="space-y-2 border-b border-[var(--card-border)] px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="material-icons-round text-lg text-[var(--brand)]">construction</span>
            <h3 className="text-sm font-bold">{isEn ? 'CUE Study Toolkit' : 'CUE 学习工具箱'}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isEn ? 'Close study toolkit' : '关闭学习工具箱'}
            className="grid h-8 w-8 place-items-center rounded-full hover:bg-black/5 dark:hover:bg-white/10"
          >
            <span className="material-icons-round text-base">close</span>
          </button>
        </div>

        {/* TTS Audio + Recall Sprint Timer Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => speakText('prompt')}
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-semibold ${
                speakingPart === 'prompt'
                  ? 'border-[var(--brand)] bg-[var(--brand)] text-white dark:text-[#202124]'
                  : 'border-[var(--card-border)] bg-[var(--background)] hover:border-[var(--brand)]/50'
              }`}
            >
              <span className="material-icons-round text-sm">{speakingPart === 'prompt' ? 'stop' : 'volume_up'}</span>
              {isEn ? 'Read Prompt' : '朗读题目'}
            </button>
            <button
              type="button"
              onClick={() => speakText('answer')}
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-semibold ${
                speakingPart === 'answer'
                  ? 'border-[var(--brand)] bg-[var(--brand)] text-white dark:text-[#202124]'
                  : 'border-[var(--card-border)] bg-[var(--background)] hover:border-[var(--brand)]/50'
              }`}
            >
              <span className="material-icons-round text-sm">{speakingPart === 'answer' ? 'stop' : 'record_voice_over'}</span>
              {isEn ? 'Read Answer' : '听背答案'}
            </button>
            <button
              type="button"
              title={isEn ? 'Toggle speech speed (defaults to Settings TTS rate)' : '切换朗读语速（默认跟随设置中的 TTS 语速）'}
              onClick={() =>
                setSpeechRateOverride((r) =>
                  r === null ? 1.25 : r === 1.25 ? 0.85 : r === 0.85 ? 1 : null,
                )
              }
              className="rounded-lg border border-[var(--card-border)] px-1.5 py-1 font-mono text-[10px] text-[var(--muted-foreground)]"
            >
              {Number(effectiveSpeechRate).toFixed(effectiveSpeechRate % 1 === 0 ? 1 : 2).replace(/0$/, '')}x
            </button>
          </div>

          <div className="flex items-center gap-1">
            <span className="text-[var(--muted-foreground)]">{isEn ? '⏱️ Timer:' : '⏱️ 限时:'}</span>
            {([0, 15, 30, 60] as const).map((sec) => (
              <button
                key={sec}
                type="button"
                onClick={() => setSprintSeconds(sec)}
                className={`rounded-md px-1.5 py-0.5 font-semibold ${
                  sprintSeconds === sec
                    ? 'bg-[var(--brand)] text-white dark:text-[#202124]'
                    : 'bg-black/5 text-[var(--muted-foreground)] dark:bg-white/10'
                }`}
              >
                {sec === 0 ? (isEn ? 'Off' : '关') : `${sec}s`}
              </button>
            ))}
            {sprintSeconds > 0 && (
              <span
                className={`ml-1 rounded-md px-1.5 py-0.5 font-mono font-bold tabular-nums ${
                  remaining === 0
                    ? 'bg-rose-500/20 text-rose-600 dark:text-rose-300'
                    : remaining <= 5
                      ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                      : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                }`}
              >
                {remaining === 0 ? (isEn ? 'Time up!' : '超时!') : `${remaining}s`}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* 4 Tool Tabs */}
      <div className="grid grid-cols-4 gap-1 border-b border-[var(--card-border)] bg-[var(--background)]/50 p-1.5 text-xs">
        {(
          [
            ['cloze', isEn ? '🧩 Cloze' : '🧩 挖空'],
            ['checklist', isEn ? '✅ Points' : '✅ 得分点'],
            ['mnemonic', isEn ? '⚡ Mnemonic' : '⚡ 口诀'],
            ['related', isEn ? `🔗 Compare(${related.length})` : `🔗 对比(${related.length})`],
          ] as Array<[ToolkitTab, string]>
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`rounded-xl py-1.5 text-center font-semibold transition ${
              tab === id
                ? 'bg-[var(--card)] text-[var(--brand)] shadow-sm ring-1 ring-[var(--card-border)]'
                : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Tool Body */}
      <div className="max-h-[420px] flex-1 overflow-y-auto p-4 text-xs">
        {/* Tab 1: Zero-Latency Offline Keyword Cloze */}
        {tab === 'cloze' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                {([['light', isEn ? 'Light' : '轻度'], ['medium', isEn ? 'Medium' : '标准'], ['hard', isEn ? 'Closed' : '闭卷']] as const).map(([d, lbl]) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => {
                      setClozeDensity(d);
                      setRevealedBlanks(new Set());
                    }}
                    className={`rounded-lg border px-2 py-0.5 font-semibold ${
                      clozeDensity === d
                        ? 'border-[var(--brand)] bg-[var(--brand)]/15 text-[var(--brand)]'
                        : 'border-[var(--card-border)]'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-[var(--muted-foreground)] tabular-nums">
                  {revealedBlanks.size}/{cloze.blankCount}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const all = new Set<number>();
                    for (let i = 0; i < cloze.blankCount; i += 1) all.add(i);
                    setRevealedBlanks(all);
                  }}
                  className="text-[var(--brand)] hover:underline"
                >
                  {isEn ? 'Reveal All' : '全显'}
                </button>
                <button
                  type="button"
                  onClick={() => setRevealedBlanks(new Set())}
                  className="text-[var(--muted-foreground)] hover:underline"
                >
                  {isEn ? 'Hide All' : '全遮'}
                </button>
              </div>
            </div>

            {cloze.segments.length === 0 ? (
              <p className="rounded-xl bg-[var(--background)] p-4 text-center text-[var(--muted-foreground)]">
                {isEn ? 'No reference answer text for this CUE. Try the AI Voice Tutor for practice questions.' : '这条 CUE 暂无参考答案文本，可切换到「AI 语音陪练」生成变式考题。'}
              </p>
            ) : (
              <div className="rounded-2xl border border-[var(--card-border)] bg-[var(--background)] p-3.5 text-sm leading-7 whitespace-pre-wrap">
                {cloze.segments.map((seg, i) => {
                  if (!seg.isBlank || seg.blankIndex === undefined) {
                    return <span key={i}>{seg.text}</span>;
                  }
                  const open = revealedBlanks.has(seg.blankIndex);
                  return (
                    <button
                      key={i}
                      type="button"
                      onClick={() =>
                        setRevealedBlanks((prev) => {
                          const next = new Set(prev);
                          if (next.has(seg.blankIndex!)) next.delete(seg.blankIndex!);
                          else next.add(seg.blankIndex!);
                          return next;
                        })
                      }
                      className={`mx-0.5 inline-block rounded-md px-1.5 py-0.5 font-semibold transition ${
                        open
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : 'bg-[var(--brand)]/15 text-transparent hover:bg-[var(--brand)]/25 select-none'
                      }`}
                      title={open ? (isEn ? 'Click to hide' : '点击重新遮住') : (isEn ? 'Click to reveal' : '点击揭晓该关键词')}
                    >
                      {seg.text}
                    </button>
                  );
                })}
              </div>
            )}
            <p className="text-[11px] text-[var(--muted-foreground)]">
              {isEn ? '💡 Tap any blue blank to check keywords with zero latency.' : '💡 点击任意蓝色色块逐个核对关键词，零延迟离线强化精准记忆。'}
            </p>
          </div>
        )}

        {/* Tab 2: Marking Points Checklist + Scratchpad */}
        {tab === 'checklist' && (
          <div className="space-y-3">
            <div>
              <p className="mb-1.5 font-semibold text-[var(--muted-foreground)]">
                {isEn ? 'Closed-Book Scratchpad (jot key steps/formulas first)' : '闭卷速写草稿（翻面前先默写关键步骤/公式）'}
              </p>
              <textarea
                rows={3}
                value={scratchpad}
                onChange={(e) => setScratchpad(e.target.value)}
                placeholder={isEn ? 'Jot down key points or derivations here…' : '在此快速默写你的要点或公式推导…'}
                className="w-full rounded-xl border border-[var(--card-border)] bg-[var(--background)] p-2.5 text-xs outline-none focus:border-[var(--brand)]"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <p className="font-semibold">{isEn ? 'Marking Points Checklist' : '官方得分点逐条打勾'}</p>
                <span className="font-bold tabular-nums text-[var(--brand)]">
                  {isEn ? `Hit ${checkedPoints.size} / ${checklistItems.length}` : `命中 ${checkedPoints.size} / ${checklistItems.length}`}
                </span>
              </div>
              {checklistItems.length === 0 ? (
                <p className="text-[var(--muted-foreground)]">{isEn ? 'No marking points set for this card.' : '该卡片未设置分条得分点。'}</p>
              ) : (
                <div className="space-y-1.5">
                  {checklistItems.map((point, idx) => {
                    const checked = checkedPoints.has(idx);
                    return (
                      <label
                        key={idx}
                        className={`flex cursor-pointer items-start gap-2 rounded-xl border p-2.5 transition ${
                          checked
                            ? 'border-emerald-500/40 bg-emerald-500/10'
                            : 'border-[var(--card-border)] bg-[var(--background)]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setCheckedPoints((prev) => {
                              const next = new Set(prev);
                              if (next.has(idx)) next.delete(idx);
                              else next.add(idx);
                              return next;
                            })
                          }
                          className="mt-0.5 h-4 w-4 shrink-0 accent-emerald-600"
                        />
                        <span className="leading-relaxed">{point}</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            {checklistItems.length > 0 && onQuickRate && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--brand)]/30 bg-[var(--brand)]/5 p-2.5">
                <span className="font-semibold">{isEn ? 'Suggested: ' : '推荐：'}{checklistRecommendation.label}</span>
                <button
                  type="button"
                  onClick={() => onQuickRate(checklistRecommendation.status, checklistRecommendation.grade)}
                  className="rounded-lg bg-[var(--brand)] px-3 py-1 font-bold text-white dark:text-[#202124]"
                >
                  {isEn ? 'Apply' : '一键套用'}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Tab 3: Local LLM Mnemonic & Exam Trap Generator */}
        {tab === 'mnemonic' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[var(--muted-foreground)]">
                {isEn ? 'Local AI mnemonic, analogy & exam traps (cached)' : '由本机大模型生成口诀、类比与避坑点（自动缓存）'}
              </p>
              <button
                type="button"
                disabled={mnemonicLoading}
                onClick={() => void generateMnemonic()}
                className="shrink-0 rounded-xl bg-[var(--brand)] px-3 py-1.5 font-semibold text-white disabled:opacity-50 dark:text-[#202124]"
              >
                {mnemonicLoading ? (isEn ? 'Generating…' : '生成中…') : mnemonic ? (isEn ? 'Regenerate' : '重新生成') : (isEn ? '⚡ Generate' : '⚡ 一键生成口诀')}
              </button>
            </div>
            {mnemonicLoading && (
              <AiProgressBar
                active={mnemonicLoading}
                stepIndex={mnemonicStep}
                totalSteps={2}
                stepLabel={
                  mnemonicStep === 1
                    ? (isEn ? 'Connecting to local model…' : '探测并连接本机模型…')
                    : (isEn ? 'Generating mnemonic, analogy & exam traps…' : '流式生成记忆口诀、生活类比与避坑点…')
                }
                percent={mnemonic ? Math.min(96, Math.max(mnemonicSmooth.percent, Math.round(35 + Math.min(60, mnemonic.length / 4)))) : mnemonicSmooth.percent}
                detail={`${mnemonicSmooth.elapsedSec.toFixed(1)}s`}
                compact
              />
            )}
            {mnemonicError && (
              <p className="rounded-xl bg-rose-500/10 p-2.5 text-rose-600 dark:text-rose-300">{mnemonicError}</p>
            )}
            {mnemonic ? (
              <div className="rounded-2xl border border-[var(--card-border)] bg-[var(--background)] p-3.5 text-xs leading-6 whitespace-pre-wrap">
                {mnemonic}
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-[var(--card-border)] p-6 text-center text-[var(--muted-foreground)]">
                {isEn ? 'Click “⚡ Generate” above to extract a mnemonic and exam pitfall guide.' : '点击右上角「⚡ 一键生成口诀」，立即提炼这条 CUE 的记忆锚点与考场避坑指南。'}
              </div>
            )}
          </div>
        )}

        {/* Tab 4: Related / Confusable CUEs Side-by-Side Comparison */}
        {tab === 'related' && (
          <div className="space-y-2">
            <p className="text-[11px] text-[var(--muted-foreground)]">
              {isEn ? 'Compare confusable concepts in the same subject/unit:' : '同科 / 同单元易混概念对比（防止把相似考点张冠李戴）：'}
            </p>
            {related.length === 0 ? (
              <p className="rounded-xl bg-[var(--background)] p-4 text-center text-[var(--muted-foreground)]">
                {isEn ? 'No related cards in this subject yet.' : '暂无同科关联卡片。'}
              </p>
            ) : (
              related.map(({ cue: rel, reason }) => {
                const open = Boolean(expandedRelated[rel.id]);
                return (
                  <div
                    key={rel.id}
                    className="rounded-2xl border border-[var(--card-border)] bg-[var(--background)] p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="inline-block rounded bg-[var(--brand)]/10 px-1.5 py-0.5 text-[10px] font-semibold text-[var(--brand)]">
                          {reason}
                        </span>
                        <p className="mt-1 font-semibold leading-snug">{rel.prompt}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedRelated((prev) => ({ ...prev, [rel.id]: !prev[rel.id] }))
                        }
                        className="shrink-0 rounded-lg border border-[var(--card-border)] px-2 py-0.5 text-[11px] font-medium"
                      >
                        {open ? (isEn ? 'Hide' : '收起') : (isEn ? 'Compare' : '对照答案')}
                      </button>
                    </div>
                    {open && (
                      <div className="mt-2 border-t border-[var(--card-border)] pt-2 text-[11px] leading-relaxed text-[var(--muted-foreground)] whitespace-pre-wrap">
                        {rel.answer || rel.markingPoints?.join('\n') || (isEn ? 'No answer yet' : '暂无答案')}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
