'use client';

import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AiProgressBar } from '@/components/ui/ai-progress-bar';
import type { LearningStatus, StudyCue } from '@/lib/learning/schedule-control';
import { quizScoreToFsrsGrade, type FsrsGrade } from '@/lib/learning/cue-fsrs';
import { discoverLocalModelForTask, type DiscoveredLocalModel } from '@/lib/learning/local-model-router';
import { parseAiJson } from '@/lib/ai-json';

interface QuizQuestion {
  cue: StudyCue;
  questionText: string;
  isVariant: boolean;
  userAnswer: string;
}

interface GradedQuestion {
  cueId: string;
  score: number;
  feedback: string;
  missed: string;
  grade: FsrsGrade;
  status: LearningStatus;
}

export interface QuizFsrsCommitItem {
  cueId: string;
  status: LearningStatus;
  grade: FsrsGrade;
  note: string;
}

export default function CueExamQuizModal({
  scopeLabel,
  candidates,
  onClose,
  onCommitFsrs,
}: {
  scopeLabel: string;
  candidates: StudyCue[];
  onClose: () => void;
  onCommitFsrs: (items: QuizFsrsCommitItem[]) => void;
}) {
  const [phase, setPhase] = useState<'setup' | 'generating' | 'exam' | 'grading' | 'result'>('setup');
  const [count, setCount] = useState<number>(() => Math.min(5, Math.max(1, candidates.length)));
  const [quizStyle, setQuizStyle] = useState<'variant' | 'original'>('variant');
  const [minutes, setMinutes] = useState<0 | 5 | 10 | 15>(10);
  const [remainingSec, setRemainingSec] = useState(0);

  const [model, setModel] = useState<DiscoveredLocalModel | null>(null);
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [graded, setGraded] = useState<Record<string, GradedQuestion>>({});
  const [progressText, setProgressText] = useState('');
  const [error, setError] = useState('');
  const [committed, setCommitted] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void discoverLocalModelForTask('fast-compare')
      .then(({ picked }) => {
        if (!cancelled) setModel(picked);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (phase !== 'exam' || minutes <= 0) return;
    setRemainingSec(minutes * 60);
    const id = window.setInterval(() => {
      setRemainingSec((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [phase, minutes]);

  const pickedCues = useMemo(() => candidates.slice(0, Math.min(count, candidates.length)), [candidates, count]);

  async function callFastModel(system: string, user: string, maxTokens = 512): Promise<string> {
    if (!model) throw new Error('未检测到运行中的本地大模型');
    const res = await fetch('/__desktop/v1/local-ai/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        port: model.port,
        protocol: model.protocol,
        model: model.id,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: `/no_think\n${user}` },
        ],
        stream: false,
        temperature: 0.35,
        maxTokens,
        enableThinking: false,
      }),
    });
    const payload = await res.json();
    if (!res.ok) throw new Error(payload?.error || `HTTP ${res.status}`);
    return String(payload?.result?.content ?? payload?.content ?? payload?.choices?.[0]?.message?.content ?? '').trim();
  }

  async function startQuiz() {
    setError('');
    if (!pickedCues.length) return;
    if (quizStyle === 'original' || !model) {
      setQuestions(
        pickedCues.map((cue) => ({
          cue,
          questionText: cue.prompt,
          isVariant: false,
          userAnswer: '',
        })),
      );
      setPhase('exam');
      return;
    }

    setPhase('generating');
    const built: QuizQuestion[] = [];
    for (let i = 0; i < pickedCues.length; i += 1) {
      const cue = pickedCues[i];
      setProgressText(`本机 ${model.id} 正在生成第 ${i + 1} / ${pickedCues.length} 道变式考题…`);
      try {
        const text = await callFastModel(
          '你是高效的考试命题老师。请把给定知识点改写成 1 道全新的考前小测题（换情景、换角度或设计小案例，不要照抄原题干，不要附带答案，控制在 120 字以内，保持原学科语言风格）。直接输出题干文本即可。',
          `学科：${cue.subjectName}${cue.unit ? ` · ${cue.unit}` : ''}\n原题：${cue.prompt}\n参考要点：${cue.answer || cue.markingPoints.join('；') || '无'}`,
          280,
        );
        built.push({
          cue,
          questionText: text || cue.prompt,
          isVariant: Boolean(text),
          userAnswer: '',
        });
      } catch {
        built.push({ cue, questionText: cue.prompt, isVariant: false, userAnswer: '' });
      }
    }
    setQuestions(built);
    setPhase('exam');
  }

  async function submitAndGrade() {
    setError('');
    setPhase('grading');
    const results: Record<string, GradedQuestion> = {};

    for (let i = 0; i < questions.length; i += 1) {
      const q = questions[i];
      setProgressText(`正在批改第 ${i + 1} / ${questions.length} 题…`);
      const ans = q.userAnswer.trim();

      if (!ans) {
        results[q.cue.id] = {
          cueId: q.cue.id,
          score: 0,
          feedback: '未作答。建议回看参考答案并重新巩固。',
          missed: q.cue.markingPoints.join('；') || q.cue.answer || '',
          grade: 1,
          status: 'unclear',
        };
        continue;
      }

      if (!model) {
        // Offline fallback grading
        const mapped = quizScoreToFsrsGrade(ans.length >= 20 ? 75 : 50);
        results[q.cue.id] = {
          cueId: q.cue.id,
          score: ans.length >= 20 ? 75 : 50,
          feedback: '未连接本地大模型，请对照下方参考答案手动调整档位。',
          missed: '',
          grade: mapped.grade,
          status: mapped.status,
        };
        continue;
      }

      try {
        const raw = await callFastModel(
          `你是极速阅卷老师。按语义等价批改学生作答（中英同义表达均算对），直接输出严格 JSON，不要 Markdown：
{"score": 0到100整数, "feedback": "1-2句简明中文点评", "missed": "遗漏的关键得分点，无则留空字符串"}`,
          `【考题】${q.questionText}\n【学生作答】${ans}\n【参考答案】${q.cue.answer || '无'}\n【官方得分点】${q.cue.markingPoints.join('；') || '无'}`,
          380,
        );
        const parsed = parseAiJson(raw) as { score?: unknown; feedback?: unknown; missed?: unknown };
        const score = Math.max(0, Math.min(100, Math.round(Number(parsed.score ?? 60) || 0)));
        const mapped = quizScoreToFsrsGrade(score);
        results[q.cue.id] = {
          cueId: q.cue.id,
          score,
          feedback: typeof parsed.feedback === 'string' && parsed.feedback.trim() ? parsed.feedback.trim() : '已完成语义批改。',
          missed: typeof parsed.missed === 'string' ? parsed.missed.trim() : '',
          grade: mapped.grade,
          status: mapped.status,
        };
      } catch {
        const mapped = quizScoreToFsrsGrade(65);
        results[q.cue.id] = {
          cueId: q.cue.id,
          score: 65,
          feedback: '本题 AI 解析格式异常，请对照答案微调评级。',
          missed: '',
          grade: mapped.grade,
          status: mapped.status,
        };
      }
    }

    setGraded(results);
    setPhase('result');
  }

  const avgScore = useMemo(() => {
    const vals = Object.values(graded);
    if (!vals.length) return 0;
    return Math.round(vals.reduce((sum, item) => sum + item.score, 0) / vals.length);
  }, [graded]);

  function commitAllToFsrs() {
    const items: QuizFsrsCommitItem[] = questions.map((q) => {
      const g = graded[q.cue.id];
      const grade: FsrsGrade = g?.grade ?? 2;
      const status: LearningStatus = grade === 1 ? 'unclear' : grade === 2 ? 'partial' : 'stable';
      return {
        cueId: q.cue.id,
        status,
        grade,
        note: `考前 AI 小测得分 ${g?.score ?? 0}%：${g?.feedback ?? ''}`.slice(0, 240),
      };
    });
    onCommitFsrs(items);
    setCommitted(true);
  }

  const formatClock = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[180] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="考前 AI 组卷小测"
    >
      <div className="flex max-h-[90dvh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-[var(--card-border)] bg-[var(--card)] shadow-2xl">
        {/* Header */}
        <header className="flex items-center justify-between gap-3 border-b border-[var(--card-border)] px-5 py-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="material-icons-round text-xl text-[var(--brand)]">assignment</span>
            <h2 className="text-lg font-bold">考前 AI 组卷小测</h2>
            <span className="rounded-full bg-[var(--brand)]/10 px-2.5 py-0.5 text-xs font-semibold text-[var(--brand)]">
              {scopeLabel}
            </span>
            {model && (
              <span className="rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                本机：{model.id}
              </span>
            )}
          </div>
          <div className="flex items-center gap-3">
            {phase === 'exam' && minutes > 0 && (
              <span className={`rounded-xl px-3 py-1 font-mono text-sm font-bold tabular-nums ${remainingSec <= 60 ? 'bg-rose-500/15 text-rose-600' : 'bg-black/5 dark:bg-white/10'}`}>
                ⏱️ {formatClock(remainingSec)}
              </span>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭小测"
              className="grid h-9 w-9 place-items-center rounded-full border border-[var(--card-border)] hover:bg-black/5 dark:hover:bg-white/10"
            >
              ×
            </button>
          </div>
        </header>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {error && <p className="mb-3 rounded-xl bg-rose-500/10 px-3 py-2 text-xs text-rose-600">{error}</p>}

          {phase === 'setup' && (
            <div className="space-y-5">
              <p className="text-sm text-[var(--muted-foreground)]">
                自动从当前范围中优先抽取**低保持率、顽固错题与临忘 CUE** 组成限时小测；交卷后由本机模型自动语义批改，并一键将掌握度回写进 FSRS 遗忘曲线！
              </p>

              <div className="grid gap-4 sm:grid-cols-3">
                <div className="rounded-2xl border border-[var(--card-border)] bg-[var(--background)]/60 p-4">
                  <p className="text-xs font-semibold text-[var(--muted-foreground)]">抽题数量（可用 {candidates.length} 题）</p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {[3, 5, 8, 10].map((n) => (
                      <button
                        key={n}
                        type="button"
                        disabled={candidates.length < 1}
                        onClick={() => setCount(Math.min(n, candidates.length))}
                        className={`rounded-xl border px-3 py-1.5 text-xs font-bold ${
                          count === Math.min(n, candidates.length)
                            ? 'border-[var(--brand)] bg-[var(--brand)] text-white dark:text-[#202124]'
                            : 'border-[var(--card-border)]'
                        }`}
                      >
                        {n} 题
                      </button>
                    ))}
                  </div>
                </div>

                <div className="rounded-2xl border border-[var(--card-border)] bg-[var(--background)]/60 p-4">
                  <p className="text-xs font-semibold text-[var(--muted-foreground)]">命题方式</p>
                  <div className="mt-2 flex flex-col gap-1.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setQuizStyle('variant')}
                      className={`rounded-xl border px-3 py-1.5 text-left font-semibold ${
                        quizStyle === 'variant' ? 'border-[var(--brand)] bg-[var(--brand)]/10 text-[var(--brand)]' : 'border-[var(--card-border)]'
                      }`}
                    >
                      ✨ AI 变式情景题（防背题干）
                    </button>
                    <button
                      type="button"
                      onClick={() => setQuizStyle('original')}
                      className={`rounded-xl border px-3 py-1.5 text-left font-semibold ${
                        quizStyle === 'original' ? 'border-[var(--brand)] bg-[var(--brand)]/10 text-[var(--brand)]' : 'border-[var(--card-border)]'
                      }`}
                    >
                      ⚡ 原题闭卷摸底（零等待）
                    </button>
                  </div>
                </div>

                <div className="rounded-2xl border border-[var(--card-border)] bg-[var(--background)]/60 p-4">
                  <p className="text-xs font-semibold text-[var(--muted-foreground)]">限时压力训练</p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {([0, 5, 10, 15] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setMinutes(m)}
                        className={`rounded-xl border px-2.5 py-1.5 text-xs font-bold ${
                          minutes === m
                            ? 'border-[var(--brand)] bg-[var(--brand)] text-white dark:text-[#202124]'
                            : 'border-[var(--card-border)]'
                        }`}
                      >
                        {m === 0 ? '不限' : `${m}分`}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-[var(--card-border)] bg-[var(--background)]/40 p-3.5 text-xs">
                <p className="font-semibold">本卷将优先抽考以下 {pickedCues.length} 个薄弱/高优考点：</p>
                <ul className="mt-2 space-y-1 text-[var(--muted-foreground)]">
                  {pickedCues.map((c, i) => (
                    <li key={c.id} className="truncate">
                      {i + 1}. [{c.subjectName}{c.unit ? ` · ${c.unit}` : ''}] {c.prompt}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {(phase === 'generating' || phase === 'grading') && (() => {
            const m = progressText.match(/(\d+)\s*\/\s*(\d+)/);
            const stepIdx = m ? Number(m[1]) : 1;
            const totalSt = m ? Math.max(1, Number(m[2])) : Math.max(1, pickedCues.length);
            const pct = Math.max(8, Math.min(98, Math.round(((stepIdx - 0.35) / totalSt) * 100)));
            return (
              <div className="mx-auto flex max-w-md flex-col items-stretch justify-center gap-4 py-14">
                <AiProgressBar
                  active
                  stepIndex={stepIdx}
                  totalSteps={totalSt}
                  stepLabel={progressText || (phase === 'generating' ? '正在生成变式考题…' : '正在语义批改试卷…')}
                  percent={pct}
                  detail={model?.id || 'Local AI'}
                />
                <p className="text-center text-xs text-[var(--muted-foreground)]">
                  已自动启用极速非思考模式（{model?.id || '本机模型'}）
                </p>
              </div>
            );
          })()}

          {phase === 'exam' && (
            <div className="space-y-4">
              {questions.map((q, idx) => (
                <div key={q.cue.id} className="rounded-2xl border border-[var(--card-border)] bg-[var(--background)]/60 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--muted-foreground)]">
                    <span className="font-bold text-[var(--brand)]">第 {idx + 1} 题 · {q.cue.subjectName}{q.cue.unit ? ` / ${q.cue.unit}` : ''}</span>
                    {q.isVariant && <span className="rounded bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">AI 变式题</span>}
                  </div>
                  <p className="mt-2 text-sm font-semibold leading-relaxed whitespace-pre-wrap">{q.questionText}</p>
                  <textarea
                    rows={3}
                    value={q.userAnswer}
                    onChange={(e) =>
                      setQuestions((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, userAnswer: e.target.value } : item)),
                      )
                    }
                    placeholder="闭卷写出你的核心思路、关键词或步骤（支持中英混写）…"
                    className="mt-3 w-full rounded-xl border border-[var(--card-border)] bg-[var(--card)] p-3 text-sm outline-none focus:border-[var(--brand)]"
                  />
                </div>
              ))}
            </div>
          )}

          {phase === 'result' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--brand)]/35 bg-[var(--brand)]/5 p-4">
                <div>
                  <p className="text-xs text-[var(--muted-foreground)]">本次考前小测综合掌握度</p>
                  <p className="text-3xl font-extrabold tabular-nums text-[var(--brand)]">{avgScore}%</p>
                </div>
                {committed ? (
                  <span className="rounded-xl bg-emerald-500/15 px-4 py-2 text-sm font-bold text-emerald-700 dark:text-emerald-300">
                    ✓ 已成功回写全部 {questions.length} 条 CUE 的 FSRS 遗忘曲线！
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={commitAllToFsrs}
                    className="rounded-2xl bg-[var(--brand)] px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:opacity-95 dark:text-[#202124]"
                  >
                    ✅ 一键回写全部 {questions.length} 条至 FSRS 遗忘曲线
                  </button>
                )}
              </div>

              {questions.map((q, idx) => {
                const g = graded[q.cue.id];
                return (
                  <div key={q.cue.id} className="space-y-2 rounded-2xl border border-[var(--card-border)] bg-[var(--background)]/60 p-4 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <strong className="text-sm">
                        第 {idx + 1} 题 · 得分{' '}
                        <span className={g && g.score >= 75 ? 'text-emerald-600 dark:text-emerald-300' : g && g.score >= 45 ? 'text-amber-600 dark:text-amber-300' : 'text-rose-600 dark:text-rose-300'}>
                          {g?.score ?? 0}%
                        </span>
                      </strong>
                      {!committed && g && (
                        <div className="flex items-center gap-1">
                          <span className="text-[var(--muted-foreground)]">FSRS 写回：</span>
                          {([1, 2, 3, 4] as const).map((gr) => (
                            <button
                              key={gr}
                              type="button"
                              onClick={() =>
                                setGraded((prev) => ({
                                  ...prev,
                                  [q.cue.id]: {
                                    ...prev[q.cue.id],
                                    grade: gr,
                                    status: gr === 1 ? 'unclear' : gr === 2 ? 'partial' : 'stable',
                                  },
                                }))
                              }
                              className={`rounded-lg border px-2 py-0.5 font-semibold ${
                                g.grade === gr
                                  ? 'border-[var(--brand)] bg-[var(--brand)] text-white dark:text-[#202124]'
                                  : 'border-[var(--card-border)]'
                              }`}
                            >
                              {gr === 1 ? '忘了' : gr === 2 ? '模糊' : gr === 3 ? '想起' : '秒过'}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    <p className="font-medium text-[var(--foreground)]">{q.questionText}</p>
                    <p className="rounded-xl bg-[var(--card)] p-2.5 text-[var(--muted-foreground)]">
                      <strong>AI 批改：</strong>{g?.feedback}
                      {g?.missed ? <span className="mt-1 block text-amber-700 dark:text-amber-300">漏写要点：{g.missed}</span> : null}
                    </p>
                    <details className="text-[11px] text-[var(--muted-foreground)]">
                      <summary className="cursor-pointer font-semibold">查看原参考答案与我的作答</summary>
                      <div className="mt-2 grid gap-2 sm:grid-cols-2">
                        <div className="rounded-lg bg-[var(--card)] p-2 whitespace-pre-wrap"><strong>我的作答：</strong>\n{q.userAnswer || '（未作答）'}</div>
                        <div className="rounded-lg bg-[var(--card)] p-2 whitespace-pre-wrap"><strong>参考答案：</strong>\n{q.cue.answer || q.cue.markingPoints.join('\n') || '无'}</div>
                      </div>
                    </details>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <footer className="flex items-center justify-between gap-3 border-t border-[var(--card-border)] px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-[var(--card-border)] px-4 py-2 text-xs font-semibold"
          >
            {phase === 'result' ? '完成关闭' : '取消'}
          </button>
          {phase === 'setup' && (
            <button
              type="button"
              disabled={!pickedCues.length}
              onClick={() => void startQuiz()}
              className="rounded-xl bg-[var(--brand)] px-5 py-2 text-sm font-bold text-white disabled:opacity-40 dark:text-[#202124]"
            >
              开始组卷小测（{pickedCues.length} 题）
            </button>
          )}
          {phase === 'exam' && (
            <button
              type="button"
              onClick={() => void submitAndGrade()}
              className="rounded-xl bg-[var(--brand)] px-5 py-2 text-sm font-bold text-white dark:text-[#202124]"
            >
              交卷并 AI 逐题批改 →
            </button>
          )}
        </footer>
      </div>
    </div>,
    document.body,
  );
}
