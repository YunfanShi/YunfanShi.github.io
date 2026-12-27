'use client';

export type WebAiProviderId = 'chatgpt' | 'gemini' | 'claude' | 'deepseek' | 'qwen' | 'perplexity';

export interface WebAiProviderMeta {
  id: WebAiProviderId;
  label: string;
  shortLabel: string;
  strengths: string;
}

export const WEB_AI_PROVIDERS: WebAiProviderMeta[] = [
  { id: 'chatgpt', label: 'ChatGPT 网页版', shortLabel: 'ChatGPT', strengths: '综合推理、代码与英文写作' },
  { id: 'gemini', label: 'Gemini 网页版', shortLabel: 'Gemini', strengths: '长文档理解、多学科解析' },
  { id: 'claude', label: 'Claude 网页版', shortLabel: 'Claude', strengths: '严谨论证、写作润色与编程' },
  { id: 'deepseek', label: 'DeepSeek 网页版', shortLabel: 'DeepSeek', strengths: '数学推导、中文深度思考' },
  { id: 'qwen', label: '通义千问网页版', shortLabel: '通义千问', strengths: '中文题解、多语种整理' },
  { id: 'perplexity', label: 'Perplexity 网页版', shortLabel: 'Perplexity', strengths: '联网检索与出处核查' },
];

export interface WebAiBridgeStatus {
  companionOnline: boolean;
  openProviders: WebAiProviderId[];
  activeJobCount: number;
}

export interface WebAiJobProgress {
  requestId: string;
  provider: WebAiProviderId;
  stage: string;
  detail: string;
  reply?: string;
  error?: string;
}

export function getWebAiProviderMeta(id: string): WebAiProviderMeta {
  return WEB_AI_PROVIDERS.find((p) => p.id === id) || WEB_AI_PROVIDERS[0];
}

export async function getWebAiBridgeStatus(): Promise<WebAiBridgeStatus> {
  try {
    const res = await fetch('/__desktop/v1/companion/web-ai/status', { cache: 'no-store' });
    if (!res.ok) return { companionOnline: false, openProviders: [], activeJobCount: 0 };
    const data = await res.json().catch(() => null);
    if (!data?.ok) return { companionOnline: false, openProviders: [], activeJobCount: 0 };
    return {
      companionOnline: Boolean(data.companionOnline),
      openProviders: Array.isArray(data.openProviders) ? data.openProviders : [],
      activeJobCount: Number(data.activeJobCount || 0),
    };
  } catch {
    return { companionOnline: false, openProviders: [], activeJobCount: 0 };
  }
}

export function pickPreferredWebAiProvider(openProviders: WebAiProviderId[], fallback: WebAiProviderId = 'chatgpt'): WebAiProviderId {
  if (openProviders.includes(fallback)) return fallback;
  if (openProviders.length > 0) return openProviders[0];
  return fallback;
}

export function assessPromptComplexity(prompt: string, opts?: { attachmentCount?: number; deepResearch?: boolean; canvasMode?: boolean }): {
  isComplex: boolean;
  reason: string;
} {
  const text = String(prompt || '').trim();
  if (opts?.deepResearch) return { isComplex: true, reason: '已开启深度研究模式' };
  if (opts?.canvasMode) return { isComplex: true, reason: '已开启画布长文/代码模式' };
  if ((opts?.attachmentCount || 0) >= 2) return { isComplex: true, reason: '包含多份附件资料' };
  if (text.length >= 320) return { isComplex: true, reason: '提示词较长，需更强长文推理' };

  const complexPatterns = [
    /证明|推导|严格|详细对比|全面分析|深度|系统梳理|论文|润色|批改|评分|范文|雅思|IELTS|EPQ/i,
    /json|schema|重构|架构|算法|复杂度|一步步|分步骤|举.*例子|设计方案|研究报告/i,
    /\b(prove|derive|compare|critique|essay|grade|rubric|architecture|refactor|in-depth|step[- ]by[- ]step)\b/i,
  ];
  for (const re of complexPatterns) {
    if (re.test(text)) {
      return { isComplex: true, reason: '涉及复杂推理、长文写作或深度分析' };
    }
  }
  return { isComplex: false, reason: '常规问答，优先使用本地小模型快速响应' };
}

export async function runCompanionWebAi(params: {
  provider: WebAiProviderId;
  prompt: string;
  conversationMode?: 'new' | 'recent' | 'jackyun';
  model?: string;
  source?: string;
  onProgress?: (progress: WebAiJobProgress) => void;
  signal?: AbortSignal;
}): Promise<{ reply: string; provider: WebAiProviderId; requestId: string }> {
  const submitRes = await fetch('/__desktop/v1/companion/web-ai/request', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      provider: params.provider,
      prompt: params.prompt,
      conversationMode: params.conversationMode || 'jackyun',
      model: params.model || '',
      source: params.source || 'desktop',
    }),
    signal: params.signal,
  });
  const submitData = await submitRes.json().catch(() => ({}));
  if (!submitRes.ok || !submitData?.ok || !submitData.requestId) {
    throw new Error(submitData?.error || '无法提交网页大模型任务');
  }

  const requestId = String(submitData.requestId);
  const providerMeta = getWebAiProviderMeta(params.provider);
  params.onProgress?.({
    requestId,
    provider: params.provider,
    stage: 'queued',
    detail: submitData.companionOnline
      ? `已发送至 JackYun Companion，正在连接 ${providerMeta.shortLabel}…`
      : '任务已排队，等待 Chrome 的 JackYun Companion 插件响应（如未打开浏览器请先启动 Chrome）…',
  });

  const onAbort = () => {
    fetch('/__desktop/v1/companion/web-ai/cancel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ requestId }),
      keepalive: true,
    }).catch(() => {});
  };
  if (params.signal) {
    if (params.signal.aborted) {
      onAbort();
      throw new DOMException('Aborted', 'AbortError');
    }
    params.signal.addEventListener('abort', onAbort, { once: true });
  }

  const deadline = Date.now() + 310_000;
  try {
    while (Date.now() < deadline) {
      if (params.signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      await new Promise((r) => setTimeout(r, 850));
      const pollRes = await fetch(`/__desktop/v1/companion/web-ai/job?requestId=${encodeURIComponent(requestId)}`, {
        cache: 'no-store',
        signal: params.signal,
      });
      const pollData = await pollRes.json().catch(() => null);
      const job = pollData?.job;
      if (!pollRes.ok || !job) {
        throw new Error(pollData?.error || '网页大模型任务已丢失');
      }
      params.onProgress?.({
        requestId,
        provider: params.provider,
        stage: job.stage,
        detail: job.detail || '',
        reply: job.reply,
        error: job.error,
      });
      if (job.stage === 'complete') {
        return { reply: String(job.reply || ''), provider: params.provider, requestId };
      }
      if (job.stage === 'error' || job.stage === 'cancelled') {
        throw new Error(job.error || '网页大模型未返回有效结果');
      }
    }
    throw new Error(`等待 ${providerMeta.shortLabel} 回复超时，请检查浏览器标签页是否需要登录或手动验证`);
  } finally {
    params.signal?.removeEventListener('abort', onAbort);
  }
}
