import { parseAiJson, readAiResponseContent } from '@/lib/ai-json';
import {
  resolveCuePracticeAdaptiveConfig,
  type CuePracticeAdaptiveConfig,
  type CuePracticePolicy,
  type CuePracticeState,
} from '@/lib/learning/cue-practice';
import type { LearningStatus, StudyCue } from '@/lib/learning/schedule-control';

export type CuePracticeAiSnapshot = {
  subjectName?: string;
  taskTitle?: string;
  totalCues: number;
  assessedCount: number;
  recentRatings: LearningStatus[];
  practice: CuePracticeState;
  cues: StudyCue[];
  policy: CuePracticePolicy;
  triggerReason?: string;
};

export type CuePracticeAiPlanResult = {
  adaptivePatch: Partial<CuePracticeAdaptiveConfig>;
  modelLabel: string;
};

interface ResolvedDesktopLlm {
  kind: 'profile' | 'local';
  label: string;
  model: string;
  port?: number;
  protocol?: string;
}

const SYSTEM_PROMPT = `你是 JackYun CUE 间隔重练系统的「AI 自适应调度总监」。你拥有对当前学习轮次中「间隔重练（Spaced Re-practice）」核心参数与优先队列的完整调度权。

你的职责：
1. 根据学生当前的实时作答表现（已完成题数、近期正确率、连续失误/疲劳度、待重练队列积压情况与每道错题的题干/失误次数）以及用户的自定义指令，动态决定最合适的重练策略。
2. 你必须把你的策略与理由「明确写出来」（strategyTitle、reasoning、actionPlan），让学生一眼看懂你为什么把单次重练题量定为 N 题、为什么这样安排回炉间隔、以及接下来优先攻克哪几道题。

你可以自由控制的全部参数（请根据场景大胆、合理调整，不要死守默认值）：
- batchSize (整数 1–6)：每次自动插入间隔重练时，连续重练几道题。
  * 例：用户要求「一次重练 4 题 / 考前冲刺」或积压较多且状态尚可 → 可设为 3 或 4（最高 6）；
  * 状态疲劳或连错严重 → 降为 1 或 2 保护心流；
  * 常规均衡 → 2 或 3。
- unclearGapMin / unclearGapMax (整数 1–12，且 min <= max)：「忘了（红题）」隔几道其他题回炉。
  * 紧缩强化常用 1–2 或 1–3；防疲劳可放宽到 2–4。
- partialGapMin / partialGapMax (整数 1–15，且 min <= max)：「模糊（黄题）」隔几道其他题巩固。
  * 理想难度点常用 2–5；冲刺可收紧至 2–3；轻负可放宽至 3–6。
- leechMaxBonus (整数 0–6)：连续多次失误的顽固题（Leech）最多额外增加多少道题的防疲劳缓冲。
- minBreathingGapUnclear (整数 0–6) / minBreathingGapPartial (整数 0–8)：相邻两次自动重练之间的最小呼吸间隔（至少隔几次其他作答才再次触发自动插入）。
- interleavePassed (布尔值)：是否在自动重练批次中穿插已通过项以巩固长时记忆并建立正反馈。
- passedConsolidationMinutes (整数 1–60)：已通过超过多少分钟的题可被穿插巩固。
- maxPassedPerBatch (整数 0–2)：单次连刷批次里最多穿插几道已通过项。
- priorityCueIds (字符串数组，可选)：从当前待重练队列的 cueId 中选出你认为最该优先攻克的 ID，按优先级从高到低排列（只能使用输入里真实存在的 cueId，不能编造）。
- perCueAfterOverrides (对象，可选)：对个别高危或特殊待重练 CUE 指定精确的延迟题数（key 为真实 cueId，value 为 1–15 的整数）。

绝对优先规则：
- 如果【用户自定义指令】中明确指定了数量或偏好（例如「一次让我重练 4 个」「一次复习 3 题」「忘了隔 1 题就回来」「不要穿插已通过的题」「轻负防疲劳」等），必须严格遵守用户的要求，并在 reasoning 与 actionPlan 中明确呼应。
- 只能输出严格 JSON，不要包含 Markdown 以外的多余解释。

输出 JSON 格式：
{
  "strategyTitle": "简短有力的中文策略标题（不超过20字，例如：考前 4 题连刷 · 红题极速回炉）",
  "reasoning": "2-4句清晰自然的中文解释：说明你观察到的当前表现/用户需求，以及为什么这样定题量与间隔",
  "actionPlan": [
    "具体规则1（例如：单次自动重练连刷 4 题，优先 3 道错题 + 1 道巩固题）",
    "具体规则2（例如：忘了的题 1–2 题内立刻回炉，模糊题 2–4 题巩固）",
    "具体规则3（例如：优先攻克当前连续失误的 2 道核心红题，防止遗忘加深）"
  ],
  "config": {
    "batchSize": 3,
    "unclearGapMin": 1,
    "unclearGapMax": 3,
    "partialGapMin": 2,
    "partialGapMax": 4,
    "leechMaxBonus": 2,
    "minBreathingGapUnclear": 1,
    "minBreathingGapPartial": 2,
    "interleavePassed": true,
    "passedConsolidationMinutes": 5,
    "maxPassedPerBatch": 1,
    "priorityCueIds": [],
    "perCueAfterOverrides": {}
  }
}`;

async function pickLightweightDesktopLlm(): Promise<ResolvedDesktopLlm | null> {
  if (typeof window === 'undefined') return null;

  // 1. Check user's configured cloud API profiles first (zero local CPU/RAM overhead)
  const cloudProfiles: ResolvedDesktopLlm[] = [];
  try {
    const profRes = await fetch('/__desktop/v1/local-ai/profiles', { cache: 'no-store' });
    if (profRes.ok) {
      const profData = await profRes.json().catch(() => ({}));
      const list = Array.isArray(profData?.result?.profiles) ? profData.result.profiles : [];
      for (const p of list as Array<{ id?: string; name?: string; model?: string; hasApiKey?: boolean; isDefault?: boolean }>) {
        if (!p?.id || !p.hasApiKey) continue;
        cloudProfiles.push({
          kind: 'profile',
          label: `☁️ ${p.name || p.model || 'Cloud AI'}`,
          model: `profile::${p.id}`,
        });
      }
    }
  } catch {
    // Ignore when running outside desktop shell
  }

  // 2. Check ALREADY-LOADED local models only (never autoStart/cold-load a model to avoid hurting performance)
  const loadedLocalModels: ResolvedDesktopLlm[] = [];
  try {
    const discRes = await fetch('/__desktop/v1/local-ai/discover', { cache: 'no-store' });
    if (discRes.ok) {
      const discData = await discRes.json().catch(() => ({}));
      const list = Array.isArray(discData?.result?.models)
        ? discData.result.models
        : Array.isArray(discData?.models)
          ? discData.models
          : [];
      for (const m of list as Array<{ id?: string; port?: number; protocol?: string; loaded?: boolean }>) {
        if (!m?.id || !m.loaded) continue;
        loadedLocalModels.push({
          kind: 'local',
          label: `💻 ${m.id}`,
          model: m.id,
          port: m.port,
          protocol: m.protocol,
        });
      }
    }
  } catch {
    // Ignore
  }

  // Respect saved cue-coach routing preference if it points to a ready profile or loaded local model
  try {
    const raw = window.localStorage.getItem('jackyun_local_model_routing_v1');
    if (raw) {
      const routing = JSON.parse(raw) as Record<string, string>;
      const pref = String(routing['cue-coach'] || '');
      if (pref) {
        const matchedProfile = cloudProfiles.find((p) => p.model === pref);
        if (matchedProfile) return matchedProfile;
        const matchedLocal = loadedLocalModels.find((m) => `${m.port}::${m.model}` === pref);
        if (matchedLocal) return matchedLocal;
      }
    }
  } catch {
    // Ignore
  }

  // Prefer cloud profile (zero local compute cost), then already-loaded local model
  return cloudProfiles[0] ?? loadedLocalModels[0] ?? null;
}

function buildUserContextPayload(snapshot: CuePracticeAiSnapshot): string {
  const cfg = resolveCuePracticeAdaptiveConfig(snapshot.policy);
  const cueById = new Map(snapshot.cues.map((c) => [c.id, c]));
  const recent = snapshot.recentRatings.slice(-12);
  const recentSummary = {
    count: recent.length,
    stable: recent.filter((r) => r === 'stable').length,
    partial: recent.filter((r) => r === 'partial').length,
    unclear: recent.filter((r) => r === 'unclear').length,
    sequence: recent.map((r) => (r === 'stable' ? '√' : r === 'partial' ? '△' : '○')).join(' '),
  };

  const pendingItems = snapshot.practice.pending.slice(0, 18).map((item) => {
    const cue = cueById.get(item.cueId);
    const res = snapshot.practice.results?.[item.cueId];
    return {
      cueId: item.cueId,
      prompt: (cue?.prompt ?? item.cueId).slice(0, 72),
      unit: cue?.unit || undefined,
      status: res?.status ?? item.status ?? 'partial',
      attempts: res?.attempts ?? 0,
      consecutiveFailures: res?.consecutiveFailures ?? 0,
      dueInQuestions: Math.max(0, item.after - snapshot.practice.completed),
    };
  });

  const passedCount = Object.values(snapshot.practice.results ?? {}).filter((r) => r.status === 'stable').length;

  return JSON.stringify(
    {
      triggerReason: snapshot.triggerReason || '用户手动请求重新规划',
      session: {
        subject: snapshot.subjectName || '未分类',
        taskTitle: snapshot.taskTitle || '',
        totalCues: snapshot.totalCues,
        assessedCount: snapshot.assessedCount,
        completedRetrievals: snapshot.practice.completed,
        pendingCount: snapshot.practice.pending.length,
        passedRetryCount: passedCount,
        recentRatings: recentSummary,
      },
      currentAdaptiveConfig: {
        batchSize: cfg.batchSize,
        unclearGapMin: cfg.unclearGapMin,
        unclearGapMax: cfg.unclearGapMax,
        partialGapMin: cfg.partialGapMin,
        partialGapMax: cfg.partialGapMax,
        leechMaxBonus: cfg.leechMaxBonus,
        minBreathingGapUnclear: cfg.minBreathingGapUnclear,
        minBreathingGapPartial: cfg.minBreathingGapPartial,
        interleavePassed: cfg.interleavePassed,
        passedConsolidationMinutes: cfg.passedConsolidationMinutes,
        maxPassedPerBatch: cfg.maxPassedPerBatch,
      },
      userCustomInstructions: cfg.userPrompt.trim() || '（用户暂未填写额外指令，请根据当前学习状态自主做出最优决策）',
      pendingQueue: pendingItems,
    },
    null,
    2,
  );
}

export function sanitizeAiPracticePlanResponse(
  raw: unknown,
  validPendingCueIds: ReadonlySet<string>,
  modelLabel: string,
  now = Date.now(),
): CuePracticeAiPlanResult {
  if (!raw || typeof raw !== 'object') {
    throw new Error('AI 返回格式无效（非 JSON 对象）');
  }
  const obj = raw as Record<string, unknown>;
  const cfgRaw = (obj.config && typeof obj.config === 'object' ? obj.config : obj) as Record<string, unknown>;

  const validPriority = Array.isArray(cfgRaw.priorityCueIds)
    ? cfgRaw.priorityCueIds.filter((id): id is string => typeof id === 'string' && validPendingCueIds.has(id))
    : undefined;

  let validOverrides: Record<string, number> | undefined;
  if (cfgRaw.perCueAfterOverrides && typeof cfgRaw.perCueAfterOverrides === 'object') {
    const entries = Object.entries(cfgRaw.perCueAfterOverrides as Record<string, unknown>)
      .filter(([id, val]) => validPendingCueIds.has(id) && Number.isFinite(Number(val)))
      .map(([id, val]) => [id, Math.max(1, Math.min(15, Math.round(Number(val))))] as const);
    if (entries.length) {
      validOverrides = Object.fromEntries(entries);
    }
  }

  const normalized = resolveCuePracticeAdaptiveConfig({
    trigger: 'adaptive',
    questions: 5,
    minutes: 5,
    adaptive: {
      batchSize: Number(cfgRaw.batchSize),
      unclearGapMin: Number(cfgRaw.unclearGapMin),
      unclearGapMax: Number(cfgRaw.unclearGapMax),
      partialGapMin: Number(cfgRaw.partialGapMin),
      partialGapMax: Number(cfgRaw.partialGapMax),
      leechMaxBonus: Number(cfgRaw.leechMaxBonus),
      minBreathingGapUnclear: Number(cfgRaw.minBreathingGapUnclear),
      minBreathingGapPartial: Number(cfgRaw.minBreathingGapPartial),
      interleavePassed: typeof cfgRaw.interleavePassed === 'boolean' ? cfgRaw.interleavePassed : undefined,
      passedConsolidationMinutes: Number(cfgRaw.passedConsolidationMinutes),
      maxPassedPerBatch: Number(cfgRaw.maxPassedPerBatch),
      priorityCueIds: validPriority?.length ? validPriority : undefined,
      perCueAfterOverrides: validOverrides,
      aiStrategyTitle: typeof obj.strategyTitle === 'string' ? obj.strategyTitle : undefined,
      aiReasoning: typeof obj.reasoning === 'string' ? obj.reasoning : undefined,
      aiActionPlan: Array.isArray(obj.actionPlan) ? (obj.actionPlan as string[]) : undefined,
      aiUpdatedAt: now,
      aiModelLabel: modelLabel,
      customBounds: true,
    },
  });

  return {
    modelLabel,
    adaptivePatch: {
      batchSize: normalized.batchSize,
      unclearGapMin: normalized.unclearGapMin,
      unclearGapMax: normalized.unclearGapMax,
      partialGapMin: normalized.partialGapMin,
      partialGapMax: normalized.partialGapMax,
      leechMaxBonus: normalized.leechMaxBonus,
      minBreathingGapUnclear: normalized.minBreathingGapUnclear,
      minBreathingGapPartial: normalized.minBreathingGapPartial,
      interleavePassed: normalized.interleavePassed,
      passedConsolidationMinutes: normalized.passedConsolidationMinutes,
      maxPassedPerBatch: normalized.maxPassedPerBatch,
      priorityCueIds: normalized.priorityCueIds,
      perCueAfterOverrides: normalized.perCueAfterOverrides,
      aiStrategyTitle: normalized.aiStrategyTitle || `AI 自适应 · 单次 ${normalized.batchSize} 题`,
      aiReasoning: normalized.aiReasoning || 'AI 已结合当前作答状态与你的要求重新调整了间隔重练参数。',
      aiActionPlan: normalized.aiActionPlan,
      aiUpdatedAt: now,
      aiModelLabel: modelLabel,
      customBounds: true,
    },
  };
}

export async function planCuePracticeWithAi(
  snapshot: CuePracticeAiSnapshot,
  signal?: AbortSignal,
): Promise<CuePracticeAiPlanResult> {
  const userContent = buildUserContextPayload(snapshot);
  const messages = [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: userContent },
  ];
  const validPendingIds = new Set(snapshot.practice.pending.map((item) => item.cueId));

  const timeoutController = new AbortController();
  let timedOut = false;
  const timeoutId = globalThis.setTimeout(() => {
    timedOut = true;
    timeoutController.abort();
  }, 12_000);
  const onCallerAbort = () => timeoutController.abort();
  if (signal) {
    if (signal.aborted) timeoutController.abort();
    else signal.addEventListener('abort', onCallerAbort, { once: true });
  }

  let rawText = '';
  let modelLabel = '云端 AI';

  try {
    const desktopLlm = await pickLightweightDesktopLlm();
    if (desktopLlm) {
      modelLabel = desktopLlm.label;
      const payload: Record<string, unknown> = {
        model: desktopLlm.model,
        messages,
        stream: false,
        temperature: 0.25,
        maxTokens: 900,
        enableThinking: false,
        thinking_effort: 'off',
      };
      if (desktopLlm.kind === 'local') {
        payload.port = desktopLlm.port;
        payload.protocol = desktopLlm.protocol;
      }
      const res = await fetch('/__desktop/v1/local-ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: timeoutController.signal,
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        throw new Error(errBody || `桌面 AI 请求失败 (HTTP ${res.status})`);
      }
      const data = await res.json().catch(() => ({}));
      if (data?.error) {
        throw new Error(typeof data.error === 'string' ? data.error : data.error?.message || 'AI 返回错误');
      }
      rawText = String(data?.choices?.[0]?.message?.content || data?.message?.content || '').trim();
    } else {
      // Fallback to portal cloud LLM proxy
      const res = await fetch('/api/llm-proxy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: timeoutController.signal,
        body: JSON.stringify({
          feature: 'chat',
          stream: false,
          temperature: 0.25,
          _no_thinking: true,
          messages,
        }),
      });
      rawText = await readAiResponseContent(res);
    }
  } catch (error) {
    if (timedOut) {
      throw new Error('AI 规划超时（12 秒），已自动保留当前本地算法策略。');
    }
    throw error;
  } finally {
    globalThis.clearTimeout(timeoutId);
    signal?.removeEventListener('abort', onCallerAbort);
  }

  if (!rawText) {
    throw new Error('AI 未返回有效策略，请确认已配置可用的云端或本机大模型。');
  }

  const parsed = parseAiJson(rawText);
  return sanitizeAiPracticePlanResponse(parsed, validPendingIds, modelLabel);
}
