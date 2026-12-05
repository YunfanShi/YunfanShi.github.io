import type { CueReview, LearningStatus } from './schedule-control.ts';

export type CuePracticePolicy = { trigger: 'questions' | 'time' | 'adaptive'; questions: number; minutes: number };
export const defaultCuePracticePolicy: CuePracticePolicy = { trigger: 'adaptive', questions: 5, minutes: 5 };
export function cuePracticeIsDue(state: CuePracticeState, item: CuePracticeItem, now: number, policy?: CuePracticePolicy) {
  return policy ? policy.trigger === 'time' ? now >= item.availableAt : state.completed >= item.after : state.completed >= item.after || now >= item.availableAt;
}
export function rescheduleCuePractice(state: CuePracticeState, now: number, policy: CuePracticePolicy): CuePracticeState {
  return { ...state, pending: state.pending.map(item => ({ ...item, after: state.completed + (policy.trigger === 'adaptive' ? cuePracticeAdaptiveQuestions(state.pending.length, state.results?.[item.cueId]?.status ?? 'partial', Math.random, state.results?.[item.cueId]?.status === 'stable' ? 0 : state.results?.[item.cueId]?.consecutiveFailures ?? state.results?.[item.cueId]?.attempts ?? 0) : policy.questions), availableAt: now + policy.minutes * 60_000, policy: policy.trigger === 'adaptive' ? 3 : 2 })) };
}
export type CuePracticeItem = { cueId: string; after: number; availableAt: number; policy?: 2 | 3; status?: LearningStatus };
export type CuePracticeResult = { status: LearningStatus; attempts: number; reviewedAt: number; passes?: number; consecutiveFailures?: number };
export type CuePracticeState = { completed: number; pending: CuePracticeItem[]; active?: string; rating?: LearningStatus; returnCueId?: string; automaticReturnCueId?: string; automaticBatch?: string[]; automaticBatchIndex?: number; excludedCueIds?: string[]; lastAutomaticCompleted?: number; respectIntervalsAfterManual?: boolean; mode?: boolean; lastCueId?: string; results?: Record<string, CuePracticeResult> };
export const emptyCuePractice = (): CuePracticeState => ({ completed: 0, pending: [] });
const integer = (min: number, max: number, random: () => number) => min + Math.floor(Math.min(.999999999, Math.max(0, random())) * (max - min + 1));
/** Give repeated failed retries more room, with a small, bounded amount of jitter. */
export function cuePracticeAdaptiveQuestions(pendingCount: number, status: LearningStatus, random = Math.random, failedRetries = 0) {
  const base = Math.min(9, 4 + Math.ceil(Math.log2(Math.max(1, pendingCount))));
  const urgency = status === 'unclear' ? -1 : 0;
  return Math.min(14, Math.max(3, base + urgency + integer(-1, 1, random) + Math.min(4, Math.max(0, failedRetries - 1) * 2)));
}
const schedule = (cueId: string, status: LearningStatus, completed: number, now: number, random: () => number): CuePracticeItem => ({
  cueId, after: completed + (status === 'unclear' ? integer(4, 6, random) : integer(6, 10, random)),
  availableAt: now + integer(300_000, 600_000, random), policy: 2,
});

/** Upgrade old short waits once; saved random windows remain stable across reloads. */
export function normalizeCuePractice(state: CuePracticeState, assessments: Record<string, LearningStatus>, now: number, random = Math.random): CuePracticeState {
  return { ...state, pending: state.pending.map(item => item.policy === 2 || item.policy === 3 ? item : schedule(item.cueId, assessments[item.cueId] ?? 'partial', state.completed, now, random)) };
}
/** Count a retrieval once. Editing its color cannot erase or reroll delayed confirmation. */
export function rateCuePractice(state: CuePracticeState, cueId: string, status: LearningStatus, fresh: boolean, now: number, random = Math.random, policy?: CuePracticePolicy): CuePracticeState {
  const completed = state.completed + Number(fresh);
  const previous = state.pending.find(item => item.cueId === cueId);
  const pending = state.pending.filter(item => item.cueId !== cueId);
  const result = state.results?.[cueId];
  const previousFailures = result?.consecutiveFailures ?? (result && result.status !== 'stable' ? result.attempts : 0);
  const failures = status === 'stable' ? 0 : previousFailures + Number(state.active === cueId && fresh);
  if (status !== 'stable') pending.push(!fresh && previous ? previous : policy?.trigger === 'adaptive'
    ? { cueId, status, after: completed + cuePracticeAdaptiveQuestions(pending.length + 1, status, random, failures), availableAt: now + policy.minutes * 60_000, policy: 3 }
    : policy ? { cueId, after: completed + policy.questions, availableAt: now + policy.minutes * 60_000, policy: 2 }
      : schedule(cueId, status, completed, now, random));
  else if (previous && state.active !== cueId) pending.push(previous);
  const passedNow = status === 'stable' && (fresh || result?.status !== 'stable');
  return { ...state, completed, pending, ...(state.active === cueId ? { rating: status, results: { ...state.results, [cueId]: { status, attempts: (result?.attempts ?? 0) + Number(fresh), reviewedAt: now, passes: (result?.passes ?? Number(result?.status === 'stable')) + Number(passedNow), consecutiveFailures: failures } } } : {}) };
}
/** Failed retries always come first; passed Cues return in ascending pass count. */
export function prioritizeCuePracticeIds(state: CuePracticeState) {
  const pending = new Set(state.pending.map(item => item.cueId));
  return [...new Set([...state.pending.map(item => item.cueId), ...Object.keys(state.results ?? {})])].sort((left, right) => {
    const a = state.results?.[left];
    const b = state.results?.[right];
    const aFailed = Number(Boolean((pending.has(left) && !a) || (a && a.status !== 'stable')));
    const bFailed = Number(Boolean((pending.has(right) && !b) || (b && b.status !== 'stable')));
    return bFailed - aFailed
      || (aFailed ? (a?.attempts ?? 0) - (b?.attempts ?? 0) : (a?.passes ?? Number(a?.status === 'stable')) - (b?.passes ?? Number(b?.status === 'stable')))
      || (a?.reviewedAt ?? 0) - (b?.reviewedAt ?? 0)
      || left.localeCompare(right);
  });
}
/** Either enough other retrievals or enough time makes a practice due. */
export function dueCuePractice(state: CuePracticeState, now: number, exclude?: string, roundComplete = false, policy?: CuePracticePolicy, includePassed = false) {
  if (roundComplete && includePassed) {
    const ordered = prioritizeCuePracticeIds(state);
    return ordered.find(id => id !== exclude) ? { cueId: ordered.find(id => id !== exclude)!, after: state.completed, availableAt: now, policy: 2 as const } : ordered[0] ? { cueId: ordered[0], after: state.completed, availableAt: now, policy: 2 as const } : undefined;
  }
  // After leaving a manually started queue, keep the completed round's automatic path on the new spacing too.
  if (roundComplete && state.respectIntervalsAfterManual) return state.pending.find(item => item.cueId !== exclude && cuePracticeIsDue(state, item, now, policy) && (state.pending.length <= 1 || item.cueId !== state.lastCueId));
  // Once all primary Cues are rated, rotate the remaining weak items without a dead-end wait.
  if (roundComplete) return state.pending.find(item => item.cueId !== exclude) ?? state.pending[0];
  if (policy?.trigger === 'adaptive' && !state.mode && state.lastAutomaticCompleted !== undefined && state.completed - state.lastAutomaticCompleted < 2) return undefined;
  const eligible = state.pending.filter(item => item.cueId !== exclude && (state.pending.length <= 1 || item.cueId !== state.lastCueId) && cuePracticeIsDue(state, item, now, policy));
  if (policy?.trigger !== 'adaptive') return eligible[0];
  const rank = (item: CuePracticeItem) => (state.results?.[item.cueId]?.status ?? item.status) === 'unclear' ? 0 : 1;
  return eligible.toSorted((a, b) => rank(a) - rank(b) || a.after - b.after || (state.results?.[a.cueId]?.attempts ?? 0) - (state.results?.[b.cueId]?.attempts ?? 0) || a.availableAt - b.availableAt)[0];
}
export function enterCuePractice(state: CuePracticeState, now: number, exclude?: string, returnCueId?: string, mode = state.mode ?? false, roundComplete = false, policy?: CuePracticePolicy, includePassed = false, ignoreInterval = false): CuePracticeState {
  const item = mode && ignoreInterval && !roundComplete
    ? state.pending.find(candidate => candidate.cueId !== exclude && (state.pending.length <= 1 || candidate.cueId !== state.lastCueId))
      ?? state.pending.find(candidate => candidate.cueId !== exclude)
    : dueCuePractice(state, now, exclude, roundComplete, policy, includePassed);
  const olderPassed = Object.entries(state.results ?? {}).filter(([id, result]) => id !== item?.cueId && id !== exclude && !state.excludedCueIds?.includes(id) && result.status === 'stable' && now - result.reviewedAt >= 10 * 60_000).sort((a, b) => a[1].reviewedAt - b[1].reviewedAt)[0]?.[0];
  const otherWeak = state.pending.filter(candidate => candidate.cueId !== item?.cueId && candidate.cueId !== exclude).sort((a, b) => Number((state.results?.[a.cueId]?.status ?? a.status) !== 'unclear') - Number((state.results?.[b.cueId]?.status ?? b.status) !== 'unclear') || a.after - b.after)[0]?.cueId;
  const second = olderPassed ?? otherWeak;
  const automaticBatch = !mode && policy?.trigger === 'adaptive' && item ? [item.cueId, ...(second ? [second] : [])] : undefined;
  return { ...state, pending: item ? [...state.pending.filter(candidate => candidate.cueId !== item.cueId), item] : state.pending, mode, active: item?.cueId, lastCueId: item?.cueId ?? state.lastCueId, rating: undefined, returnCueId: item || mode ? state.returnCueId ?? returnCueId : undefined, automaticBatch, automaticBatchIndex: automaticBatch ? 0 : undefined };
}
/** Resolve by identity after shuffling/filtering, including an exhausted main queue. */
export function cuePracticeReturnIndex(state: CuePracticeState, cueIds: string[], fallback = 0): number {
  const index = cueIds.indexOf(state.returnCueId ?? '');
  return index >= 0 ? index : Math.min(Math.max(0, fallback), Math.max(0, cueIds.length - 1));
}

/** Complete directory: passed attempts remain visible after leaving the pending queue. */
export function cuePracticeDirectory(state: CuePracticeState) {
  return prioritizeCuePracticeIds(state);
}
export function cuePracticeLabel(state: CuePracticeState, cueId: string, now: number, roundComplete = false, policy?: CuePracticePolicy): string {
  if (state.active === cueId && state.rating === undefined) return '正在重练';
  const result = state.results?.[cueId];
  if (result?.status === 'stable') return `重练已通过 X${result.passes ?? 1}`;
  if (result) return '未通过 · 优先重练';
  const item = state.pending.find(item => item.cueId === cueId);
  if (!item) return '仍需重练';
  const due = (roundComplete && !state.respectIntervalsAfterManual) || cuePracticeIsDue(state, item, now, policy);
  return due ? '待重练' : state.mode ? '可继续手动重练 · 自动等待间隔' : '可手动重练 · 自动等待间隔';
}

/** Manual practice keeps its own queue; returning gives remaining automatic retries a fresh gap. */
export function deferCuePracticeAfterManual(state: CuePracticeState, now: number, policy: CuePracticePolicy, random = Math.random): CuePracticeState {
  const pending = state.pending.map(item => ({
    ...item,
    after: state.completed + (policy.trigger === 'adaptive' ? cuePracticeAdaptiveQuestions(state.pending.length, state.results?.[item.cueId]?.status ?? 'partial', random, state.results?.[item.cueId]?.status === 'stable' ? 0 : state.results?.[item.cueId]?.consecutiveFailures ?? state.results?.[item.cueId]?.attempts ?? 0) : policy.questions),
    availableAt: now + policy.minutes * 60_000,
    policy: policy.trigger === 'adaptive' ? 3 as const : 2 as const,
  }));
  return { ...state, pending, respectIntervalsAfterManual: true };
}

/** A newer primary review supersedes an older retry badge. */
export function latestCuePracticeAttempt(reviews: CueReview[], cueId: string) {
  return reviews.filter(review => review.cueId === cueId).toSorted((left, right) => right.reviewedAt.localeCompare(left.reviewedAt))[0]?.practiceAttempts?.at(-1);
}

/** An inserted automatic retry returns to its saved normal Cue after any rating. */
export function finishAutomaticCuePractice(state: CuePracticeState, status: LearningStatus): CuePracticeState {
  const hasRating = status === 'stable' || status === 'partial' || status === 'unclear';
  if (state.active && !state.mode && hasRating && state.automaticBatch && (state.automaticBatchIndex ?? 0) + 1 < state.automaticBatch.length) {
    const index = (state.automaticBatchIndex ?? 0) + 1;
    return { ...state, active: state.automaticBatch[index], lastCueId: state.automaticBatch[index], automaticBatchIndex: index, rating: undefined };
  }
  return state.active && !state.mode && hasRating
    ? { ...state, active: undefined, rating: undefined, automaticReturnCueId: state.returnCueId, returnCueId: undefined, automaticBatch: undefined, automaticBatchIndex: undefined, lastAutomaticCompleted: state.completed }
    : state;
}
