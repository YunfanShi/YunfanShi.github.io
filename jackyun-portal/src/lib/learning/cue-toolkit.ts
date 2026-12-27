import type { LearningStatus, StudyCue } from './schedule-control.ts';
import type { FsrsGrade } from './cue-fsrs.ts';

export interface ClozeSegment {
  text: string;
  isBlank: boolean;
  blankIndex?: number;
}

const ENGLISH_STOPWORDS = new Set([
  'the', 'and', 'for', 'that', 'with', 'from', 'this', 'into', 'are', 'was', 'were',
  'have', 'has', 'had', 'not', 'but', 'can', 'will', 'may', 'its', 'their', 'they',
  'them', 'then', 'than', 'when', 'where', 'which', 'what', 'who', 'how', 'use',
  'used', 'using', 'each', 'more', 'most', 'some', 'such', 'only', 'also', 'between',
  'through', 'about', 'over', 'under', 'after', 'before', 'during', 'while', 'because',
]);

function stableHash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/**
 * Generate zero-latency offline keyword cloze blanks from a CUE's answer & marking points.
 * density: 'light' (~25%), 'medium' (~45%), 'hard' (~75%).
 */
export function generateCueCloze(
  cue: Pick<StudyCue, 'id' | 'answer' | 'markingPoints'>,
  density: 'light' | 'medium' | 'hard' = 'medium',
): { segments: ClozeSegment[]; blankCount: number } {
  const source = [
    cue.answer?.trim() || '',
    ...(cue.markingPoints?.length && !cue.answer?.trim() ? cue.markingPoints : []),
  ]
    .filter(Boolean)
    .join('\n');

  if (!source) return { segments: [], blankCount: 0 };

  const threshold = density === 'light' ? 28 : density === 'medium' ? 50 : 78;
  // Tokenize preserving whitespace, punctuation, Chinese phrases (2-4 chars), English words & numbers/formulas
  const tokenRegex = /([A-Za-z][A-Za-z0-9_-]{2,}|[\u4e00-\u9fff]{2,4}|\d+(?:\.\d+)?%?)/g;
  const segments: ClozeSegment[] = [];
  let lastIndex = 0;
  let blankIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(source)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ text: source.slice(lastIndex, match.index), isBlank: false });
    }
    const token = match[0];
    const lower = token.toLowerCase();
    const isStopword = ENGLISH_STOPWORDS.has(lower);
    const eligible = !isStopword && (token.length >= 4 || /[\u4e00-\u9fff]{2,}/.test(token) || /\d/.test(token));
    const bucket = stableHash(`${cue.id}:${match.index}:${token}`) % 100;
    const makeBlank = eligible && bucket < threshold;

    if (makeBlank) {
      segments.push({ text: token, isBlank: true, blankIndex });
      blankIndex += 1;
    } else {
      segments.push({ text: token, isBlank: false });
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < source.length) {
    segments.push({ text: source.slice(lastIndex), isBlank: false });
  }

  return { segments, blankCount: blankIndex };
}

/** Detect dominant language for native TTS speechSynthesis ('zh-CN' or 'en-US'). */
export function detectSpeechLang(text: string): 'zh-CN' | 'en-US' {
  const zhChars = (text.match(/[\u4e00-\u9fff]/g) ?? []).length;
  const enChars = (text.match(/[A-Za-z]/g) ?? []).length;
  return zhChars >= enChars * 0.35 ? 'zh-CN' : 'en-US';
}

/** Recommend an FSRS grade based on marking-point checklist hit ratio. */
export function recommendGradeFromChecklist(
  checkedCount: number,
  totalCount: number,
): { status: LearningStatus; grade: FsrsGrade; label: string; ratio: number } {
  if (totalCount <= 0) {
    return { status: 'stable', grade: 3, label: '√ 想起', ratio: 1 };
  }
  const ratio = checkedCount / totalCount;
  if (ratio >= 1) return { status: 'stable', grade: 4, label: '⚡ 全中 · 秒过/想起', ratio };
  if (ratio >= 0.75) return { status: 'stable', grade: 3, label: '√ 大部分命中 · 想起', ratio };
  if (ratio >= 0.4) return { status: 'partial', grade: 2, label: '△ 漏了关键点 · 模糊', ratio };
  return { status: 'unclear', grade: 1, label: '○ 缺口较大 · 忘了', ratio };
}

function extractKeywords(text: string): Set<string> {
  const words = text.toLowerCase().match(/[a-z][a-z0-9-]{2,}|[\u4e00-\u9fff]{2,4}/g) ?? [];
  return new Set(words.filter((w) => !ENGLISH_STOPWORDS.has(w)));
}

/**
 * Find related / easily-confused CUEs in the same subject (e.g., Inkjet vs Laser printer,
 * Switch vs Router) for side-by-side contrastive learning.
 */
export function findRelatedCues(
  target: StudyCue,
  allCues: StudyCue[],
  limit = 5,
): Array<{ cue: StudyCue; reason: string; overlapScore: number }> {
  const targetKeywords = extractKeywords(`${target.prompt} ${target.unit} ${target.subtitle ?? ''}`);
  const results: Array<{ cue: StudyCue; reason: string; overlapScore: number }> = [];

  for (const candidate of allCues) {
    if (candidate.id === target.id) continue;
    if (candidate.subjectId !== target.subjectId && candidate.subjectName !== target.subjectName) continue;

    const candKeywords = extractKeywords(`${candidate.prompt} ${candidate.unit} ${candidate.subtitle ?? ''}`);
    let shared = 0;
    for (const kw of targetKeywords) {
      if (candKeywords.has(kw)) shared += 1;
    }
    const sameUnit = Boolean(target.unit && candidate.unit && target.unit === candidate.unit);
    const score = shared * 3 + (sameUnit ? 4 : 0) + (candidate.status === 'unclear' || candidate.status === 'partial' ? 1 : 0);
    if (score <= 0) continue;

    const reason =
      shared >= 2
        ? '易混概念对比'
        : sameUnit
          ? `同单元 · ${candidate.unit}`
          : '同科关联考点';
    results.push({ cue: candidate, reason, overlapScore: score });
  }

  return results
    .sort((a, b) => b.overlapScore - a.overlapScore || a.cue.id.localeCompare(b.cue.id))
    .slice(0, limit);
}
