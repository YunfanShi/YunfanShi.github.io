'use client';

import { useEffect, useState } from 'react';
import LatexRenderer from '@/components/modules/latex-renderer';
import DesktopCueImages from './desktop-cue-images';
import type { StudyCue } from '@/lib/learning/schedule-control';
import {
  CUE_EXAMPLE_KINDS,
  CUE_EXAMPLE_KIND_LABELS,
  parseCueExamples,
  type CueExample,
  type CueExampleKind,
} from '@/lib/learning/cue-examples';
import { createCueExchangeBundle } from '@/lib/learning/cue-exchange';
import {
  WEB_AI_PROVIDERS,
  getWebAiBridgeStatus,
  getWebAiProviderMeta,
  pickPreferredWebAiProvider,
  runCompanionWebAi,
  type WebAiProviderId,
} from '@/components/ai/desktop-web-ai-relay';

const KIND_BADGE_STYLES: Record<CueExampleKind, string> = {
  worked: 'bg-blue-500/15 text-blue-700 dark:text-blue-300',
  analogy: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  comparison: 'bg-violet-500/15 text-violet-700 dark:text-violet-300',
  diagram: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  image: 'bg-rose-500/15 text-rose-700 dark:text-rose-300',
};

function sanitizeSvg(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('<svg') || !trimmed.endsWith('</svg>')) return null;
  // Block any scripts, foreignObject, or inline event handlers for strict safety
  if (/<script|<foreignObject|\son[a-z]+\s*=|javascript:/i.test(trimmed)) return null;
  return trimmed;
}

function repairAndParseExamplesJson(rawInput: string): unknown[] {
  const stripped = String(rawInput || '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim();
  const fenced = stripped.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const base = (fenced ? fenced[1] : stripped).trim();

  // Undo single or repeated Markdown escaping (\[ \{ \} \] \_ \* \< \> \`)
  const unescapedMd = base
    .replace(/\\+([\[\]{}*_<>`])/g, '$1')
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/,\s*([}\]])/g, '$1');

  // Also handle JSON where quotes were backslash-escaped (e.g. [{\"id\":\"ex-1\"}])
  const unescapedQuotes = unescapedMd.replace(/\\+"/g, '"');

  // Fix stray single backslashes inside strings (e.g. LaTeX \frac, \sin, \theta, \mu) while keeping valid JSON escapes
  const fixStrayBackslashes = (s: string) =>
    s.replace(/\\(?!["\\/bfnrtu]|u[0-9a-fA-F]{4})/g, '\\\\');

  const extractSlice = (s: string) => {
    const arrStart = s.indexOf('[');
    const arrEnd = s.lastIndexOf(']');
    if (arrStart >= 0 && arrEnd > arrStart) return s.slice(arrStart, arrEnd + 1);
    const objStart = s.indexOf('{');
    const objEnd = s.lastIndexOf('}');
    if (objStart >= 0 && objEnd > objStart) return s.slice(objStart, objEnd + 1);
    return s;
  };

  const rawCandidates = [
    base,
    extractSlice(base),
    extractSlice(unescapedMd),
    fixStrayBackslashes(extractSlice(base)),
    fixStrayBackslashes(extractSlice(unescapedMd)),
    extractSlice(unescapedQuotes),
    fixStrayBackslashes(extractSlice(unescapedQuotes)),
  ];

  const unwrap = (val: unknown): unknown[] | null => {
    if (typeof val === 'string') {
      try { return unwrap(JSON.parse(val)); } catch { return null; }
    }
    if (Array.isArray(val)) return val;
    if (val && typeof val === 'object') {
      const rec = val as Record<string, unknown>;
      if (Array.isArray(rec.examples)) return rec.examples;
      if (Array.isArray(rec.items)) return rec.items;
      return [val];
    }
    return null;
  };

  let lastErr: unknown = null;
  for (const cand of rawCandidates) {
    try {
      const parsed = unwrap(JSON.parse(cand));
      if (parsed && parsed.length > 0) return parsed;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('无法解析模型返回的 JSON 实例');
}

export default function CueExamplesPanel({
  cue,
  onUpdateExamples,
  onClose,
}: {
  cue: StudyCue;
  onUpdateExamples?: (cueId: string, examples: CueExample[]) => void;
  onClose: () => void;
}) {
  const examples = cue.examples ?? [];
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [kind, setKind] = useState<CueExampleKind>('worked');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [walkthrough, setWalkthrough] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [aiLoading, setAiLoading] = useState(false);

  const resetForm = () => {
    setAdding(false);
    setEditingId(null);
    setKind('worked');
    setTitle('');
    setContent('');
    setWalkthrough('');
  };

  const startEdit = (item: CueExample) => {
    setEditingId(item.id);
    setAdding(true);
    setKind(item.kind);
    setTitle(item.title ?? '');
    setContent(item.content);
    setWalkthrough(item.walkthrough ?? '');
  };

  const saveForm = () => {
    if (!onUpdateExamples) return;
    const trimmedContent = content.trim();
    if (!trimmedContent) {
      setErrorMsg('请填写具体例子或解释内容。');
      return;
    }
    setErrorMsg('');
    const now = new Date().toISOString();
    if (editingId) {
      const next = examples.map((item) =>
        item.id === editingId
          ? {
              ...item,
              kind,
              title: title.trim() || undefined,
              content: trimmedContent,
              walkthrough: walkthrough.trim() || undefined,
            }
          : item,
      );
      onUpdateExamples(cue.id, next);
      setStatusMsg('已更新本卡实例');
    } else {
      const created: CueExample = {
        id: `ex-${Date.now().toString(36)}`,
        kind,
        ...(title.trim() ? { title: title.trim() } : {}),
        content: trimmedContent,
        ...(walkthrough.trim() ? { walkthrough: walkthrough.trim() } : {}),
        spoilerFree: true,
        source: 'user',
        createdAt: now,
      };
      onUpdateExamples(cue.id, [...examples, created]);
      setStatusMsg('已添加新实例');
    }
    resetForm();
    window.setTimeout(() => setStatusMsg(''), 2500);
  };

  const removeExample = (id: string) => {
    if (!onUpdateExamples) return;
    onUpdateExamples(
      cue.id,
      examples.filter((item) => item.id !== id),
    );
    setStatusMsg('已删除实例');
    window.setTimeout(() => setStatusMsg(''), 2000);
  };

  const copyChatGptPrompt = async () => {
    const bundle = createCueExchangeBundle([cue], new Date().toISOString(), { includePrompt: true, forAi: true });
    const prompt = [
      '请为下面这张 CUE 卡片补充 1–2 个通俗易懂的 examples（例如：1 个具体算式/场景例题 kind: "worked"，以及 1 个大白话类比 kind: "analogy"）。',
      '要求：content 用于帮我在翻面前立刻看懂题干在说什么（不要剧透答案），具体解法步骤放在 walkthrough（前端会自动折叠）；数学公式请用 $...$ 或 $$...$$，并返回可直接导入的合法 jackyun-cue-exchange JSON。',
      '',
      '```json',
      JSON.stringify(bundle, null, 2),
      '```',
    ].join('\n');
    try {
      await navigator.clipboard.writeText(prompt);
      setStatusMsg('已复制 ChatGPT 补例提示词，粘贴给外部大模型后直接导入 JSON 即可');
      window.setTimeout(() => setStatusMsg(''), 4000);
    } catch {
      setErrorMsg('复制失败，请检查剪贴板权限。');
    }
  };

  const generateWithLocalAi = async () => {
    if (!onUpdateExamples || aiLoading) return;
    setAiLoading(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const discRes = await fetch('/__desktop/v1/local-ai/discover', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      const disc = (await discRes.json().catch(() => ({}))) as {
        models?: Array<{ id: string; provider?: string; port?: number; protocol?: string }>;
        cloudProfiles?: Array<{ id: string; model?: string }>;
      };
      const localModel = disc.models?.[0];
      if (!localModel) {
        throw new Error('未检测到可用本地模型，建议使用上方「复制 ChatGPT 提示词」由外部大模型补充。');
      }
      const sysPrompt = '你是一个严谨的学科助教。请只输出合法 JSON 数组（不要 Markdown 围栏或多余文字），包含 2 项：一项 kind="analogy"（一句话大白话说明题干在问什么），一项 kind="worked"（给出具体算式/情境例子在 content，示范步骤放在 walkthrough，不要在 content 剧透答案）。格式：[{"id":"ex-1","kind":"analogy","title":"...","content":"..."},{"id":"ex-2","kind":"worked","title":"...","content":"...","walkthrough":"..."}]';
      const userPrompt = `学科：${cue.subjectName} / ${cue.unit}\n题目：${cue.prompt}\n${cue.subtitle ? `补充：${cue.subtitle}\n` : ''}${cue.answer ? `参考答案：${cue.answer}\n` : ''}`;
      const res = await fetch('/__desktop/v1/local-ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: localModel.id,
          port: localModel.port,
          protocol: localModel.protocol,
          stream: false,
          enableThinking: false,
          thinking_effort: 'off',
          messages: [
            { role: 'system', content: sysPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { choices?: Array<{ message?: { content?: string } }>; message?: { content?: string }; error?: { message?: string } | string };
      if (!res.ok || data.error) {
        const msg = typeof data.error === 'string' ? data.error : data.error?.message || `模型请求失败 (HTTP ${res.status})`;
        throw new Error(msg);
      }
      const rawText = String(data.choices?.[0]?.message?.content || data.message?.content || '').trim();
      const parsedRaw = repairAndParseExamplesJson(rawText);
      const parsed = parseCueExamples(parsedRaw).map((item, idx) => ({
        ...item,
        id: `ai-${Date.now().toString(36)}-${idx + 1}`,
        source: 'ai' as const,
        createdAt: new Date().toISOString(),
      }));
      if (!parsed.length) throw new Error('模型返回内容为空，请重试或使用外部大模型补充。');
      onUpdateExamples(cue.id, [...examples, ...parsed]);
      setStatusMsg(`已生成 ${parsed.length} 条参考实例（可随时编辑或删除）`);
      window.setTimeout(() => setStatusMsg(''), 3500);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : '生成实例失败');
    } finally {
      setAiLoading(false);
    }
  };

  const [webProvider, setWebProvider] = useState<WebAiProviderId>('chatgpt');
  const [webAiLoading, setWebAiLoading] = useState(false);
  useEffect(() => {
    void getWebAiBridgeStatus().then((st) => {
      if (st.openProviders.length > 0) {
        setWebProvider(pickPreferredWebAiProvider(st.openProviders, 'chatgpt'));
      }
    });
  }, []);

  const generateWithWebAi = async () => {
    if (!onUpdateExamples || webAiLoading) return;
    setWebAiLoading(true);
    setErrorMsg('');
    const meta = getWebAiProviderMeta(webProvider);
    setStatusMsg(`正在通过插件调用 ${meta.shortLabel} 生成实例…`);
    try {
      const prompt = [
        '你是一个严谨的学科助教。请只输出合法 JSON 数组（不要多余解释），为下面这张复习卡补充 2 条帮助理解题干的辅助实例：',
        '1. 一条 kind="analogy"：用一句大白话说明这道题到底在问什么；',
        '2. 一条 kind="worked"：给出具体算式或情境例子放在 content，分步示范放在 walkthrough，注意 content 不要直接剧透主卡答案。',
        'JSON 格式：[{"id":"ex-1","kind":"analogy","title":"大白话理解","content":"..."},{"id":"ex-2","kind":"worked","title":"具体例子","content":"...","walkthrough":"..."}]',
        '',
        `学科：${cue.subjectName} / ${cue.unit}`,
        `题目：${cue.prompt}`,
        cue.subtitle ? `补充：${cue.subtitle}` : '',
        cue.answer ? `参考答案（仅供避免出错，请勿在 content 剧透）：${cue.answer}` : '',
      ].filter(Boolean).join('\n');
      const res = await runCompanionWebAi({
        provider: webProvider,
        prompt,
        conversationMode: 'jackyun',
        source: 'cue-examples',
        onProgress: (p) => setStatusMsg(`${meta.shortLabel} · ${p.detail || p.stage}`),
      });
      const parsedRaw = repairAndParseExamplesJson(res.reply);
      const parsed = parseCueExamples(parsedRaw).map((item, idx) => ({
        ...item,
        id: `webai-${Date.now().toString(36)}-${idx + 1}`,
        source: 'ai' as const,
        createdAt: new Date().toISOString(),
      }));
      if (!parsed.length) throw new Error(`${meta.shortLabel} 返回内容中未解析到有效实例`);
      onUpdateExamples(cue.id, [...examples, ...parsed]);
      setStatusMsg(`已由 ${meta.shortLabel} 生成并写入 ${parsed.length} 条实例`);
      window.setTimeout(() => setStatusMsg(''), 4000);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : `调用 ${meta.shortLabel} 生成实例失败`);
      setStatusMsg('');
    } finally {
      setWebAiLoading(false);
    }
  };

  return (
    <aside
      aria-label="实例与附图辅助栏"
      className="flex max-h-[calc(100dvh-150px)] flex-col overflow-hidden rounded-3xl border border-[var(--card-border)] bg-[var(--card)] shadow-sm"
    >
      <header className="flex items-center justify-between gap-2 border-b border-[var(--card-border)] px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-[var(--foreground)]">实例与附图</h2>
          <p className="text-[11px] text-[var(--muted-foreground)]">辅助理解题干，不打断主卡视野</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭实例侧栏"
          className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-sm text-[var(--muted-foreground)] hover:bg-black/5 hover:text-[var(--foreground)] dark:hover:bg-white/10"
        >
          ×
        </button>
      </header>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-3.5">
        {/* Quick actions: Web LLM direct generation, prompt copy, manual add, local AI */}
        <div className="flex flex-wrap items-center gap-1.5">
          {onUpdateExamples && process.env.NEXT_PUBLIC_JACKYUN_DESKTOP === '1' && (
            <div className="inline-flex items-center overflow-hidden rounded-lg border border-emerald-500/40 bg-emerald-500/10">
              <select
                aria-label="选择网页大模型"
                value={webProvider}
                onChange={(e) => setWebProvider(e.target.value as WebAiProviderId)}
                disabled={webAiLoading}
                className="bg-transparent py-1 pl-2 pr-1 text-[11px] font-semibold text-emerald-700 outline-none dark:text-emerald-300"
              >
                {WEB_AI_PROVIDERS.map((p) => (
                  <option key={p.id} value={p.id} className="bg-[var(--card)] text-[var(--foreground)]">
                    {p.shortLabel}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={webAiLoading}
                onClick={() => void generateWithWebAi()}
                className="border-l border-emerald-500/30 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-500/20 disabled:opacity-50 dark:text-emerald-300"
                title="通过 JackYun Companion 插件直接调用所选网页大模型生成实例并自动写入卡片"
              >
                {webAiLoading ? '网页生成中…' : '网页大模型直出'}
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={() => void copyChatGptPrompt()}
            className="rounded-lg border border-[var(--brand)]/40 bg-[var(--brand)]/10 px-2.5 py-1 text-[11px] font-semibold text-[var(--brand)] hover:bg-[var(--brand)]/20"
            title="复制单卡 JSON 与提示词，粘贴给 ChatGPT 等外部大模型补充 examples 后直接导入"
          >
            复制外部大模型补例提示词
          </button>
          {onUpdateExamples && (
            <button
              type="button"
              onClick={() => {
                if (adding && !editingId) resetForm();
                else {
                  setEditingId(null);
                  setAdding(true);
                }
              }}
              className="rounded-lg border border-[var(--card-border)] bg-[var(--background)] px-2.5 py-1 text-[11px] font-semibold text-[var(--foreground)] hover:bg-black/5 dark:hover:bg-white/10"
            >
              {adding && !editingId ? '取消添加' : '+ 手动添加'}
            </button>
          )}
          {onUpdateExamples && process.env.NEXT_PUBLIC_JACKYUN_DESKTOP === '1' && (
            <button
              type="button"
              disabled={aiLoading}
              onClick={() => void generateWithLocalAi()}
              className="rounded-lg border border-[var(--card-border)] bg-[var(--background)] px-2.5 py-1 text-[11px] font-medium text-[var(--muted-foreground)] hover:text-[var(--foreground)] disabled:opacity-40"
              title="可选：调用本地小模型快速试生成 1–2 条实例"
            >
              {aiLoading ? '生成中…' : '本地小模型试生成'}
            </button>
          )}
        </div>

        {statusMsg && (
          <p role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-700 dark:text-emerald-300">
            {statusMsg}
          </p>
        )}
        {errorMsg && (
          <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs text-rose-600 dark:text-rose-300">
            {errorMsg}
          </p>
        )}

        {/* Inline add / edit form */}
        {adding && onUpdateExamples && (
          <div className="space-y-2 rounded-2xl border border-[var(--brand)]/40 bg-[var(--background)] p-3 text-xs">
            <div className="flex items-center gap-2">
              <select
                value={kind}
                onChange={(e) => setKind(e.target.value as CueExampleKind)}
                className="rounded-lg border border-[var(--card-border)] bg-[var(--card)] px-2 py-1 text-xs font-semibold"
              >
                {CUE_EXAMPLE_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {CUE_EXAMPLE_KIND_LABELS[k]}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={200}
                placeholder="小标题（可选，如：具体长什么样）"
                className="min-w-0 flex-1 rounded-lg border border-[var(--card-border)] bg-[var(--card)] px-2.5 py-1 text-xs"
              />
            </div>
            <textarea
              rows={3}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              maxLength={4000}
              placeholder="输入具体例子、人话解释或 LaTeX 公式（如：求 $(2x + \\frac{1}{x})^4(1-x)^3$ 中的常数项）"
              className="block w-full resize-y rounded-lg border border-[var(--card-border)] bg-[var(--card)] p-2 text-xs"
            />
            <textarea
              rows={2}
              value={walkthrough}
              onChange={(e) => setWalkthrough(e.target.value)}
              maxLength={4000}
              placeholder="示范步骤/拆解（可选，界面默认折叠以防剧透）"
              className="block w-full resize-y rounded-lg border border-[var(--card-border)] bg-[var(--card)] p-2 text-xs"
            />
            <div className="flex justify-end gap-1.5">
              <button
                type="button"
                onClick={resetForm}
                className="rounded-lg border border-[var(--card-border)] px-3 py-1 text-xs text-[var(--muted-foreground)]"
              >
                取消
              </button>
              <button
                type="button"
                onClick={saveForm}
                className="rounded-lg bg-[var(--brand)] px-3 py-1 text-xs font-semibold text-white dark:text-[#202124]"
              >
                {editingId ? '保存修改' : '保存到本卡'}
              </button>
            </div>
          </div>
        )}

        {/* Example cards */}
        {examples.length > 0 ? (
          <div className="space-y-2.5">
            {examples.map((item) => {
              const svgMarkup = item.kind === 'diagram' ? sanitizeSvg(item.content) : null;
              return (
                <article
                  key={item.id}
                  className="rounded-2xl border border-[var(--card-border)] bg-[var(--background)] p-3 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${KIND_BADGE_STYLES[item.kind]}`}>
                        {CUE_EXAMPLE_KIND_LABELS[item.kind]}
                      </span>
                      {item.title && <strong className="text-xs font-semibold text-[var(--foreground)]">{item.title}</strong>}
                      {item.source === 'ai' && (
                        <span className="rounded bg-black/5 px-1.5 py-0.5 text-[10px] text-[var(--muted-foreground)] dark:bg-white/10">
                          AI
                        </span>
                      )}
                    </div>
                    {onUpdateExamples && (
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => startEdit(item)}
                          className="rounded px-1.5 py-0.5 text-[10px] text-[var(--muted-foreground)] hover:bg-black/5 hover:text-[var(--foreground)] dark:hover:bg-white/10"
                        >
                          编辑
                        </button>
                        <button
                          type="button"
                          onClick={() => removeExample(item.id)}
                          className="rounded px-1.5 py-0.5 text-[10px] text-rose-500 hover:bg-rose-500/10"
                        >
                          删
                        </button>
                      </div>
                    )}
                  </div>

                  {svgMarkup ? (
                    <div
                      className="mt-2 overflow-x-auto rounded-xl border border-[var(--card-border)] bg-[var(--card)] p-2 [&_svg]:mx-auto [&_svg]:max-h-56 [&_svg]:max-w-full"
                      dangerouslySetInnerHTML={{ __html: svgMarkup }}
                    />
                  ) : item.content ? (
                    <div className="mt-2 whitespace-pre-wrap break-words leading-5 text-[var(--foreground)]">
                      <LatexRenderer content={item.content} />
                    </div>
                  ) : null}

                  {item.caption && (
                    <p className="mt-1.5 text-[11px] text-[var(--muted-foreground)]">{item.caption}</p>
                  )}

                  {item.walkthrough && (
                    <details className="mt-2 rounded-xl border border-[var(--card-border)] bg-[var(--card)] px-2.5 py-1.5">
                      <summary className="cursor-pointer font-semibold text-[var(--muted-foreground)] hover:text-[var(--foreground)]">
                        查看示范步骤（防剧透）
                      </summary>
                      <div className="mt-1.5 whitespace-pre-wrap break-words leading-5 text-[var(--foreground)]">
                        <LatexRenderer content={item.walkthrough} />
                      </div>
                    </details>
                  )}
                </article>
              );
            })}
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed border-[var(--card-border)] bg-[var(--background)] p-4 text-center text-xs text-[var(--muted-foreground)]">
            <p className="font-semibold text-[var(--foreground)]">这张 CUE 还没有补充实例</p>
            <p className="mt-1 leading-5">
              在「CUE 管理 → 导出修补」里交给 ChatGPT 批量补全 <code className="rounded bg-black/5 px-1 dark:bg-white/10">examples</code>，或点上方按钮复制单卡提示词 / 手动添加。
            </p>
          </div>
        )}

        {/* Desktop local images live cleanly here in sidebar mode */}
        {process.env.NEXT_PUBLIC_JACKYUN_DESKTOP === '1' && (
          <DesktopCueImages key={cue.id} cueId={cue.id} variant="sidebar" roleFilter="all" defaultUploadRole="example" />
        )}
      </div>
    </aside>
  );
}
