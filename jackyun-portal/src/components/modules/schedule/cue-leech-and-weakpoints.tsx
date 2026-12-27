'use client';

import { memo, useCallback, useEffect, useState } from 'react';
import type { StudyCue } from '@/lib/learning/schedule-control';
import { parseAiJson } from '@/lib/ai-json';
import { discoverLocalModelForTask } from '@/lib/learning/local-model-router';

export type CueWeakPoint = NonNullable<StudyCue['weakPoints']>[number];

export function mergeWeakPointsList(
  existing: StudyCue['weakPoints'],
  incoming: string[],
  source: CueWeakPoint['source'],
  nowIso = new Date().toISOString(),
): CueWeakPoint[] {
  const list = Array.isArray(existing) ? existing.map((w) => ({ ...w })) : [];
  for (const raw of incoming) {
    const clean = String(raw || '').replace(/\s+/g, ' ').trim().slice(0, 180);
    if (clean.length < 2) continue;
    const lower = clean.toLowerCase();
    const hit = list.find((item) => {
      const itemLower = item.text.toLowerCase();
      return itemLower === lower || itemLower.includes(lower) || lower.includes(itemLower);
    });
    if (hit) {
      hit.missCount = Math.min(99, (hit.missCount || 1) + 1);
      hit.updatedAt = nowIso;
      if (clean.length > hit.text.length && clean.length <= 140) hit.text = clean;
    } else {
      list.unshift({ text: clean, source, updatedAt: nowIso, missCount: 1 });
    }
  }
  return list
    .sort((a, b) => b.missCount - a.missCount || b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 8);
}

interface SplitSubCard {
  prompt: string;
  subtitle?: string;
  answer: string;
  markingPoints: string[];
}

async function callLocalCueRefactor(system: string, user: string): Promise<string> {
  const { picked } = await discoverLocalModelForTask('fast-compare');
  if (!picked) {
    throw new Error('未发现可用的本地模型，请确认 LM Studio 或 Ollama 已启动');
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort('timeout'), 45_000);
  try {
    const res = await fetch('/__desktop/v1/local-ai/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        port: picked.port,
        protocol: picked.protocol,
        model: picked.id,
        temperature: 0.3,
        maxTokens: 1200,
        stream: false,
        enableThinking: false,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      }),
    });
    const data = (await res.json().catch(() => null)) as {
      error?: string | { message?: string };
      result?: { content?: string };
      content?: string;
      message?: { content?: string };
      choices?: Array<{ message?: { content?: string } }>;
    } | null;
    if (!res.ok) {
      const detail = typeof data?.error === 'string' ? data.error : data?.error?.message;
      throw new Error(detail && detail.trim() ? detail : `本地模型请求失败（HTTP ${res.status}）`);
    }
    const text = String(
      data?.result?.content
      ?? data?.content
      ?? data?.message?.content
      ?? data?.choices?.[0]?.message?.content
      ?? '',
    ).trim();
    if (!text) throw new Error('模型未返回内容，请确认本地模型已加载');
    return text;
  } finally {
    clearTimeout(timer);
  }
}

export const CueWeakPointsBanner = memo(function CueWeakPointsBanner({
  cue,
  onClearWeakPoint,
  onAddWeakPoint,
}: {
  cue: StudyCue;
  onClearWeakPoint: (cueId: string, text: string) => void;
  onAddWeakPoint: (cueId: string, text: string) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState('');
  const points = cue.weakPoints ?? [];
  const hasAny = points.length > 0 || Boolean(cue.stuckStep?.trim());

  if (!hasAny && !adding) {
    return (
      <div className="mt-2 flex items-center justify-end">
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="inline-flex items-center gap-1 rounded-full border border-[var(--card-border)] px-2.5 py-0.5 text-[11px] text-[var(--muted-foreground)] hover:border-amber-500/40 hover:text-amber-600 dark:hover:text-amber-300"
        >
          <span className="material-icons-round text-xs">bookmark_add</span>
          <span>记录薄弱点</span>
        </button>
      </div>
    );
  }

  return (
    <div className="mt-2.5 rounded-2xl border border-amber-500/30 bg-amber-500/[0.07] px-3.5 py-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-semibold text-amber-800 dark:text-amber-200">
          <span className="material-icons-round text-sm">track_changes</span>
          <span>卡片薄弱点画像（上次漏点 / 卡点）</span>
        </span>
        <button
          type="button"
          onClick={() => setAdding((v) => !v)}
          className="text-[11px] font-medium text-amber-700 hover:underline dark:text-amber-300"
        >
          {adding ? '取消' : '+ 补充一条'}
        </button>
      </div>
      {cue.stuckStep?.trim() && (
        <p className="mt-1.5 text-[11.5px] text-amber-900/90 dark:text-amber-100/90">
          • 历史卡点：{cue.stuckStep}
        </p>
      )}
      {points.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {points.map((wp) => (
            <span
              key={wp.text}
              className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-[11px] text-amber-950 dark:text-amber-100"
            >
              <span>{wp.text}</span>
              {wp.missCount > 1 && (
                <span className="rounded-full bg-rose-500/20 px-1 text-[10px] font-bold text-rose-700 dark:text-rose-200">
                  ×{wp.missCount}
                </span>
              )}
              <button
                type="button"
                title="标记为已攻克并移除"
                onClick={() => onClearWeakPoint(cue.id, wp.text)}
                className="ml-0.5 rounded-full text-amber-700 hover:text-emerald-600 dark:text-amber-300 dark:hover:text-emerald-300"
              >
                ✓
              </button>
            </span>
          ))}
        </div>
      )}
      {adding && (
        <form
          className="mt-2 flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!draft.trim()) return;
            onAddWeakPoint(cue.id, draft.trim());
            setDraft('');
            setAdding(false);
          }}
        >
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="例如：容易漏写「在恒温条件下」或混淆外键约束…"
            className="min-w-0 flex-1 rounded-lg border border-[var(--card-border)] bg-[var(--background)] px-2.5 py-1 text-xs"
          />
          <button
            type="submit"
            className="rounded-lg bg-amber-500 px-3 py-1 text-xs font-semibold text-white hover:bg-amber-600"
          >
            保存
          </button>
        </form>
      )}
    </div>
  );
});

export const CueLeechInterventionPanel = memo(function CueLeechInterventionPanel({
  cue,
  lapses,
  onCreateSplitCues,
  onUpdateCueContent,
}: {
  cue: StudyCue;
  lapses: number;
  onCreateSplitCues: (sourceCue: StudyCue, cards: SplitSubCard[], suspendOriginal: boolean) => void;
  onUpdateCueContent: (cueId: string, patch: Partial<Pick<StudyCue, 'prompt' | 'answer' | 'stuckStep'>>) => void;
}) {
  const [busyMode, setBusyMode] = useState<'split' | 'cloze' | 'mnemonic' | null>(null);
  const [error, setError] = useState('');
  const [splitPreview, setSplitPreview] = useState<SplitSubCard[] | null>(null);
  const [clozePreview, setClozePreview] = useState<string | null>(null);
  const [mnemonicPreview, setMnemonicPreview] = useState<string | null>(null);
  const [doneNotice, setDoneNotice] = useState('');

  useEffect(() => {
    setSplitPreview(null);
    setClozePreview(null);
    setMnemonicPreview(null);
    setError('');
    setDoneNotice('');
  }, [cue.id]);

  const updateSplitCard = useCallback((idx: number, patch: Partial<SplitSubCard>) => {
    setSplitPreview((prev) => (prev ? prev.map((c, i) => (i === idx ? { ...c, ...patch } : c)) : prev));
  }, []);

  const removeSplitCard = useCallback((idx: number) => {
    setSplitPreview((prev) => {
      if (!prev) return null;
      const next = prev.filter((_, i) => i !== idx);
      return next.length ? next : null;
    });
  }, []);

  const addEmptySplitCard = useCallback(() => {
    setSplitPreview((prev) => [
      ...(prev ?? []),
      { prompt: '', subtitle: '', answer: '', markingPoints: [] },
    ]);
  }, []);

  const runSplit = useCallback(async () => {
    setBusyMode('split');
    setError('');
    setDoneNotice('');
    try {
      const raw = await callLocalCueRefactor(
        '你是精准的闪卡重构教练。直接输出严格合法的 JSON 数组（不要 Markdown 代码块），把一道反复遗忘的复杂 CUE 拆成 2 到 3 张独立、短小、易回忆的原子卡片。每张卡必须填全 prompt、subtitle（可选简短提示）、answer 和 markingPoints（2-4条得分点）。格式：[{"prompt":"小问题","subtitle":"简短提示（可空）","answer":"简短精准答案","markingPoints":["要点1","要点2"]}]',
        `科目：${cue.subjectName}\n单元：${cue.unit || '未分单元'}\n原题：${cue.prompt}\n原答案：${cue.answer || '（无）'}\n原得分点：${(cue.markingPoints ?? []).join('；') || '（无）'}`,
      );
      const parsed = parseAiJson(raw) as SplitSubCard[] | null;
      const valid = (Array.isArray(parsed) ? parsed : [])
        .filter((item) => item && typeof item.prompt === 'string' && item.prompt.trim().length >= 4)
        .slice(0, 3)
        .map((item) => ({
          prompt: item.prompt.trim(),
          subtitle: typeof item.subtitle === 'string' ? item.subtitle.trim() : '',
          answer: typeof item.answer === 'string' ? item.answer.trim() : '',
          markingPoints: Array.isArray(item.markingPoints)
            ? item.markingPoints.filter((p: unknown): p is string => typeof p === 'string' && p.trim().length > 0).slice(0, 6)
            : [],
        }));
      if (!valid.length) throw new Error('模型未能生成有效拆卡，请重试');
      setSplitPreview(valid);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'AI 拆卡失败');
    } finally {
      setBusyMode(null);
    }
  }, [cue]);

  const runCloze = useCallback(async () => {
    setBusyMode('cloze');
    setError('');
    setDoneNotice('');
    try {
      const raw = await callLocalCueRefactor(
        '你是闪卡重构专家。直接输出 JSON：{"prompt":"改写后的填空/对比问句（更短、抓关键词、一眼看懂考点）"}，不要任何多余解释。',
        `原题：${cue.prompt}\n原答案：${cue.answer || '（无）'}`,
      );
      const parsed = parseAiJson(raw) as { prompt?: string } | null;
      const nextPrompt = typeof parsed?.prompt === 'string' ? parsed.prompt.trim() : '';
      if (!nextPrompt) throw new Error('未能生成填空对比问句');
      setClozePreview(nextPrompt);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'AI 改写失败');
    } finally {
      setBusyMode(null);
    }
  }, [cue]);

  const runMnemonic = useCallback(async () => {
    setBusyMode('mnemonic');
    setError('');
    setDoneNotice('');
    try {
      const raw = await callLocalCueRefactor(
        '你是记忆宫殿教练。直接输出 JSON：{"mnemonic":"一句极简好记的中文口诀或生活类比（不超过 60 字）"}，不要任何多余解释。',
        `原题：${cue.prompt}\n原答案：${cue.answer || '（无）'}`,
      );
      const parsed = parseAiJson(raw) as { mnemonic?: string } | null;
      const tip = typeof parsed?.mnemonic === 'string' ? parsed.mnemonic.trim() : '';
      if (!tip) throw new Error('未能生成记忆口诀');
      setMnemonicPreview(tip);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'AI 生成口诀失败');
    } finally {
      setBusyMode(null);
    }
  }, [cue]);

  return (
    <div className="mt-2.5 rounded-2xl border border-rose-500/35 bg-rose-500/[0.07] px-3.5 py-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-semibold text-rose-700 dark:text-rose-200">
          <span className="material-icons-round text-sm">psychology_alt</span>
          <span>顽固错题干预（{lapses > 0 ? `已失误 ${lapses} 次` : '近期连续不稳'}）· 建议重构而非死背</span>
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={Boolean(busyMode)}
            onClick={() => void runSplit()}
            className="rounded-lg border border-rose-500/35 bg-rose-500/15 px-2.5 py-1 text-[11px] font-semibold text-rose-800 hover:bg-rose-500/25 disabled:opacity-50 dark:text-rose-100"
          >
            {busyMode === 'split' ? '拆卡中…' : '✂️ AI 拆成 2–3 张小卡'}
          </button>
          <button
            type="button"
            disabled={Boolean(busyMode)}
            onClick={() => void runCloze()}
            className="rounded-lg border border-[var(--card-border)] bg-[var(--background)]/70 px-2.5 py-1 text-[11px] font-semibold hover:bg-[var(--background)] disabled:opacity-50"
          >
            {busyMode === 'cloze' ? '改写中…' : '🧩 转填空/对比卡'}
          </button>
          <button
            type="button"
            disabled={Boolean(busyMode)}
            onClick={() => void runMnemonic()}
            className="rounded-lg border border-[var(--card-border)] bg-[var(--background)]/70 px-2.5 py-1 text-[11px] font-semibold hover:bg-[var(--background)] disabled:opacity-50"
          >
            {busyMode === 'mnemonic' ? '生成中…' : '💡 生成记忆口诀'}
          </button>
        </div>
      </div>

      {error && <p className="mt-1.5 text-[11px] font-semibold text-rose-600 dark:text-rose-300">{error}</p>}
      {doneNotice && <p className="mt-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">✓ {doneNotice}</p>}

      {splitPreview && (
        <div className="mt-2.5 space-y-2.5 rounded-xl border border-[var(--card-border)] bg-[var(--background)]/90 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11.5px] font-semibold">AI 已拆解为 {splitPreview.length} 张小步子概念卡（可直接编辑全部字段）：</span>
            <button
              type="button"
              onClick={addEmptySplitCard}
              className="rounded-md border border-[var(--card-border)] px-2 py-0.5 text-[10.5px] font-semibold hover:bg-black/5 dark:hover:bg-white/10"
            >
              + 加一张小卡
            </button>
          </div>
          {splitPreview.map((item, idx) => (
            <div key={idx} className="space-y-1.5 rounded-lg border border-[var(--card-border)] bg-[var(--card)]/70 p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-[var(--brand)]">小卡 #{idx + 1}</span>
                {splitPreview.length > 1 && (
                  <button
                    type="button"
                    onClick={() => removeSplitCard(idx)}
                    className="text-[10.5px] text-rose-500 hover:underline"
                  >
                    移除
                  </button>
                )}
              </div>
              <label className="block">
                <span className="text-[10px] text-[var(--muted-foreground)]">题目（Prompt）</span>
                <input
                  type="text"
                  value={item.prompt}
                  onChange={(e) => updateSplitCard(idx, { prompt: e.target.value })}
                  placeholder="输入小卡问题…"
                  className="mt-0.5 w-full rounded-md border border-[var(--card-border)] bg-[var(--background)] px-2 py-1 text-xs text-[var(--foreground)] outline-none focus:border-[var(--brand)]"
                />
              </label>
              <label className="block">
                <span className="text-[10px] text-[var(--muted-foreground)]">补充提示（可选）</span>
                <input
                  type="text"
                  value={item.subtitle ?? ''}
                  onChange={(e) => updateSplitCard(idx, { subtitle: e.target.value })}
                  placeholder="例如考点范围或提示词（可留空）"
                  className="mt-0.5 w-full rounded-md border border-[var(--card-border)] bg-[var(--background)] px-2 py-1 text-[11.5px] text-[var(--foreground)] outline-none focus:border-[var(--brand)]"
                />
              </label>
              <label className="block">
                <span className="text-[10px] text-[var(--muted-foreground)]">参考答案（Answer）</span>
                <textarea
                  rows={2}
                  value={item.answer}
                  onChange={(e) => updateSplitCard(idx, { answer: e.target.value })}
                  placeholder="输入简短精准的参考答案…"
                  className="mt-0.5 w-full rounded-md border border-[var(--card-border)] bg-[var(--background)] px-2 py-1 text-[11.5px] text-[var(--foreground)] outline-none focus:border-[var(--brand)]"
                />
              </label>
              <label className="block">
                <span className="text-[10px] text-[var(--muted-foreground)]">得分点（每行一条 Marking Point）</span>
                <textarea
                  rows={2}
                  value={item.markingPoints.join('\n')}
                  onChange={(e) =>
                    updateSplitCard(idx, {
                      markingPoints: e.target.value
                        .split('\n')
                        .map((s) => s.trim())
                        .filter(Boolean),
                    })
                  }
                  placeholder="每行一条关键采分点…"
                  className="mt-0.5 w-full rounded-md border border-[var(--card-border)] bg-[var(--background)] px-2 py-1 text-[11.5px] text-[var(--foreground)] outline-none focus:border-[var(--brand)]"
                />
              </label>
            </div>
          ))}
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <button
              type="button"
              onClick={() => {
                const cleaned = splitPreview
                  .map((c) => ({
                    prompt: c.prompt.trim(),
                    subtitle: (c.subtitle ?? '').trim() || undefined,
                    answer: c.answer.trim(),
                    markingPoints: c.markingPoints.map((p) => p.trim()).filter(Boolean),
                  }))
                  .filter((c) => c.prompt.length >= 2);
                if (!cleaned.length) {
                  setError('请至少填写 1 张有效小卡的题目');
                  return;
                }
                onCreateSplitCues(cue, cleaned, true);
                setSplitPreview(null);
                setDoneNotice(`已导入 ${cleaned.length} 张新小卡并归档原顽固卡`);
              }}
              className="rounded-lg bg-emerald-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
            >
              导入新卡并归档原卡
            </button>
            <button
              type="button"
              onClick={() => {
                const cleaned = splitPreview
                  .map((c) => ({
                    prompt: c.prompt.trim(),
                    subtitle: (c.subtitle ?? '').trim() || undefined,
                    answer: c.answer.trim(),
                    markingPoints: c.markingPoints.map((p) => p.trim()).filter(Boolean),
                  }))
                  .filter((c) => c.prompt.length >= 2);
                if (!cleaned.length) {
                  setError('请至少填写 1 张有效小卡的题目');
                  return;
                }
                onCreateSplitCues(cue, cleaned, false);
                setSplitPreview(null);
                setDoneNotice(`已导入 ${cleaned.length} 张新小卡（保留原卡）`);
              }}
              className="rounded-lg border border-[var(--card-border)] px-3 py-1 text-[11px] font-semibold"
            >
              仅导入新卡
            </button>
            <button
              type="button"
              onClick={() => setSplitPreview(null)}
              className="text-[11px] text-[var(--muted-foreground)] hover:underline"
            >
              放弃
            </button>
          </div>
        </div>
      )}

      {clozePreview && (
        <div className="mt-2.5 space-y-1.5 rounded-xl border border-[var(--card-border)] bg-[var(--background)]/80 p-2.5">
          <div className="text-[11px] font-semibold">建议改写题干：</div>
          <p className="text-xs">{clozePreview}</p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                onUpdateCueContent(cue.id, { prompt: clozePreview });
                setClozePreview(null);
                setDoneNotice('已更新为填空/对比题干');
              }}
              className="rounded-lg bg-[var(--brand)] px-3 py-1 text-[11px] font-semibold text-white"
            >
              应用新题干
            </button>
            <button type="button" onClick={() => setClozePreview(null)} className="text-[11px] text-[var(--muted-foreground)]">
              取消
            </button>
          </div>
        </div>
      )}

      {mnemonicPreview && (
        <div className="mt-2.5 space-y-1.5 rounded-xl border border-[var(--card-border)] bg-[var(--background)]/80 p-2.5">
          <div className="text-[11px] font-semibold">记忆口诀 / 类比锚点：</div>
          <p className="text-xs">{mnemonicPreview}</p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                onUpdateCueContent(cue.id, {
                  answer: cue.answer ? `${cue.answer}\n\n💡 口诀：${mnemonicPreview}` : `💡 口诀：${mnemonicPreview}`,
                });
                setMnemonicPreview(null);
                setDoneNotice('已将口诀追加到参考答案');
              }}
              className="rounded-lg bg-[var(--brand)] px-3 py-1 text-[11px] font-semibold text-white"
            >
              追加到卡片答案
            </button>
            <button type="button" onClick={() => setMnemonicPreview(null)} className="text-[11px] text-[var(--muted-foreground)]">
              取消
            </button>
          </div>
        </div>
      )}
    </div>
  );
});
