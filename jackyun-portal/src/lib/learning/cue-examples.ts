export type CueExampleKind = 'worked' | 'analogy' | 'comparison' | 'diagram' | 'image';

export interface CueExample {
  id: string;
  kind: CueExampleKind;
  title?: string;
  content: string;
  walkthrough?: string;
  imageId?: string;
  caption?: string;
  spoilerFree?: boolean;
  source?: 'ai' | 'user' | 'import';
  createdAt?: string;
}

export const CUE_EXAMPLE_KINDS = ['worked', 'analogy', 'comparison', 'diagram', 'image'] as const satisfies readonly CueExampleKind[];

export const CUE_EXAMPLE_KIND_LABELS: Record<CueExampleKind, string> = {
  worked: '具体例题',
  analogy: '大白话类比',
  comparison: '易混对比',
  diagram: '图示/流程',
  image: '关联图片',
};

const allowedKinds = new Set<string>(CUE_EXAMPLE_KINDS);
const allowedSources = new Set<string>(['ai', 'user', 'import']);

function trimText(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : undefined;
}

export function parseCueExamples(raw: unknown): CueExample[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    throw new Error('examples 必须是数组。');
  }
  const seen = new Set<string>();
  const result: CueExample[] = [];
  for (let i = 0; i < Math.min(raw.length, 20); i += 1) {
    const item = raw[i];
    if (typeof item === 'string') {
      const content = item.trim().slice(0, 4000);
      if (!content) continue;
      const id = `ex-${i + 1}`;
      seen.add(id);
      result.push({ id, kind: 'worked', content, spoilerFree: true, source: 'import' });
      continue;
    }
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new Error(`第 ${i + 1} 条 example 格式无效。`);
    }
    const rec = item as Record<string, unknown>;
    const rawKind = typeof rec.kind === 'string' ? rec.kind.trim().toLowerCase() : 'worked';
    const kind: CueExampleKind = allowedKinds.has(rawKind) ? (rawKind as CueExampleKind) : 'worked';
    const title = trimText(rec.title, 200);
    const content = trimText(rec.content, 4000) ?? '';
    const walkthrough = trimText(rec.walkthrough, 4000);
    const imageId = trimText(rec.imageId, 200);
    const caption = trimText(rec.caption, 400);
    if (!content && !imageId && !caption) continue;
    let id = trimText(rec.id, 120) ?? `ex-${i + 1}`;
    while (seen.has(id)) id = `${id}-${i + 1}`;
    seen.add(id);
    const sourceRaw = typeof rec.source === 'string' ? rec.source.trim().toLowerCase() : undefined;
    const source = sourceRaw && allowedSources.has(sourceRaw) ? (sourceRaw as CueExample['source']) : 'import';
    const spoilerFree = typeof rec.spoilerFree === 'boolean' ? rec.spoilerFree : true;
    const createdAt = typeof rec.createdAt === 'string' && Number.isFinite(Date.parse(rec.createdAt)) ? rec.createdAt : undefined;
    result.push({
      id,
      kind,
      ...(title ? { title } : {}),
      content,
      ...(walkthrough ? { walkthrough } : {}),
      ...(imageId ? { imageId } : {}),
      ...(caption ? { caption } : {}),
      spoilerFree,
      source,
      ...(createdAt ? { createdAt } : {}),
    });
  }
  return result;
}

export function formatCueExamplesForDiff(examples: CueExample[] | undefined): string {
  if (!examples || !examples.length) return '（空）';
  return examples
    .map((ex, idx) => {
      const tag = CUE_EXAMPLE_KIND_LABELS[ex.kind] ?? ex.kind;
      const head = `${idx + 1}. [${tag}]${ex.title ? ` ${ex.title}` : ''}`;
      const body = ex.content ? `\n   ${ex.content.slice(0, 260)}${ex.content.length > 260 ? '…' : ''}` : '';
      const steps = ex.walkthrough ? `\n   ↳ 示范步骤：${ex.walkthrough.slice(0, 160)}${ex.walkthrough.length > 160 ? '…' : ''}` : '';
      const img = ex.imageId ? `\n   ↳ 附图 ID：${ex.imageId}${ex.caption ? `（${ex.caption}）` : ''}` : '';
      return `${head}${body}${steps}${img}`;
    })
    .join('\n');
}
