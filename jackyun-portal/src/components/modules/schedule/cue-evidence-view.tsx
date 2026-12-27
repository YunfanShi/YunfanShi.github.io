'use client';

import { useEffect, useMemo, useState } from 'react';
import LatexRenderer from '@/components/modules/latex-renderer';
import type { StudyCue } from '@/lib/learning/schedule-control';

type EvidenceFontScale = 'standard' | 'large' | 'xlarge';

const FONT_SCALE_KEY = 'jackyun_cue_evidence_font_scale_v1';

const SCALE_CLASSES: Record<EvidenceFontScale, { body: string; mp: string; katex: string }> = {
  standard: {
    body: 'text-[15.5px] sm:text-[16.5px] leading-7',
    mp: 'text-[14.5px] sm:text-[15.5px] leading-6',
    katex: '[&_.katex]:text-[1.08em]',
  },
  large: {
    body: 'text-[17.5px] sm:text-[19px] leading-8',
    mp: 'text-[16px] sm:text-[17.5px] leading-7',
    katex: '[&_.katex]:text-[1.14em]',
  },
  xlarge: {
    body: 'text-[20px] sm:text-[22px] leading-9',
    mp: 'text-[18px] sm:text-[20px] leading-8',
    katex: '[&_.katex]:text-[1.20em]',
  },
};

type ClauseRole = 'warning' | 'condition' | 'formula' | 'normal';

interface ParsedClause {
  text: string;
  role: ClauseRole;
}

const WARNING_RE = /(不能|不可|不要|切忌|切勿|严禁|易错|注意|陷阱|误区|避免|不可混淆|do not|don't|never|cannot|must not|avoid|beware|not equal)/i;
const CONDITION_RE = /(要求|条件|前提|当且仅当|仅当|必须|满足|定义域|取值范围|底数|真数|for\s+[a-z0-9,\s><=≠≤≥]+|where\s+|provided\s+that|subject\s+to|if\s+and\s+only\s+if|[a-zA-Z]\s*[<>≤≥≠]\s*-?\d)/i;
const MATH_HEAVY_RE = /(\$[^$]+\$|\\\([^)]+\\\)|\\\[[^\]]+\\\]|\\(?:frac|sqrt|log|ln|sin|cos|tan|sum|int|lim)\b|[a-zA-Z0-9)]\s*=\s*[^。，；,\n]{2,})/;

function classifyClause(raw: string): ClauseRole {
  const s = raw.trim();
  if (!s) return 'normal';
  if (WARNING_RE.test(s)) return 'warning';
  if (MATH_HEAVY_RE.test(s)) return 'formula';
  if (CONDITION_RE.test(s)) return 'condition';
  return 'normal';
}

function splitIntoClauses(paragraph: string): ParsedClause[] {
  // Split at Chinese/English sentence boundaries (。；; or ". " followed by uppercase/CJK) without breaking LaTeX
  const result: ParsedClause[] = [];
  let buf = '';
  let inMath = false;
  let mathDelim = '';

  const flush = () => {
    const trimmed = buf.trim();
    if (trimmed) {
      result.push({ text: trimmed, role: classifyClause(trimmed) });
    }
    buf = '';
  };

  for (let i = 0; i < paragraph.length; i += 1) {
    const ch = paragraph[i];
    const next = paragraph[i + 1] ?? '';

    if (!inMath) {
      if (ch === '$' && next === '$') {
        inMath = true;
        mathDelim = '$$';
        buf += '$$';
        i += 1;
        continue;
      }
      if (ch === '$') {
        inMath = true;
        mathDelim = '$';
        buf += '$';
        continue;
      }
      if (ch === '\\' && (next === '(' || next === '[')) {
        inMath = true;
        mathDelim = next === '(' ? '\\)' : '\\]';
        buf += ch + next;
        i += 1;
        continue;
      }
    } else {
      if (mathDelim === '$$' && ch === '$' && next === '$') {
        inMath = false;
        buf += '$$';
        i += 1;
        continue;
      }
      if (mathDelim === '$' && ch === '$') {
        inMath = false;
        buf += '$';
        continue;
      }
      if ((mathDelim === '\\)' || mathDelim === '\\]') && ch === '\\' && next === mathDelim[1]) {
        inMath = false;
        buf += ch + next;
        i += 1;
        continue;
      }
    }

    buf += ch;
    if (!inMath) {
      if (ch === '。' || ch === '；' || ch === ';') {
        flush();
      } else if (ch === '.' && (next === ' ' || next === '\n' || i === paragraph.length - 1)) {
        const trimmedBuf = buf.trim();
        const isNumberedPrefix = /^(?:[-•*]\s*)?\d{1,2}\.$/.test(trimmedBuf);
        const isAbbreviation = /(?:e\.g|i\.e|vs|fig|eq|no|dr|mr|ms|st|approx|etc)\.$/i.test(trimmedBuf);
        if (!isNumberedPrefix && !isAbbreviation) {
          const lookahead = paragraph.slice(i + 1).trimStart();
          if (!lookahead || /^[A-Z\u4e00-\u9fff]/.test(lookahead)) {
            flush();
          }
        }
      }
    }
  }
  flush();
  return result;
}

interface BilingualBlock {
  lang?: 'EN' | '中文';
  text: string;
}

function splitBilingualBlocks(answer: string): BilingualBlock[] {
  // Unescape literal "\n" sequences (without touching LaTeX commands like \neq, \nu, \nabla)
  const normalized = answer
    .replace(/\\r\\n/g, '\n')
    .replace(/\\n(?![a-z])/g, '\n')
    .replace(/\\r/g, '')
    .replace(/(^|\n)(\d{1,2}\.)\s*\n+\s*/g, '$1$2 ');
  const lines = normalized.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const blocks: BilingualBlock[] = [];
  for (const line of lines) {
    const enMatch = line.match(/^(?:English|EN)\s*[:：]\s*(.+)$/i);
    if (enMatch) {
      blocks.push({ lang: 'EN', text: enMatch[1].trim() });
      continue;
    }
    const zhMatch = line.match(/^(?:中文|Chinese|ZH)\s*[:：]\s*(.+)$/i);
    if (zhMatch) {
      blocks.push({ lang: '中文', text: zhMatch[1].trim() });
      continue;
    }
    blocks.push({ text: line });
  }
  return blocks;
}

function EmphasizedProse({ text }: { text: string }) {
  // Highlight **bold**, 「quoted terms」, and inline inequalities/conditions when outside LaTeX
  const segments = text.split(/(\*\*[^*]+\*\*|「[^」]+」)/g).filter(Boolean);
  return (
    <>
      {segments.map((seg, idx) => {
        if (seg.startsWith('**') && seg.endsWith('**')) {
          return (
            <strong key={idx} className="font-bold text-[var(--foreground)] underline decoration-[var(--brand)]/50 decoration-2 underline-offset-4">
              <LatexRenderer content={seg.slice(2, -2)} />
            </strong>
          );
        }
        if (seg.startsWith('「') && seg.endsWith('」')) {
          return (
            <span key={idx} className="rounded bg-[var(--brand)]/12 px-1.5 py-0.5 font-semibold text-[var(--foreground)]">
              <LatexRenderer content={seg} />
            </span>
          );
        }
        return <LatexRenderer key={idx} content={seg} />;
      })}
    </>
  );
}

export default function CueEvidenceView({ cue }: { cue: StudyCue }) {
  const [scale, setScale] = useState<EvidenceFontScale>('standard');

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(FONT_SCALE_KEY);
      if (saved === 'standard' || saved === 'large' || saved === 'xlarge') {
        setScale(saved);
      }
    } catch {
      /* ignore storage errors */
    }
  }, []);

  const updateScale = (next: EvidenceFontScale) => {
    setScale(next);
    try {
      window.localStorage.setItem(FONT_SCALE_KEY, next);
    } catch {
      /* ignore */
    }
  };

  const blocks = useMemo(() => (cue.answer ? splitBilingualBlocks(cue.answer) : []), [cue.answer]);
  const analyzedBlocks = useMemo(
    () => blocks.map((block) => ({ ...block, clauses: splitIntoClauses(block.text) })),
    [blocks],
  );

  const hasCondition = useMemo(
    () => analyzedBlocks.some((b) => b.clauses.some((c) => c.role === 'condition')),
    [analyzedBlocks],
  );
  const hasWarning = useMemo(
    () => analyzedBlocks.some((b) => b.clauses.some((c) => c.role === 'warning')),
    [analyzedBlocks],
  );
  const hasFormula = useMemo(
    () => analyzedBlocks.some((b) => b.clauses.some((c) => c.role === 'formula')),
    [analyzedBlocks],
  );

  const cls = SCALE_CLASSES[scale];

  return (
    <div className={cls.katex}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--card-border)]/70 pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold uppercase tracking-[.12em] text-[var(--brand)]">
            参考答案与判分依据
          </span>
          {hasFormula && (
            <span className="inline-flex items-center gap-1 rounded-md bg-[var(--brand)]/10 px-2 py-0.5 text-[11px] font-semibold text-[var(--brand)]">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--brand)]" />
              核心公式
            </span>
          )}
          {hasCondition && (
            <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
              关键条件
            </span>
          )}
          {hasWarning && (
            <span className="inline-flex items-center gap-1 rounded-md bg-rose-500/15 px-2 py-0.5 text-[11px] font-semibold text-rose-700 dark:text-rose-300">
              <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
              易错警示
            </span>
          )}
        </div>
        <div className="inline-flex items-center rounded-lg border border-[var(--card-border)] bg-[var(--background)]/60 p-0.5 text-[11px]">
          {(
            [
              ['standard', '标准'],
              ['large', '大字'],
              ['xlarge', '特大'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => updateScale(key)}
              className={`rounded-md px-2 py-0.5 font-semibold transition ${
                scale === key
                  ? 'bg-[var(--brand)] text-white dark:text-[#202124]'
                  : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {analyzedBlocks.length > 0 && (
        <div className="mt-3.5 space-y-2.5">
          {analyzedBlocks.map((block, bIdx) => (
            <div
              key={bIdx}
              className={
                block.lang
                  ? 'rounded-2xl border border-[var(--card-border)]/80 bg-[var(--background)]/45 p-4 sm:p-5'
                  : ''
              }
            >
              {block.lang && (
                <div className="mb-2.5 flex items-center gap-2">
                  <span
                    className={`rounded-md px-2 py-0.5 text-[11px] font-bold tracking-wide ${
                      block.lang === '中文'
                        ? 'bg-[var(--brand)]/15 text-[var(--brand)]'
                        : 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                    }`}
                  >
                    {block.lang === '中文' ? '中文核心理解' : 'English 标准表述'}
                  </span>
                </div>
              )}

              <div className={`space-y-1.5 ${cls.body}`}>
                {block.clauses.map((clause, cIdx) => {
                  if (clause.role === 'formula') {
                    return (
                      <div
                        key={cIdx}
                        className="rounded-xl border border-[var(--brand)]/25 border-l-[3px] border-l-[var(--brand)] bg-[var(--brand)]/[0.06] px-3.5 py-2.5 font-medium text-[var(--foreground)]"
                      >
                        <EmphasizedProse text={clause.text} />
                      </div>
                    );
                  }
                  if (clause.role === 'condition') {
                    return (
                      <div
                        key={cIdx}
                        className="rounded-xl border-l-[3px] border-amber-500 bg-amber-500/[0.08] px-3.5 py-2 text-[var(--foreground)]"
                      >
                        <span className="mr-2 inline-block rounded bg-amber-500/20 px-1.5 py-0.5 align-middle text-[11px] font-bold text-amber-800 dark:text-amber-200">
                          条件
                        </span>
                        <EmphasizedProse text={clause.text} />
                      </div>
                    );
                  }
                  if (clause.role === 'warning') {
                    return (
                      <div
                        key={cIdx}
                        className="rounded-xl border-l-[3px] border-rose-500 bg-rose-500/[0.08] px-3.5 py-2 font-medium text-rose-900 dark:text-rose-100"
                      >
                        <span className="mr-2 inline-block rounded bg-rose-500/20 px-1.5 py-0.5 align-middle text-[11px] font-bold text-rose-700 dark:text-rose-200">
                          易错
                        </span>
                        <EmphasizedProse text={clause.text} />
                      </div>
                    );
                  }
                  return (
                    <p key={cIdx} className="text-[var(--foreground)]/85">
                      <EmphasizedProse text={clause.text} />
                    </p>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {cue.markingPoints.length > 0 && (
        <div className="mt-5 rounded-2xl border border-[var(--brand)]/25 bg-[var(--brand)]/[0.04] p-4 sm:p-5">
          <p className="mb-3 text-xs font-bold uppercase tracking-[.1em] text-[var(--brand)]">
            得分点（作答需覆盖）
          </p>
          <ol className={`space-y-2.5 ${cls.mp}`}>
            {cue.markingPoints.map((point, idx) => (
              <li key={`${idx}-${point}`} className="flex items-start gap-2.5 font-medium text-[var(--foreground)]">
                <span className="mt-1 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-[var(--brand)]/15 text-[11px] font-bold text-[var(--brand)]">
                  {idx + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <EmphasizedProse text={point} />
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}

      {!cue.answer && !cue.markingPoints.length && (
        <p className="mt-3 text-base text-[var(--muted-foreground)]">
          这条 Cue 暂无参考答案或 marking points，请按自己的笔记核对。
        </p>
      )}
    </div>
  );
}
