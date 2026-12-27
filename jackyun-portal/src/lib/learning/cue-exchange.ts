import { parseCueDeepUnderstanding } from './cue-understanding.ts';
import { parseCueExamples } from './cue-examples.ts';
import { parseCueSourceFields } from './cue-source.ts';
import type {
  CueBulkOperation,
  CueCollectionUpdate,
  CueCreateOperation,
  CueMemo,
  CueReview,
  CueStudyDraft,
  CueUpdateOperation,
  LearningCatalogSubject,
  ScheduleControlState,
  StudyCue,
} from './schedule-control.ts';
import type { CueChangeRecord } from './cue-change-history.ts';

export const CUE_EXCHANGE_FORMAT = 'jackyun-cue-exchange';
export const CUE_BACKUP_FORMAT = 'jackyun-cue-backup';

export type CueExchangeDeletion = {
  id: string;
  reason?: string;
};

export type CueExchangeDeletionMatch = {
  request: CueExchangeDeletion;
  local?: StudyCue;
  match: 'id' | 'external-id' | 'missing';
};

export type CueExchangeBundle = {
  format: typeof CUE_EXCHANGE_FORMAT;
  version: 1;
  exportedAt: string;
  cues: StudyCue[];
  deletions?: CueExchangeDeletion[];
  aiPrompt?: string;
};

export type CueFullBackup = {
  format: typeof CUE_BACKUP_FORMAT;
  version: 1;
  exportedAt: string;
  data: {
    cues: StudyCue[];
    cueReviews: CueReview[];
    cueMemos: CueMemo[];
    cueAnswerCards: ScheduleControlState['cueAnswerCards'];
    cueStudyDrafts: Record<string, CueStudyDraft>;
    cueStudyDraft?: CueStudyDraft;
    learningCatalog: LearningCatalogSubject[];
    cueCollectionUpdates: CueCollectionUpdate[];
    cueChangeHistory: CueChangeRecord[];
    cueSimilarityDecisions: ScheduleControlState['cueSimilarityDecisions'];
  };
};

export type CueExchangeMatch = {
  incoming: StudyCue;
  local?: StudyCue;
  candidates: StudyCue[];
  match: 'id' | 'external-id' | 'content' | 'ambiguous' | 'new';
};

export type CueExchangeSelection = {
  incoming: StudyCue;
  selectedLocalId: string;
  action: 'add' | 'update' | 'copy' | 'keep' | 'skip';
  fieldChoices?: Partial<Record<CueExchangeContentField, 'local' | 'incoming'>>;
};

const cueTypes = ['general', 'definition', 'explain', 'state', 'calculate', 'formula', 'derivation', 'proof', 'compare', 'process', 'application', 'diagram', 'multiple-choice', 'knowledge-point', 'caution', 'condition-result'] as const satisfies readonly StudyCue['type'][];
const cueDisplays = ['standard', 'headline', 'formula', 'steps', 'stepwise', 'comparison', 'scenario', 'definition-card', 'multiple-choice'] as const satisfies readonly NonNullable<StudyCue['display']>[];

const cueExchangePrompt = [
  '请按我的要求审阅、提炼、合并或清理下面的 CUE，只输出一份合法 JSON，不要附加解释。以导出的 JSON 为模板，保留 format: "jackyun-cue-exchange"、version: 1 和 cues 数组，返回时可移除 aiPrompt。',
  '【核心定位铁律 · CUE 是精简知识点库，绝不是刷题卷子】：',
  '1. 严禁把完整计算题、具体数字应用题或换数变式新建为 CUE！完整计算题和专项刷题变式归入 PQ（错题/刷题本），CUE 只存「需要反复背诵/理解的核心概念、公式、适用条件、通用解题方法与易错坑」。例如四面骰计算题，CUE 只保留「对整数型随机变量 F(k) - F(k-1) = P(X=k) 及适用条件」，具体算式放在该卡的 examples 字段即可。',
  '2. 合并优先于新建（严防重复拆卡导致复习积压）：从笔记、错题或聊天里提炼新内容时，必须先检索现有 cues；若已有同一知识点/同一规则的卡，优先保留原 id 修订补充原卡（把新易错点或例子补进 markingPoints / examples），严禁为同一知识点换情境新建多张卡，也不要把紧密关联的同一机制拆成多张零碎卡（如交换机的定义、按 MAC 表转发与泛洪应合并为 1 张卡）。',
  '3. 提炼简短问句与英文学科规范：prompt 必须精炼直击考点（1–2 句），不要把长篇应用题背景塞进 prompt；A-Level / IAL 等英文学科必须保留英文原题或核心英文专业术语，markingPoints 写 Mark Scheme 级核心得分点。',
  '【增量返回与批量减负删除协议】：',
  '- cues 只需包含新增或建议修改/合并保留的卡片（无需返回未改动的卡片）。修改旧卡时必须保留原 id；新增卡片使用唯一稳定的新 id。',
  '- 若审阅发现「重复卡（已合并入某原卡）」、「纯计算/刷题变式卡（应移出 CUE 归 PQ）」、「缺图空卡」或「超纲废卡」，请勿直接省略，而是在顶层新增 deletions 数组：[{"id": "原卡片id", "reason": "具体删除理由（如：已合并入 xxx / 完整计算题归 PQ）"}]。纯删除时 cues 可为空数组 []。导入时系统会高亮警告并由用户二次确认后才真正删除。',
  '每张卡提供 subjectName（学科）、unit（大单元）、prompt（题目）、type（题型）、markingPoints（字符串数组）。不要改写学习状态、复习日期、间隔、版本号或时间戳。',
  '用 subtitle 写必要前提条件，避免提前泄露答案；answer 给出准确标准答案，markingPoints 每项写一个必要得分点或通用步骤。保留原语言与 LaTeX，并在 JSON 字符串内正确转义反斜杠（例如 ' + String.raw`"\(v=u+at\)"` + '）。',
  `type 可用：${cueTypes.join('、')}。display 可用：${cueDisplays.join('、')}。选择题保留 choices（字符串数组）和 correctChoice（从 0 开始的正确选项索引）。`,
  '可选字段缺省时，修改已有卡片会保留该字段。需要清空可选文字字段时使用空字符串。可选字段支持 examples（具体例题/类比/对比/图示数组）、issueCode（与错题本 PQ 共用的错题编号）、stuckStep（当前仍卡住的步骤）、nextVerifyPrompt（下次检验独立应用的变式题）以及 deepUnderstanding。',
  '若知识点较抽象，建议把具体数字例题放到该卡的 examples 数组（而不是新建一张计算题 CUE）：每项包含 { id, kind, title, content, walkthrough?, spoilerFree? }。kind 可用 worked（具体算式/情境例题）、analogy（大白话类比）、comparison（易混对比）、diagram（轻量流程图/安全 SVG 代码）、image（附图说明），spoilerFree 设为 true。',
  '保留可靠的来源和真题依据。有证据时才更新 sourceKind、source、sourceLocation、sourceUrl、examStatus 或 examHistory。examStatus 只接受 unknown、tested、not-tested。',
].join('\n');

function stripCueForAiExchange(cue: StudyCue): StudyCue {
  const clean: StudyCue = {
    id: cue.id,
    ...(cue.externalId ? { externalId: cue.externalId } : {}),
    subjectId: cue.subjectId,
    subjectName: cue.subjectName,
    unit: cue.unit,
    subsection: cue.subsection,
    prompt: cue.prompt,
    ...(cue.subtitle !== undefined ? { subtitle: cue.subtitle } : {}),
    ...(cue.answer !== undefined ? { answer: cue.answer } : {}),
    type: cue.type,
    ...(cue.display ? { display: cue.display } : {}),
    ...(cue.choices ? { choices: [...cue.choices] } : {}),
    ...(cue.correctChoice !== undefined ? { correctChoice: cue.correctChoice } : {}),
    markingPoints: [...cue.markingPoints],
    ...(cue.examples?.length ? { examples: structuredClone(cue.examples) } : {}),
    ...(cue.deepUnderstanding ? { deepUnderstanding: structuredClone(cue.deepUnderstanding) } : {}),
    ...(cue.issueCode ? { issueCode: cue.issueCode } : {}),
    ...(cue.stuckStep ? { stuckStep: cue.stuckStep } : {}),
    ...(cue.nextVerifyPrompt ? { nextVerifyPrompt: cue.nextVerifyPrompt } : {}),
    ...(cue.sourceKind ? { sourceKind: cue.sourceKind } : {}),
    ...(cue.source ? { source: cue.source } : {}),
    ...(cue.sourceLocation ? { sourceLocation: cue.sourceLocation } : {}),
    ...(cue.sourceUrl ? { sourceUrl: cue.sourceUrl } : {}),
    ...(cue.examStatus ? { examStatus: cue.examStatus } : {}),
    ...(cue.examHistory ? { examHistory: cue.examHistory } : {}),
    ...(cue.version !== undefined ? { version: cue.version } : {}),
    intervalDays: 0,
    easeFactor: 2.5,
    streak: 0,
    createdAt: cue.createdAt,
    updatedAt: cue.updatedAt,
  };
  return clean;
}

export function createCueExchangeBundle(
  cues: StudyCue[],
  exportedAt = new Date().toISOString(),
  { includePrompt = false, forAi = false } = {},
): CueExchangeBundle {
  return {
    format: CUE_EXCHANGE_FORMAT,
    version: 1,
    exportedAt,
    ...(includePrompt ? { aiPrompt: cueExchangePrompt } : {}),
    cues: forAi ? cues.map(stripCueForAiExchange) : structuredClone(cues),
  };
}

export function createCueFullBackup(
  state: Pick<
    ScheduleControlState,
    | 'cues'
    | 'cueReviews'
    | 'cueMemos'
    | 'cueAnswerCards'
    | 'cueStudyDrafts'
    | 'cueStudyDraft'
    | 'learningCatalog'
    | 'cueCollectionUpdates'
    | 'cueChangeHistory'
    | 'cueSimilarityDecisions'
  >,
  exportedAt = new Date().toISOString(),
): CueFullBackup {
  return {
    format: CUE_BACKUP_FORMAT,
    version: 1,
    exportedAt,
    data: {
      cues: structuredClone(state.cues),
      cueReviews: structuredClone(state.cueReviews),
      cueMemos: structuredClone(state.cueMemos),
      cueAnswerCards: structuredClone(state.cueAnswerCards),
      cueStudyDrafts: structuredClone(state.cueStudyDrafts ?? {}),
      ...(state.cueStudyDraft ? { cueStudyDraft: structuredClone(state.cueStudyDraft) } : {}),
      learningCatalog: structuredClone(state.learningCatalog),
      cueCollectionUpdates: structuredClone(state.cueCollectionUpdates ?? []),
      cueChangeHistory: structuredClone(state.cueChangeHistory ?? []),
      cueSimilarityDecisions: structuredClone(state.cueSimilarityDecisions ?? []),
    },
  };
}

function extractRawJson(text: string): unknown {
  const input = text.trim();
  const fenced = input.match(/^```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n```$/i);
  try {
    return JSON.parse(fenced?.[1] ?? input);
  } catch {
    throw new Error('请输入有效的 JSON，或粘贴 AI 返回的完整 JSON 代码块。');
  }
}

export function isCueFullBackupText(text: string): boolean {
  try {
    const raw = extractRawJson(text);
    return Boolean(raw && typeof raw === 'object' && !Array.isArray(raw) && (raw as { format?: unknown }).format === CUE_BACKUP_FORMAT);
  } catch {
    return false;
  }
}

export function parseCueFullBackup(text: string): CueFullBackup {
  const raw = extractRawJson(text);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('完整备份文件格式无效。');
  const backup = raw as Partial<CueFullBackup>;
  if (backup.format !== CUE_BACKUP_FORMAT || backup.version !== 1 || !backup.data || typeof backup.data !== 'object') {
    throw new Error('这不是有效的 JackYun CUE 完整备份文件。');
  }
  const data = backup.data as Partial<CueFullBackup['data']>;
  if (!Array.isArray(data.cues) || !Array.isArray(data.cueReviews)) {
    throw new Error('完整备份缺少核心卡片或复习历史数组。');
  }
  if (backup.exportedAt && !Number.isFinite(Date.parse(backup.exportedAt))) {
    throw new Error('备份文件的导出时间格式无效。');
  }
  return {
    format: CUE_BACKUP_FORMAT,
    version: 1,
    exportedAt: backup.exportedAt ?? '',
    data: {
      cues: structuredClone(data.cues),
      cueReviews: structuredClone(data.cueReviews),
      cueMemos: Array.isArray(data.cueMemos) ? structuredClone(data.cueMemos) : [],
      cueAnswerCards: Array.isArray(data.cueAnswerCards) ? structuredClone(data.cueAnswerCards) : [],
      cueStudyDrafts: data.cueStudyDrafts && typeof data.cueStudyDrafts === 'object' && !Array.isArray(data.cueStudyDrafts) ? structuredClone(data.cueStudyDrafts) : {},
      ...(data.cueStudyDraft ? { cueStudyDraft: structuredClone(data.cueStudyDraft) } : {}),
      learningCatalog: Array.isArray(data.learningCatalog) ? structuredClone(data.learningCatalog) : [],
      cueCollectionUpdates: Array.isArray(data.cueCollectionUpdates) ? structuredClone(data.cueCollectionUpdates) : [],
      cueChangeHistory: Array.isArray(data.cueChangeHistory) ? structuredClone(data.cueChangeHistory) : [],
      cueSimilarityDecisions: Array.isArray(data.cueSimilarityDecisions) ? structuredClone(data.cueSimilarityDecisions) : [],
    },
  };
}

export function parseCueExchangeBundle(text: string): CueExchangeBundle {
  const raw = extractRawJson(text);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('CUE 文件格式无效。');
  const bundle = raw as Partial<CueExchangeBundle> & { deleteIds?: unknown };
  const rawCues = Array.isArray(bundle.cues) ? bundle.cues : [];
  const rawDeletionsInput = Array.isArray(bundle.deletions)
    ? bundle.deletions
    : Array.isArray(bundle.deleteIds)
      ? bundle.deleteIds
      : [];
  if (bundle.format !== CUE_EXCHANGE_FORMAT || bundle.version !== 1 || (!rawCues.length && !rawDeletionsInput.length)) {
    throw new Error('这不是有效的 JackYun CUE 交换文件（需包含至少 1 条新增/修改或删除请求）。');
  }
  if (rawCues.length > 2000) throw new Error('一个文件最多包含 2000 张 CUE。');
  if (rawDeletionsInput.length > 500) throw new Error('单次最多建议删除 500 张 CUE。');

  const deletionSeen = new Set<string>();
  const deletions: CueExchangeDeletion[] = [];
  rawDeletionsInput.forEach((entry, index) => {
    let id = '';
    let reason = '';
    if (typeof entry === 'string') {
      id = entry.trim();
    } else if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
      const rec = entry as Record<string, unknown>;
      if (typeof rec.id === 'string') id = rec.id.trim();
      if (typeof rec.reason === 'string') reason = rec.reason.trim().slice(0, 240);
    }
    if (!id) throw new Error(`第 ${index + 1} 条删除项缺少有效的卡片 id。`);
    if (deletionSeen.has(id)) return;
    deletionSeen.add(id);
    deletions.push(reason ? { id, reason } : { id });
  });

  const ids = new Set<string>();
  const cues = rawCues.map((value, index) => {
    if (!value || typeof value !== 'object' || typeof value.id !== 'string' || !value.id.trim() || typeof value.prompt !== 'string' || !value.prompt.trim() || typeof value.subjectName !== 'string' || !value.subjectName.trim() || typeof value.unit !== 'string' || !value.unit.trim() || !Array.isArray(value.markingPoints)) throw new Error(`第 ${index + 1} 张 CUE 缺少必要字段。`);
    if (value.markingPoints.some((point) => typeof point !== 'string') || !cueTypes.includes(value.type)) throw new Error(`第 ${index + 1} 张 CUE 的题型或逐条内容无效。`);
    if (value.display && !cueDisplays.includes(value.display)) throw new Error(`第 ${index + 1} 张 CUE 的显示预设无效。`);
    if ([value.subsection, value.subtitle, value.answer, value.externalId, value.issueCode, value.stuckStep, value.nextVerifyPrompt].some((field) => field !== undefined && typeof field !== 'string')) throw new Error(`第 ${index + 1} 张 CUE 的文字字段格式无效。`);
    if (value.choices !== undefined && (!Array.isArray(value.choices) || value.choices.some((choice) => typeof choice !== 'string'))) throw new Error(`第 ${index + 1} 张 CUE 的选项必须是文字数组。`);
    if (value.correctChoice !== undefined && (!Number.isInteger(value.correctChoice) || Number(value.correctChoice) < 0 || Number(value.correctChoice) >= (value.choices?.length ?? 0))) throw new Error(`第 ${index + 1} 张 CUE 的正确选项索引无效。`);
    if (value.type === 'multiple-choice' && (!Array.isArray(value.choices) || value.choices.length < 2 || !Number.isInteger(value.correctChoice) || Number(value.correctChoice) < 0 || Number(value.correctChoice) >= value.choices.length)) throw new Error(`第 ${index + 1} 张 CUE 的选择题选项无效。`);
    if (ids.has(value.id)) throw new Error(`文件中 CUE ID 重复：${value.id}`);
    ids.add(value.id);
    if (value.updatedAt && !Number.isFinite(Date.parse(value.updatedAt))) throw new Error(`第 ${index + 1} 张 CUE 的更新时间格式无效。`);
    try {
      return { ...value, ...(value.examples !== undefined ? { examples: parseCueExamples(value.examples) } : {}), ...(value.deepUnderstanding !== undefined ? { deepUnderstanding: parseCueDeepUnderstanding(value.deepUnderstanding) } : {}), ...parseCueSourceFields(value as unknown as Record<string, unknown>) };
    } catch (error) {
      throw new Error(`第 ${index + 1} 张 CUE：${(error as Error).message}`);
    }
  });
  if (bundle.exportedAt && !Number.isFinite(Date.parse(bundle.exportedAt))) throw new Error('文件导出时间格式无效。');
  return {
    format: CUE_EXCHANGE_FORMAT,
    version: 1,
    exportedAt: bundle.exportedAt ?? '',
    cues,
    ...(deletions.length ? { deletions } : {}),
  };
}

export function matchCueExchangeDeletions(deletions: CueExchangeDeletion[], local: StudyCue[]): CueExchangeDeletionMatch[] {
  const localById = new Map(local.map((cue) => [cue.id, cue]));
  const localByExternalId = new Map<string, StudyCue>();
  for (const cue of local) {
    if (cue.externalId && !localByExternalId.has(cue.externalId)) {
      localByExternalId.set(cue.externalId, cue);
    }
  }
  return deletions.map((request) => {
    const byId = localById.get(request.id);
    if (byId) return { request, local: byId, match: 'id' };
    const byExternal = localByExternalId.get(request.id);
    if (byExternal) return { request, local: byExternal, match: 'external-id' };
    return { request, match: 'missing' };
  });
}

const contentKey = (cue: StudyCue) => [cue.subjectName, cue.unit, cue.prompt]
  .map((part) => part.normalize('NFKC').trim().toLocaleLowerCase().replace(/\s+/g, ' ')).join('\u0000');

export function matchCueExchange(incoming: StudyCue[], local: StudyCue[]): CueExchangeMatch[] {
  const localById = new Map(local.map((cue) => [cue.id, cue]));
  const localByExternalId = new Map<string, StudyCue>();
  for (const cue of local) {
    if (cue.externalId && !localByExternalId.has(cue.externalId)) {
      localByExternalId.set(cue.externalId, cue);
    }
  }
  const localByContent = new Map<string, StudyCue[]>();
  for (const cue of local) localByContent.set(contentKey(cue), [...(localByContent.get(contentKey(cue)) ?? []), cue]);
  return incoming.map((cue) => {
    const byId = localById.get(cue.id);
    if (byId) return { incoming: cue, local: byId, candidates: [byId], match: 'id' };
    const byExternal = localByExternalId.get(cue.id) ?? (cue.externalId ? (localById.get(cue.externalId) ?? localByExternalId.get(cue.externalId)) : undefined);
    if (byExternal) return { incoming: cue, local: byExternal, candidates: [byExternal], match: 'external-id' };
    const candidates = localByContent.get(contentKey(cue)) ?? [];
    if (candidates.length === 1) return { incoming: cue, local: candidates[0], candidates, match: 'content' };
    if (candidates.length > 1) return { incoming: cue, candidates, match: 'ambiguous' };
    return { incoming: cue, candidates: [], match: 'new' };
  });
}

export const CUE_EXCHANGE_CONTENT_FIELDS = [
  'deepUnderstanding',
  'subjectName',
  'unit',
  'subsection',
  'prompt',
  'subtitle',
  'answer',
  'type',
  'display',
  'choices',
  'correctChoice',
  'markingPoints',
  'examples',
  'issueCode',
  'stuckStep',
  'nextVerifyPrompt',
  'sourceKind',
  'source',
  'sourceLocation',
  'sourceUrl',
  'examStatus',
  'examHistory',
] as const;

export type CueExchangeContentField = typeof CUE_EXCHANGE_CONTENT_FIELDS[number];

export const cueExchangeFieldLabels: Record<CueExchangeContentField, string> = {
  deepUnderstanding: '深度理解',
  subjectName: '学科',
  unit: '单元',
  subsection: '章节',
  prompt: '题目',
  subtitle: '说明',
  answer: '答案',
  type: '类型',
  display: '显示方式',
  choices: '选项',
  correctChoice: '正确选项',
  markingPoints: '要点与步骤',
  examples: '实例与例题',
  issueCode: '错题编号',
  stuckStep: '当前卡点',
  nextVerifyPrompt: '下次验证题',
  examStatus: '真题考查情况',
  examHistory: '考试依据',
  sourceKind: '来源类型',
  source: '具体来源',
  sourceLocation: '来源位置',
  sourceUrl: '来源链接',
};

export function cueExchangeChangedFields(local: StudyCue, incoming: StudyCue): CueExchangeContentField[] {
  return CUE_EXCHANGE_CONTENT_FIELDS.filter((field) => incoming[field] !== undefined && JSON.stringify(local[field] ?? '') !== JSON.stringify(incoming[field]));
}

/** Detects whether the local card was edited after the bundle was exported, indicating a merge conflict. */
export function isCueExchangeConflict(local: StudyCue | undefined, incoming: StudyCue, exportedAt?: string): boolean {
  if (!local) return false;
  const changed = cueExchangeChangedFields(local, incoming);
  if (!changed.length) return false;
  if (!exportedAt || !Number.isFinite(Date.parse(exportedAt))) return false;
  const localUpdated = Date.parse(local.updatedAt);
  const bundleExported = Date.parse(exportedAt);
  return Number.isFinite(localUpdated) && localUpdated > bundleExported + 1000;
}

export function buildCueExchangeOperations(selections: CueExchangeSelection[], localById: ReadonlyMap<string, StudyCue>): CueBulkOperation[] {
  const operations: CueBulkOperation[] = [];
  const updated = new Set<string>();
  for (const { incoming, action, selectedLocalId, fieldChoices } of selections) {
    if (action === 'keep' || action === 'skip') continue;
    if (action === 'update') {
      const local = localById.get(selectedLocalId);
      if (!local) throw new Error('所选的本地 CUE 已不存在，请重新预览。');
      const changed = cueExchangeChangedFields(local, incoming).filter((field) => fieldChoices?.[field] !== 'local');
      const needsExternalLink = !local.externalId && incoming.id && incoming.id !== local.id;
      if (!changed.length && !needsExternalLink) continue;
      if (updated.has(local.id)) throw new Error(`多张外部卡片选中了同一张本地 CUE「${local.prompt}」。请只保留一条更新。`);
      updated.add(local.id);
      const fields: Omit<CueUpdateOperation, 'action' | 'id'> = {
        ...Object.fromEntries(changed.map((field) => [field, incoming[field]])),
        ...(needsExternalLink ? { externalId: incoming.externalId || incoming.id } : {}),
      };
      operations.push({ ...fields, action: 'update', id: local.id });
    } else {
      const fields: Omit<CueCreateOperation, 'action'> = {
        ...Object.fromEntries(CUE_EXCHANGE_CONTENT_FIELDS.map((field) => [field, incoming[field]])),
        externalId: incoming.externalId || incoming.id,
        subjectName: incoming.subjectName,
        unit: incoming.unit,
        prompt: incoming.prompt,
        type: incoming.type,
        display: incoming.display || 'standard',
        markingPoints: incoming.markingPoints,
      };
      operations.push({ ...fields, action: 'create' });
    }
  }
  return operations;
}

export function cueExchangeProgress(cue: StudyCue, reviews: CueReview[], drafts: CueStudyDraft[]) {
  const history = reviews.filter((review) => review.cueId === cue.id).toSorted((a, b) => b.reviewedAt.localeCompare(a.reviewedAt));
  const draft = drafts.find((item) => item.cueIds.includes(cue.id) && item.assessments[cue.id] === undefined);
  const isCurrentDraftCue = draft?.cueIds[draft.index] === cue.id;
  return {
    status: cue.status ?? '未判定',
    reviewCount: history.length,
    lastReviewedAt: history[0]?.reviewedAt ?? cue.lastReviewedAt,
    nextReviewDate: cue.nextReviewDate,
    draft: draft ? { updatedAt: draft.updatedAt, position: draft.cueIds.indexOf(cue.id) + 1, total: draft.cueIds.length, revealed: isCurrentDraftCue ? draft.revealed : false, revealedStepCount: isCurrentDraftCue ? draft.revealedStepCount ?? 0 : 0 } : undefined,
  };
}
