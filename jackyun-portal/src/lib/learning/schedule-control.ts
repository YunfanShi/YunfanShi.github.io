import { parseCueSourceFields, type CueSourceFields } from './cue-source.ts';
import { parseCueDeepUnderstanding, validateCueTrainingEvidence, type CueDeepUnderstanding, type CueTrainingEvidence } from './cue-understanding.ts';
import { parseCueExamples, type CueExample, type CueExampleKind } from './cue-examples.ts';
export type { CueExample, CueExampleKind };
import type { TimedPracticeRecord } from './timed-practice.ts';
import type { PracticeFrequency } from './timed-practice.ts';
import type { ExamDiagnosis } from './exam-diagnosis.ts';
import type { PracticeSession, PracticeConfig } from './practice-timer.ts';
import type { CueGameAccount } from './cue-shop.ts';
import type { CuePracticeState } from './cue-practice.ts';
import type { CueAnswerCard } from './cue-answer-card.ts';
import { createCueChangeRecord, type CueChangeRecord } from './cue-change-history.ts';
import { cueContentSignature, difficultyFactors, difficultyLabels, effectiveCueDifficulty, type CueAiAdvice, type CueDifficulty, type DailyLearningAdvice } from './learning-assistance.ts';
import type { QuestionAttempt } from './question-bank.ts';
import type { CueSimilarityDecision } from './cue-similarity.ts';
import { scheduleReview } from './review-schedule.ts';
import {
  computeBacklogRebalanceDates,
  DEFAULT_CUE_FSRS_CONFIG,
  isCueSnoozed,
  isCueSuspended,
  scheduleFsrsReview,
  type CueFsrsConfig,
  type FsrsGrade,
  type FsrsReviewEvidence,
} from './cue-fsrs.ts';

export type ScheduleMode = 'term' | 'holiday';
export type TimetableRole = 'primary' | 'temporary';
export type LearningTaskType = 'course-review' | 'interval-review' | 'weekly-review' | 'cue-review' | 'completeness-audit' | 'unit-review' | 'cumulative-review' | 'study' | 'self-study' | 'practice' | 'repair' | 'preview' | 'special' | 'exam' | 'custom';
export type LearningStatus = 'stable' | 'partial' | 'unclear';
export type CueType = 'general' | 'definition' | 'explain' | 'state' | 'calculate' | 'formula' | 'derivation' | 'proof' | 'compare' | 'process' | 'application' | 'diagram' | 'multiple-choice' | 'knowledge-point' | 'caution' | 'condition-result';
export type CueDisplayPreset = 'standard' | 'headline' | 'formula' | 'steps' | 'stepwise' | 'comparison' | 'scenario' | 'definition-card' | 'multiple-choice';
export type LearningMaterialCode = 'B' | 'PQ' | 'BW' | 'N' | 'BQ' | 'PPT' | 'HW' | 'OTHER';

export interface LearningMaterialProgress {
  code: LearningMaterialCode;
  progress?: string;
}

export interface LearningScope {
  unit?: string;
  subsection?: string;
  cueIds?: string[];
  questionIds?: string[];
}

export interface StudyGuideTarget {
  tab: 'learn' | 'practice' | 'exam' | 'procrastination' | 'ielts';
  subTab: string;
}

export interface ReviewDetails {
  studiedContent: string;
  issue: string;
  note: string;
}

export interface CourseSession {
  day: number;
  start: string;
  end: string;
  location?: string;
  teacher?: string;
  weeks?: number[];
}

export interface ScheduleCourse {
  id: string;
  name: string;
  shortName?: string;
  color: string;
  review: boolean;
  sessions: CourseSession[];
}

export interface TimetableImport {
  version: 1;
  name: string;
  /** Import intent; persisted timetable state is always the primary timetable after applying an update. */
  scheduleRole?: TimetableRole;
  /** Required for temporary timetable imports so the affected day is explicit. */
  temporaryDate?: string;
  termStart?: string;
  termEnd?: string;
  courses: ScheduleCourse[];
  /** Date-specific replacement of the normal weekly lessons, including an empty day. */
  dateOverrides?: Array<{ date: string; sessions: Array<Omit<CourseSession, 'day' | 'weeks'> & { courseId: string }> }>;
}

export interface ScheduleSettings {
  automaticTasksEnabled: boolean;
  tutorialSeenVersion?: number;
  mode: ScheduleMode;
  previewEnabled: boolean;
  previewPreferenceSet: boolean;
  postClassTasksEnabled: boolean;
  didaAutoSyncPostClass: boolean;
  weekendReviewDay: 6 | 7;
  defaultRecordView: 'calendar' | 'subjects';
  recordReminderEnabled: boolean;
  recordReminderTime: string;
  cueShowMastered: boolean;
  cueCollectionReminderEnabled: boolean;
  cueCollectionReminderDays: number;
}

export interface LearningCatalogUnit {
  name: string;
  subsections: string[];
  /** Import-only hint used to rename an existing unit without replacing the whole catalog. */
  renameFrom?: string;
  /** Transient aliases accumulated while several duplicate units are merged before saving. */
  mergeFrom?: string[];
}

export interface LearningCatalogSubject {
  id: string;
  name: string;
  units: LearningCatalogUnit[];
  materialProgress: Partial<Record<LearningMaterialCode, string>>;
}

/** Add subjects and units already used by Cues to the management picker.
 * Catalog setup can lag behind imported learning data; existing records remain
 * selectable without rewriting their IDs, review state, or content.
 */
export function cueManagementCatalog(
  catalog: LearningCatalogSubject[],
  cues: StudyCue[],
  subjectIdForName: (name: string) => string,
): LearningCatalogSubject[] {
  const result=catalog.map(subject=>({...subject,units:subject.units.map(unit=>({...unit,subsections:[...unit.subsections]}))}));
  const byName=new Map(result.map(subject=>[subject.name.trim().toLocaleLowerCase(),subject]));
  for(const cue of cues){
    const name=cue.subjectName.trim();if(!name)continue;
    const key=name.toLocaleLowerCase();let subject=byName.get(key);
    if(!subject){
      subject={id:cue.subjectId||subjectIdForName(name),name,units:[],materialProgress:{}};
      result.push(subject);byName.set(key,subject);
    }
    const unitName=cue.unit.trim();
    if(unitName&&!subject.units.some(unit=>unit.name.trim().toLocaleLowerCase()===unitName.toLocaleLowerCase()))
      subject.units.push({name:unitName,subsections:[]});
  }
  return result;
}

export interface LearningCatalogImport {
  version: 1;
  subjects: LearningCatalogSubject[];
}

export interface LearningReminder {
  id: string;
  title: string;
  date: string;
  subjectId?: string;
  completed: boolean;
}

export interface CueCollectionUpdate {
  id: string;
  subjectId: string;
  subjectName: string;
  updatedAt: string;
  nextReminderDate: string;
  createdCount: number;
  modifiedCount: number;
  totalCueCount: number;
  manuallyMarked?: boolean;
}

export function cueCollectionSummaryForSubject(before: StudyCue[], after: StudyCue[], subjectName: string) {
  const oldById = new Map(before.map((cue) => [cue.id, cue]));
  const selected = after.filter((cue) => cue.subjectName === subjectName);
  return {
    subjectName,
    createdCount: selected.filter((cue) => !oldById.has(cue.id)).length,
    modifiedCount: selected.filter((cue) => oldById.has(cue.id) && oldById.get(cue.id) !== cue).length,
    totalCueCount: selected.length,
  };
}

/** A collection reminder tracks substantial work or an explicit full review. */
export function isCueCollectionBatch(summary: Pick<CueCollectionUpdate, 'createdCount' | 'modifiedCount'>, explicitlyMarked = false): boolean {
  return explicitlyMarked || summary.createdCount + summary.modifiedCount >= 5;
}

/** Legacy zero-change records came from the explicit "already checked" action. */
export function isRecordedCueCollectionBatch(update: CueCollectionUpdate): boolean {
  return isCueCollectionBatch(update, update.manuallyMarked || update.createdCount + update.modifiedCount === 0);
}

export interface ManualLearningTask {
  id: string;
  title: string;
  type: LearningTaskType;
  date: string;
  start?: string;
  durationMinutes: number;
  subjectId?: string;
  subject?: string;
  note?: string;
  presetId?: string;
  sourceTaskKey?: string;
  overdueSince?: string;
  scope?: LearningScope;
  materials?: LearningMaterialProgress[];
  guide?: StudyGuideTarget;
}

export interface StudyCue extends CueSourceFields {
  deepUnderstanding?: CueDeepUnderstanding;
  masteredIntervalDays?: number;
  reviewSkippedOn?: string;
  /** Permanently archived / suspended from review ("too easy, no need to review"). */
  reviewSuspended?: boolean;
  /** Temporarily snoozed until YYYY-MM-DD (inclusive exclusive: hidden while today < snoozeUntil). */
  snoozeUntil?: string;
  /** FSRS forgetting-curve memory stability in days (time for retrievability to drop to 90%). */
  fsrsStability?: number;
  /** FSRS item difficulty in [1, 10]. */
  fsrsDifficulty?: number;
  /** FSRS total lapses (forgotten count). */
  fsrsLapses?: number;
  /** FSRS total review count. */
  fsrsReps?: number;
  /** Pre-today FSRS snapshot so same-day re-rating replaces today's judgment instead of stacking reps/lapses. */
  fsrsTodayAnchor?: {
    date: string;
    stability: number;
    difficulty: number;
    lapses: number;
    reps: number;
    lastReviewedAt?: string;
    status?: LearningStatus;
  };
  /** Consolidated weak points / missed marking points / AI coach error tags persisted across reviews. */
  weakPoints?: Array<{
    text: string;
    source: 'answer-card' | 'ai-coach' | 'chatgpt' | 'manual';
    updatedAt: string;
    missCount: number;
  }>;
  reviewImportant?: boolean;
  masterySignature?: string;
  userDifficulty?: CueDifficulty;
  aiAdvice?: CueAiAdvice;
  id: string;
  /** Stable external ID from AI exchange / import so re-importing the same bundle matches as unchanged. */
  externalId?: string;
  /** Shared error/issue code linking this CUE with PQ (Problematic Questions). */
  issueCode?: string;
  /** Current step or sub-skill where the learner still gets stuck. */
  stuckStep?: string;
  /** Next verification prompt to test independent application/transfer. */
  nextVerifyPrompt?: string;
  /** Rolling average active focus time on this CUE card in seconds. */
  avgFocusSeconds?: number;
  /** Count of recorded active focus time samples for rolling average. */
  focusSamples?: number;
  /** Content revision. Legacy Cues without this field are normalized to version 1 when loaded. */
  version?: number;
  subjectId: string;
  subjectName: string;
  unit: string;
  subsection: string;
  prompt: string;
  subtitle?: string;
  answer?: string;
  type: CueType;
  display?: CueDisplayPreset;
  choices?: string[];
  correctChoice?: number;
  markingPoints: string[];
  /** Auxiliary worked examples, analogies, comparisons, or diagrams to clarify abstract prompts. */
  examples?: CueExample[];
  status?: LearningStatus;
  intervalDays: number;
  easeFactor: number;
  streak: number;
  nextReviewDate?: string;
  lastReviewedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export type CueRecallMode = 'independent' | 'hinted' | 'after-explanation';

export interface CueReview {
  trainingSessions?: Record<string, CueTrainingEvidence>;
  training?: CueTrainingEvidence;
  id: string;
  cueId: string;
  taskKey?: string;
  /** Preserve constellation attribution after Cue edits or deletion. */
  subjectId?: string;
  subjectName?: string;
  status: LearningStatus;
  note?: string;
  reviewedAt: string;
  nextReviewDate: string;
  /** Real delayed retrievals, distinct from editing the original rating. */
  practiceOnly?: boolean;
  practiceAttempts?: { status: LearningStatus; reviewedAt: string }[];
  sameDayWeak?: boolean;
  weakestStatus?: 'partial' | 'unclear';
  /** Optional 4-grade FSRS rating recorded for this review (1=Again, 2=Hard, 3=Good, 4=Easy). */
  fsrsGrade?: FsrsGrade;
  /** Snapshot of the card's FSRS memory state before this review so in-session misclick corrections restore cleanly. */
  priorFsrs?: { stability?: number; difficulty?: number; lapses?: number; reps?: number };
  /** How independently the learner answered: independent (无提示做对), hinted (提示后做对), after-explanation (看完解析后重做对). */
  recallMode?: CueRecallMode;
  /** Active focused time spent on this CUE card in seconds (paused when blurred/away). */
  focusSeconds?: number;
  /** Optional snapshot of stuck step recorded during this review. */
  stuckStep?: string;
  /** Optional next verification question recorded during this review. */
  nextVerifyPrompt?: string;
  /** Snapshot of the adaptive plan created by this review. Optional for legacy records. */
  intervalDays?: number;
  easeFactor?: number;
  scheduleReason?: string;
}

export interface CueAssessment {
  training?: CueTrainingEvidence;
  cueId: string;
  status: LearningStatus;
  /** Optional 4-grade FSRS rating (1=Again, 2=Hard, 3=Good, 4=Easy). */
  grade?: FsrsGrade;
  /** Optional FSRS config override (e.g. user target retention). */
  fsrsConfig?: CueFsrsConfig;
  /** Recall independence mode for this assessment. */
  recallMode?: CueRecallMode;
  /** Active focused duration in seconds while studying this card. */
  focusSeconds?: number;
  /** Optional update to which step is still stuck. */
  stuckStep?: string;
  /** Optional update to next verification prompt. */
  nextVerifyPrompt?: string;
  note?: string;
}

export interface CueReviewPlan {
  intervalDays: number;
  easeFactor: number;
  streak: number;
  nextReviewDate: string;
  scheduleReason: string;
  fsrsStability?: number;
  fsrsDifficulty?: number;
  fsrsLapses?: number;
  fsrsReps?: number;
  fsrsTodayAnchor?: StudyCue['fsrsTodayAnchor'];
  isSameDayRegrade?: boolean;
}

export interface LearningTaskPreset {
  id: string;
  label: string;
  group: '常规学习' | '复习与检查' | '练习与修复' | 'IELTS';
  type: ManualLearningTask['type'];
  durationMinutes: number;
  title: string;
  note: string;
  guide?: StudyGuideTarget;
}

export interface ReviewProgress {
  subjectId: string;
  subjectName: string;
  intervalDays: number;
  easeFactor: number;
  streak: number;
  nextReviewDate: string;
  lastStatus: LearningStatus;
  lastStudiedContent?: string;
  lastIssue?: string;
  lastNote: string;
  updatedAt: string;
}

export interface TaskCompletion {
  completedAt: string;
  status?: LearningStatus;
  studiedContent?: string;
  issue?: string;
  note?: string;
  subjectName?: string;
  scope?: LearningScope;
  materials?: LearningMaterialProgress[];
  cueIds?: string[];
  questionIds?: string[];
}

export interface LearningSessionEvidence {
  subjectName?: string;
  scope?: LearningScope;
  materials: LearningMaterialProgress[];
  cueIds: string[];
  newCues: StudyCue[];
  assessments: CueAssessment[];
  cueReviewsAlreadyRecorded?: boolean;
  questionAttempts?: QuestionAttempt[];
  sessionId?: string;
}

export interface LearningRecordCue extends CueSourceFields {
  deepUnderstanding?: CueDeepUnderstanding;
  cueId: string;
  subjectName: string;
  unit: string;
  subsection: string;
  prompt: string;
  subtitle?: string;
  type: CueType;
  display?: CueDisplayPreset;
  choices?: string[];
  correctChoice?: number;
  markingPoints: string[];
  status: LearningStatus | 'linked';
}

export interface LearningSystemReport {
  cueTotal: number;
  stableCount: number;
  partialCount: number;
  unclearCount: number;
  linkedCount: number;
  passRate: number;
  summary: string;
  nextActions: string[];
}

export interface LearningRecord {
  id: string;
  taskKey: string;
  taskTitle: string;
  taskType: LearningTaskType;
  completedAt: string;
  status: LearningStatus;
  studiedContent: string;
  issue: string;
  note: string;
  subjectName?: string;
  scope?: LearningScope;
  materials: LearningMaterialProgress[];
  cues: LearningRecordCue[];
  questionAttempts?: QuestionAttempt[];
  guide?: StudyGuideTarget;
  systemReport: LearningSystemReport;
  aiReport?: { content: string; generatedAt: string };
}

export interface TaskCancellation {
  cancelledAt: string;
  reason?: 'cancelled' | 'merged' | 'postponed';
  mergedInto?: string;
}

export interface CueCreateOperation extends CueSourceFields {
  deepUnderstanding?: CueDeepUnderstanding;
  action: 'create';
  externalId?: string;
  issueCode?: string;
  stuckStep?: string;
  nextVerifyPrompt?: string;
  subjectName?: string;
  unit: string;
  subsection?: string;
  prompt: string;
  subtitle?: string;
  answer?: string;
  type: CueType;
  display: CueDisplayPreset;
  choices?: string[];
  correctChoice?: number;
  markingPoints: string[];
  examples?: CueExample[];
}

export interface CueUpdateOperation extends CueSourceFields {
  deepUnderstanding?: CueDeepUnderstanding;
  action: 'update';
  id: string;
  externalId?: string;
  issueCode?: string;
  stuckStep?: string;
  nextVerifyPrompt?: string;
  subjectName?: string;
  unit?: string;
  subsection?: string;
  prompt?: string;
  subtitle?: string;
  answer?: string;
  type?: CueType;
  display?: CueDisplayPreset;
  choices?: string[];
  correctChoice?: number;
  markingPoints?: string[];
  examples?: CueExample[];
}

export type CueBulkOperation = CueCreateOperation | CueUpdateOperation;

export interface CueBulkImport {
  version: 1;
  operations: CueBulkOperation[];
}

export interface CueStudyDraft {
  trainingEvidence?: Record<string, CueTrainingEvidence>;
  startedAt?: string;
  id: string;
  task: LearningTask;
  cueIds: string[];
  /** User-selected number of CUEs in each study group. */
  batchSize?: number;
  index: number;
  revealed: boolean;
  revealedStepCount?: number;
  selectedChoice?: number;
  assessments: Record<string, LearningStatus>;
  priorStatuses?: Record<string, LearningStatus | null>;
  shuffled?: boolean;
  hiddenCueIds?: string[];
  practice?: CuePracticeState;
  /** Legacy per-Cue drafts retained so older saved sessions can be migrated into Cue memos. */
  writtenResponses?: Record<string, string>;
  /** Cumulative active focus time per CUE (in seconds) preserved across skips and session resumes until committed on rating. */
  focusSecondsByCue?: Record<string, number>;
  updatedAt: string;
}

export function shuffleCueIds(ids: string[], random: () => number = Math.random, cues?: Pick<StudyCue, 'id' | 'subjectName' | 'unit'>[]): string[] {
  const shuffled = [...ids];
  for (let index = shuffled.length - 1; index > 0; index--) {
    const swapIndex = Math.floor(random() * (index + 1));
    [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
  }
  if (shuffled.length > 1 && shuffled.every((id, index) => id === ids[index])) {
    shuffled.push(shuffled.shift()!);
  }
  if (!cues) return shuffled;
  const byId = new Map(cues.map(cue => [cue.id, cue]));
  const pending = [...shuffled], result: string[] = [];
  const lastUnits = new Map<string, string>();
  let previousSubject: string | undefined;
  while (pending.length) {
    const counts = new Map<string, number>();
    for (const id of pending) { const subject=byId.get(id)?.subjectName ?? id; counts.set(subject,(counts.get(subject)??0)+1); }
    const alternatives = pending.filter(id => (byId.get(id)?.subjectName ?? id) !== previousSubject);
    const pool = alternatives.length ? alternatives : pending;
    const largest = Math.max(...pool.map(id => counts.get(byId.get(id)?.subjectName ?? id)!));
    const subjectId = pool.find(id => counts.get(byId.get(id)?.subjectName ?? id) === largest)!;
    const subject = byId.get(subjectId)?.subjectName ?? subjectId;
    const sameSubject = pending.filter(id => (byId.get(id)?.subjectName ?? id) === subject);
    const units = sameSubject.filter(id => byId.get(id)?.unit !== lastUnits.get(subject));
    const selected = (units.length ? units : sameSubject)[0];
    result.push(selected);pending.splice(pending.indexOf(selected),1);previousSubject=subject;lastUnits.set(subject,byId.get(selected)?.unit ?? '');
  }
  return result;
}

/** Hide confirmed results before reordering, while keeping the full session for evidence. */
export function reorderCueStudy(ids: string[], assessments: Record<string, LearningStatus>, shuffled: boolean, currentId?: string, random: () => number = Math.random, cues?: StudyCue[]) {
  const remaining = ids.filter((id) => !assessments[id]);
  const ordered = shuffled ? shuffleCueIds(remaining, random, cues) : remaining;
  const hiddenCueIds = ids.filter((id) => assessments[id]);
  const index = currentId ? ordered.indexOf(currentId) : -1;
  return { cueIds: [...ordered, ...hiddenCueIds], hiddenCueIds, index: Math.max(0, index), retainedCurrent: index >= 0 };
}

export function cueDraftKey(draft: CueStudyDraft): string {
  return draft.task.subjectId || draft.task.subjectName || '未分类';
}

export function allCueStudyDrafts(state: ScheduleControlState): Record<string, CueStudyDraft> {
  const drafts = { ...state.cueStudyDrafts };
  if (state.cueStudyDraft) {
    const key = cueDraftKey(state.cueStudyDraft);
    if (!drafts[key] || state.cueStudyDraft.updatedAt > drafts[key].updatedAt) drafts[key] = state.cueStudyDraft;
  }
  return drafts;
}

export function saveCueStudyDraft(state: ScheduleControlState, draft: CueStudyDraft): ScheduleControlState {
  // A late progress effect must not resurrect a durably completed session.
  if (state.learningRecords.some(record => record.id === draft.id)) return state;
  const drafts = allCueStudyDrafts(state);
  for (const [key, previous] of Object.entries(drafts)) {
    if (key === cueDraftKey(draft) || (draft.task.subjectName && previous.task.subjectName === draft.task.subjectName)) delete drafts[key];
  }
  drafts[cueDraftKey(draft)] = draft;
  return { ...state, cueStudyDraft: undefined, cueStudyDrafts: drafts };
}

export function removeCueStudyDraft(state: ScheduleControlState, draft: CueStudyDraft): ScheduleControlState {
  const drafts = allCueStudyDrafts(state);
  for (const [key, previous] of Object.entries(drafts)) if (previous.id === draft.id) delete drafts[key];
  return { ...state, cueStudyDraft: undefined, cueStudyDrafts: drafts };
}

export interface CueMemo {
  cueId: string;
  content: string;
  updatedAt: string;
}

export interface ScheduleControlState {
  schemaVersion: 1;
  timedPracticeRecords?: TimedPracticeRecord[];
  examDiagnoses?: ExamDiagnosis[];
  practiceFrequencies?: PracticeFrequency[];
  practiceSessions?: PracticeSession[];
  practiceTimerConfig?: PracticeConfig;
  /** One-time migration marker for existing Cue review plans. */
  cueScheduleRevision?: number;
  dailyLearningAdvice?: DailyLearningAdvice;
  studyReports?: Array<{ subjectId: string; signature: string; content: string; generatedAt: string }>;
  timetable: TimetableImport | null;
  settings: ScheduleSettings;
  manualTasks: ManualLearningTask[];
  completions: Record<string, TaskCompletion>;
  cancellations: Record<string, TaskCancellation>;
  reviewProgress: Record<string, ReviewProgress>;
  cues: StudyCue[];
  cueReviews: CueReview[];
  cueGameAccount?: CueGameAccount;
  learningRecords: LearningRecord[];
  learningCatalog: LearningCatalogSubject[];
  learningReminders: LearningReminder[];
  cueCollectionUpdates: CueCollectionUpdate[];
  cueChangeHistory: CueChangeRecord[];
  cueSimilarityDecisions: CueSimilarityDecision[];
  /** Durable per-Cue notes. They are part of Schedule state and therefore account-syncable. */
  cueMemos: CueMemo[];
  cueAnswerCards: CueAnswerCard[];
  cueStudyDraft?: CueStudyDraft;
  cueStudyDrafts?: Record<string, CueStudyDraft>;
  importedAt?: string;
}

export interface LearningTask {
  key: string;
  title: string;
  detail: string;
  type: LearningTaskType;
  date: string;
  start?: string;
  durationMinutes: number;
  subjectId?: string;
  subjectName?: string;
  studiedContent?: string;
  issue?: string;
  note?: string;
  lastStatus?: LearningStatus;
  lastReviewedAt?: string;
  overdue?: boolean;
  scope?: LearningScope;
  materials?: LearningMaterialProgress[];
  guide?: StudyGuideTarget;
  cueIds?: string[];
  questionIds?: string[];
  reviewPriority?: number;
  mergedTaskKeys?: string[];
  mergedTasks?: Array<{
    key: string;
    type: LearningTaskType;
    title: string;
    detail: string;
  }>;
  manual?: boolean;
}

export const LEARNING_MATERIALS: ReadonlyArray<{ code: LearningMaterialCode; label: string }> = [
  { code: 'B', label: 'Textbook / Book' },
  { code: 'PQ', label: 'Problematic Questions' },
  { code: 'BW', label: 'Blackboard Writing' },
  { code: 'N', label: 'Notebook' },
  { code: 'BQ', label: 'Textbook Questions' },
  { code: 'PPT', label: 'PPT' },
  { code: 'HW', label: 'Homework' },
  { code: 'OTHER', label: '其他资料' },
];

export const LEARNING_TASK_PRESETS: ReadonlyArray<LearningTaskPreset> = [
  { id: 'timed-new-pure-math', label: '限时新题 · Pure Math', group: '练习与修复', type: 'practice', durationMinutes: 25, title: '限时新题 · Pure Math', note: '选未见 B 类新题，从读题起独立计时；首次接触的独立计时作业可抵扣。首次 ✓ / △ / ○ → 只修主要卡点 → 换新题复测。', guide: { tab: 'practice', subTab: 'timed' } },
  { id: 'timed-new-mechanics', label: '限时新题 · Mechanics', group: '练习与修复', type: 'practice', durationMinutes: 25, title: '限时新题 · Mechanics', note: '选未见 B 类新题，从读题起独立计时；首次接触的独立计时作业可抵扣。首次 ✓ / △ / ○ → 只修主要卡点 → 换新题复测。', guide: { tab: 'practice', subTab: 'timed' } },
  { id: 'timed-new-physics', label: '限时新题 · Physics', group: '练习与修复', type: 'practice', durationMinutes: 25, title: '限时新题 · Physics', note: '选未见 B 类新题，从读题起独立计时；首次接触的独立计时作业可抵扣。首次 ✓ / △ / ○ → 只修主要卡点 → 换新题复测。', guide: { tab: 'practice', subTab: 'timed' } },
  { id: 'timed-new-statistics', label: '限时新题 · Statistics', group: '练习与修复', type: 'practice', durationMinutes: 20, title: '限时新题 · Statistics', note: '选未见 B 类新题，从读题起独立计时；首次接触的独立计时作业可抵扣。首次 ✓ / △ / ○ → 只修主要卡点 → 换新题复测。', guide: { tab: 'practice', subTab: 'timed' } },
  { id: 'timed-new-computer-science', label: '限时新题 · Computer Science', group: '练习与修复', type: 'practice', durationMinutes: 20, title: '限时新题 · Computer Science', note: '选未见 B 类新题，从读题起独立计时；首次接触的独立计时作业可抵扣。首次 ✓ / △ / ○ → 只修主要卡点 → 换新题复测。', guide: { tab: 'practice', subTab: 'timed' } },
  { id: 'learn-content', label: '学习新内容', group: '常规学习', type: 'study', durationMinutes: 45, title: '学习新内容', note: '记录实际学到的范围，并为需要检索的内容建立 Cue。', guide: { tab: 'learn', subTab: 'cornell' } },
  { id: 'after-class-cues', label: '课后整理 Notes + Cue', group: '常规学习', type: 'study', durationMinutes: 30, title: '整理 Notes 并创建 Cue', note: '只补课堂留下的缺口；Cue 按大单元整理。', guide: { tab: 'learn', subTab: 'cornell' } },
  { id: 'self-study', label: '自学未理解内容', group: '常规学习', type: 'self-study', durationMinutes: 50, title: '自学未理解内容', note: '定位最小知识缺口，学习后用一个 Cue 或代表任务验证。', guide: { tab: 'learn', subTab: 'selfstudy' } },
  { id: 'cue-recall', label: 'Cue Recall', group: '复习与检查', type: 'unit-review', durationMinutes: 25, title: 'Cue Recall', note: '遮住 Notes，逐条回答 Cue，并分别记录 √ / △ / ○。', guide: { tab: 'learn', subTab: 'review' } },
  { id: 'friday-audit', label: 'Friday Completeness Audit', group: '复习与检查', type: 'completeness-audit', durationMinutes: 35, title: 'Friday Completeness Audit', note: '检查 Notes → 对照 Textbook / PPT → Fill Gaps → 补 Cue → 检查 Cue 是否可用于检索。', guide: { tab: 'learn', subTab: 'cornell' } },
  { id: 'weekend-retrieval', label: 'Weekend Retrieval & Repair', group: '复习与检查', type: 'unit-review', durationMinutes: 60, title: 'Weekend Retrieval & Repair', note: '逐条 Cue 检索 → 证据检查 → 针对性修复；稳定的 √ 不必全部重做。', guide: { tab: 'learn', subTab: 'review' } },
  { id: 'unit-review', label: 'Unit Review', group: '复习与检查', type: 'unit-review', durationMinutes: 50, title: 'Unit Review', note: '检查 Syllabus coverage，优先复习未验证、△、○，并抽查旧 √。', guide: { tab: 'learn', subTab: 'traffic' } },
  { id: 'cumulative-review', label: '整体复习', group: '复习与检查', type: 'cumulative-review', durationMinutes: 60, title: '整体复习', note: '跨 Unit 抽查长期留存，不机械重做全部内容。', guide: { tab: 'learn', subTab: 'review' } },
  { id: 'problem-repair', label: '错题修复与重测', group: '练习与修复', type: 'repair', durationMinutes: 35, title: '修复 Problematic Questions', note: '定位 Knowledge Node、Root Cause 和 Retest；修完后换题验证。', guide: { tab: 'practice', subTab: 'diagnose' } },
  { id: 'targeted-practice', label: '专项练习', group: '练习与修复', type: 'practice', durationMinutes: 45, title: '专项练习', note: '围绕一个明确能力完成代表任务并记录证据。', guide: { tab: 'practice', subTab: 'types' } },
  { id: 'ielts-listening', label: 'IELTS Listening', group: 'IELTS', type: 'practice', durationMinutes: 60, title: 'IELTS Listening', note: '第一次连续听，不暂停、不回拨；复盘时确定至少一个具体错因。', guide: { tab: 'ielts', subTab: 'listening' } },
  { id: 'ielts-reading', label: 'IELTS Reading', group: 'IELTS', type: 'practice', durationMinutes: 60, title: 'IELTS Reading', note: '记录用时，并判断慢在定位、同义替换、证据还是作答。', guide: { tab: 'ielts', subTab: 'reading' } },
  { id: 'ielts-writing-draft', label: 'IELTS Writing · 首稿', group: 'IELTS', type: 'practice', durationMinutes: 60, title: 'IELTS Writing · 首稿', note: '独立审题、建立论证链并保留真实首稿。', guide: { tab: 'ielts', subTab: 'writing' } },
  { id: 'ielts-writing-repair', label: 'IELTS Writing · Repair', group: 'IELTS', type: 'repair', durationMinutes: 60, title: 'IELTS Writing · Repair', note: 'AI 只指出问题，自己修改；随后用新材料验证迁移。', guide: { tab: 'ielts', subTab: 'writing' } },
  { id: 'ielts-speaking', label: 'IELTS Speaking · Repair + Transfer', group: 'IELTS', type: 'practice', durationMinutes: 45, title: 'IELTS Speaking · Repair + Transfer', note: '首次录音 → 只修一个问题 → 换题验证。', guide: { tab: 'ielts', subTab: 'speaking' } },
  { id: 'ielts-weekly-review', label: 'IELTS Weekly Review', group: 'IELTS', type: 'unit-review', durationMinutes: 45, title: 'IELTS Weekly Review', note: '记录四科进度、一个主要问题和下周唯一优先项；未完成内容正常顺延。', guide: { tab: 'ielts', subTab: 'overview' } },
];

export const DEFAULT_SCHEDULE_SETTINGS: ScheduleSettings = {
  mode: 'term',
  previewEnabled: false,
  previewPreferenceSet: false,
  postClassTasksEnabled: true,
  didaAutoSyncPostClass: false,
  automaticTasksEnabled: true,
  weekendReviewDay: 6,
  defaultRecordView: 'calendar',
  recordReminderEnabled: true,
  recordReminderTime: '20:00',
  cueShowMastered: true,
  cueCollectionReminderEnabled: true,
  cueCollectionReminderDays: 30,
};

export function createEmptyScheduleState(): ScheduleControlState {
  return {
    schemaVersion: 1,
    cueScheduleRevision: 6,
    timedPracticeRecords: [],
    timetable: null,
    settings: { ...DEFAULT_SCHEDULE_SETTINGS },
    manualTasks: [],
    completions: {},
    cancellations: {},
    reviewProgress: {},
    cues: [],
    cueReviews: [],
    learningRecords: [],
    learningCatalog: [],
    learningReminders: [],
    cueCollectionUpdates: [],
    cueChangeHistory: [],
    cueSimilarityDecisions: [],
    cueMemos: [],
    cueAnswerCards: [],
  };
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/u;
const TIME_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/u;
const COLOR_PATTERN = /^#[0-9a-f]{6}$/iu;

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function requiredText(value: unknown, label: string, maximum = 100): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${label}不能为空。`);
  return value.trim().slice(0, maximum);
}

function optionalText(value: unknown, maximum = 100): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, maximum) : undefined;
}

function validDate(value: unknown, label: string): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string' || !DATE_PATTERN.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`))) {
    throw new Error(`${label}必须是 YYYY-MM-DD。`);
  }
  return value;
}

function validTime(value: unknown, label: string): string {
  if (typeof value !== 'string' || !TIME_PATTERN.test(value)) throw new Error(`${label}必须是 HH:mm。`);
  return value;
}

function makeCourseId(name: string, index: number): string {
  const slug = name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/gu, '').slice(0, 36);
  return `${slug || 'course'}-${index + 1}`;
}

/** Validates untrusted JSON/AI output and returns only the supported timetable fields. */
export function parseTimetableImport(value: unknown): TimetableImport {
  const source = record(value);
  if (!source) throw new Error('课表必须是一个 JSON 对象。');
  const rawCourses = Array.isArray(source.courses) ? source.courses : null;
  if (!rawCourses) throw new Error('课表缺少 courses 数组。');
  if (rawCourses.length > 100) throw new Error('一次最多导入 100 门课程。');

  const courses = rawCourses.map((rawCourse, courseIndex): ScheduleCourse => {
    const course = record(rawCourse);
    if (!course) throw new Error(`第 ${courseIndex + 1} 门课程格式错误。`);
    const name = requiredText(course.name, `第 ${courseIndex + 1} 门课程名称`);
    const rawSessions = Array.isArray(course.sessions) ? course.sessions : null;
    if (!rawSessions?.length) throw new Error(`${name} 至少需要一个上课时段。`);
    if (rawSessions.length > 30) throw new Error(`${name} 的时段过多。`);
    const sessions = rawSessions.map((rawSession, sessionIndex): CourseSession => {
      const session = record(rawSession);
      if (!session) throw new Error(`${name} 第 ${sessionIndex + 1} 个时段格式错误。`);
      const day = Number(session.day);
      if (!Number.isInteger(day) || day < 1 || day > 7) throw new Error(`${name} 的 day 必须是 1–7。`);
      const start = validTime(session.start, `${name} 开始时间`);
      const end = validTime(session.end, `${name} 结束时间`);
      if (end <= start) throw new Error(`${name} 的结束时间必须晚于开始时间。`);
      const weeks = Array.isArray(session.weeks)
        ? [...new Set(session.weeks.map(Number).filter((week) => Number.isInteger(week) && week >= 1 && week <= 60))].sort((a, b) => a - b)
        : undefined;
      return {
        day,
        start,
        end,
        location: optionalText(session.location, 80),
        teacher: optionalText(session.teacher, 80),
        ...(weeks?.length ? { weeks } : {}),
      };
    });
    const requestedId = optionalText(course.id, 80);
    return {
      id: requestedId?.replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-|-$/gu, '') || makeCourseId(name, courseIndex),
      name,
      shortName: optionalText(course.shortName, 40),
      color: typeof course.color === 'string' && COLOR_PATTERN.test(course.color) ? course.color : '#3b82f6',
      review: course.review === true,
      sessions,
    };
  });

  if (new Set(courses.map((course) => course.id)).size !== courses.length) throw new Error('课程 id 不能重复。');
  const termStart = validDate(source.termStart, 'termStart');
  const termEnd = validDate(source.termEnd, 'termEnd');
  if (termStart && termEnd && termEnd < termStart) throw new Error('termEnd 不能早于 termStart。');
  const dateOverrides = Array.isArray(source.dateOverrides) ? source.dateOverrides.map((rawOverride, index) => {
    const override = record(rawOverride);
    if (!override) throw new Error(`第 ${index + 1} 个调课日期格式错误。`);
    const date = validDate(override.date, '调课日期');
    if (!date || !Array.isArray(override.sessions)) throw new Error('调课日期需要 date 和 sessions 数组。');
    const sessions = override.sessions.map((rawSession, sessionIndex) => {
      const session = record(rawSession);
      if (!session) throw new Error(`${date} 第 ${sessionIndex + 1} 节课格式错误。`);
      const courseId = requiredText(session.courseId, 'courseId', 80);
      if (!courses.some((course) => course.id === courseId)) throw new Error(`${date} 的 courseId ${courseId} 不在课程列表中。`);
      const start = validTime(session.start, `${date} 开始时间`);
      const end = validTime(session.end, `${date} 结束时间`);
      if (end <= start) throw new Error(`${date} 的结束时间必须晚于开始时间。`);
      return { courseId, start, end, location: optionalText(session.location, 80), teacher: optionalText(session.teacher, 80) };
    });
    return { date, sessions };
  }) : undefined;
  if (dateOverrides && new Set(dateOverrides.map((item) => item.date)).size !== dateOverrides.length) throw new Error('调课日期不能重复。');
  const scheduleRole = source.scheduleRole === 'temporary' ? 'temporary' : source.scheduleRole === 'primary' ? 'primary' : undefined;
  const temporaryDate = validDate(source.temporaryDate, 'temporaryDate');
  if (scheduleRole === 'temporary' && !temporaryDate && !dateOverrides?.length) throw new Error('临时换课需要 temporaryDate 或 dateOverrides。');
  return {
    version: 1,
    name: optionalText(source.name, 100) ?? '我的课表',
    ...(termStart ? { termStart } : {}),
    ...(termEnd ? { termEnd } : {}),
    ...(scheduleRole ? { scheduleRole } : {}),
    ...(temporaryDate ? { temporaryDate } : {}),
    courses,
    ...(dateOverrides ? { dateOverrides } : {}),
  };
}

/** Applies a partial JSON timetable update while retaining unspecified courses and settings. */
export function applyTimetableUpdate(value: unknown, current: TimetableImport | null): TimetableImport {
  const source = record(value);
  if (!source) throw new Error('课表更新必须是 JSON 对象。');
  if (!current) return parseTimetableImport(source);
  const replace = source.mode === 'replace';
  const rawCourses = Array.isArray(source.courses) ? source.courses : [];
  const courses: Record<string, unknown>[] = replace ? [] : current.courses.map((course) => ({ ...course }));
  for (const raw of rawCourses) {
    const incoming = record(raw);
    if (!incoming) throw new Error('课程更新项必须是对象。');
    const id = optionalText(incoming.id, 80);
    const name = optionalText(incoming.name);
    const match = current.courses.find((course) => (id && course.id === id) || (name && course.name === name));
    const merged = { ...match, ...incoming, id: match?.id ?? id, review: incoming.review === undefined ? match?.review ?? false : incoming.review };
    if (!merged.name || !merged.sessions) throw new Error('新课程需要 name 和 sessions。');
    const existingIndex = courses.findIndex((course) => course.id === merged.id || course.name === merged.name);
    if (existingIndex >= 0) courses[existingIndex] = merged;
    else courses.push(merged);
  }
  const deleted = new Set(Array.isArray(source.deleteCourseIds) ? source.deleteCourseIds.map(String) : []);
  const retained = courses.filter((course) => !deleted.has(String(course.id)));
  const overrides = new Map((replace ? [] : current.dateOverrides ?? []).map((item) => [item.date, item]));
  for (const [date, override] of overrides) {
    overrides.set(date, { ...override, sessions: override.sessions.filter((session) => !deleted.has(session.courseId)) });
  }
  if (Array.isArray(source.dateOverrides)) for (const raw of source.dateOverrides) {
    const item = record(raw);
    if (!item || typeof item.date !== 'string') throw new Error('调课更新需要 date。');
    overrides.set(item.date, item as unknown as NonNullable<TimetableImport['dateOverrides']>[number]);
  }
  if (Array.isArray(source.deleteOverrideDates)) for (const date of source.deleteOverrideDates) overrides.delete(String(date));
  return parseTimetableImport({
    version: 1,
    name: source.name ?? current.name,
    termStart: source.termStart === null ? undefined : source.termStart ?? current.termStart,
    termEnd: source.termEnd === null ? undefined : source.termEnd ?? current.termEnd,
    courses: retained,
    dateOverrides: [...overrides.values()],
  });
}

/** Explicit user choice overrides AI classification; weekly imports need a dated target. */
export function changeTimetableImportRole(value: unknown, role: 'primary' | 'temporary', date?: string): Record<string, unknown> {
  const source = record(value);
  if (!source) throw new Error('课表必须是 JSON 对象。');
  if (role === 'primary') return { ...source, scheduleRole: role, temporaryDate: undefined };
  if (Array.isArray(source.dateOverrides) && source.dateOverrides.length) return { ...source, scheduleRole: role };
  const target = validDate(date ?? source.temporaryDate, '调休日期');
  if (!target) throw new Error('请先选择调休日期，再切换为临时换课。');
  const imported = parseTimetableImport({ ...source, scheduleRole: 'primary' });
  const day = dateFromKey(target).getDay() || 7;
  const sessions = imported.courses.flatMap((course) => course.sessions.filter((session) => session.day === day).map(({ start, end, location, teacher }) => ({ courseId: course.id, start, end, location, teacher })));
  if (!sessions.length) throw new Error('导入课表在该星期没有课程，请在 JSON 中用 dateOverrides 明确填写调休安排。');
  return { ...source, scheduleRole: role, temporaryDate: target, dateOverrides: [{ date: target, sessions }] };
}

/** Applies a temporary class change without replacing the primary weekly timetable. */
export function applyTemporaryTimetableUpdate(value: unknown, current: TimetableImport | null): TimetableImport {
  if (!current) throw new Error('请先导入主课表，再添加临时换课。');
  const source = record(value);
  if (!source) throw new Error('临时换课必须是一个 JSON 对象。');
  const role = source.scheduleRole;
  if (role !== 'temporary') throw new Error('该导入内容没有标记为临时换课。');
  const temporaryDate = validDate(source.temporaryDate, 'temporaryDate');
  const rawOverrides = Array.isArray(source.dateOverrides) ? source.dateOverrides : [];
  if (!rawOverrides.length && !temporaryDate) throw new Error('临时换课需要指定日期和课程安排。');
  const overrides = rawOverrides.length ? rawOverrides : [{ date: temporaryDate, sessions: [] }];
  const merged = applyTimetableUpdate({
    version: 1,
    name: current.name,
    courses: current.courses,
    dateOverrides: overrides,
  }, current);
  return { ...merged, scheduleRole: 'primary' };
}

export function learningCatalogImportTemplate(): LearningCatalogImport {
  return {
    version: 1,
    subjects: [{
      id: 'physics',
      name: 'Physics',
      units: [{ name: 'Mechanics', subsections: [] }],
      materialProgress: { B: '1.2', N: 'P18' },
    }],
  };
}

export function parseLearningCatalogImport(value: unknown): LearningCatalogImport {
  const source = record(value);
  if (!source || !Array.isArray(source.subjects)) throw new Error('分类配置必须包含 subjects 数组。');
  if (source.subjects.length > 100) throw new Error('一次最多导入 100 个科目。');
  const materialCodes = new Set(LEARNING_MATERIALS.map((material) => material.code));
  const subjects = source.subjects.map((rawSubject, subjectIndex): LearningCatalogSubject => {
    const subject = record(rawSubject);
    if (!subject) throw new Error(`第 ${subjectIndex + 1} 个科目格式错误。`);
    const name = requiredText(subject.name, `第 ${subjectIndex + 1} 个科目名称`, 80);
    const requestedId = optionalText(subject.id, 80);
    const id = requestedId?.replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-|-$/gu, '') || makeCourseId(name, subjectIndex);
    const rawUnits = Array.isArray(subject.units) ? subject.units : [];
    const units = rawUnits.map((rawUnit, unitIndex): LearningCatalogUnit => {
      const unit = record(rawUnit);
      if (!unit) throw new Error(`${name} 第 ${unitIndex + 1} 个大单元格式错误。`);
      const unitName = requiredText(unit.name, `${name} 第 ${unitIndex + 1} 个大单元名称`, 120);
      const subsections = Array.isArray(unit.subsections)
        ? [...new Set(unit.subsections.map((item) => requiredText(item, `${unitName} 小单元`, 120)))]
        : [];
      const renameFrom = optionalText(unit.renameFrom, 120);
      const mergeFrom = Array.isArray(unit.mergeFrom)
        ? [...new Set(unit.mergeFrom.slice(0, 100).map((item) => requiredText(item, `${unitName} 合并来源`, 120)))].filter((name) => name.trim().toLocaleLowerCase() !== unitName.trim().toLocaleLowerCase())
        : [];
      return { name: unitName, subsections, ...(renameFrom ? { renameFrom } : {}), ...(mergeFrom.length ? { mergeFrom } : {}) };
    });
    const rawProgress = record(subject.materialProgress) ?? {};
    const materialProgress = Object.fromEntries(Object.entries(rawProgress).flatMap(([code, progress]) => materialCodes.has(code as LearningMaterialCode) && typeof progress === 'string' && progress.trim() ? [[code, progress.trim().slice(0, 200)]] : [])) as Partial<Record<LearningMaterialCode, string>>;
    return { id, name, units, materialProgress };
  });
  if (new Set(subjects.map((subject) => subject.id)).size !== subjects.length) throw new Error('科目 id 不能重复。');
  return { version: 1, subjects };
}

/** Merges a partial catalog import without removing existing subjects, units, subsections, or material positions. */
export function mergeLearningCatalog(
  existing: LearningCatalogSubject[],
  incoming: LearningCatalogSubject[],
): LearningCatalogSubject[] {
  const result = existing.map((subject) => ({
    ...subject,
    units: subject.units.map((unit) => ({ ...unit, subsections: [...unit.subsections] })),
    materialProgress: { ...subject.materialProgress },
  }));
  const normalize = (value: string) => value.trim().toLocaleLowerCase();
  for (const importedSubject of incoming) {
    const subjectIndex = result.findIndex((subject) => subject.id === importedSubject.id || normalize(subject.name) === normalize(importedSubject.name));
    if (subjectIndex < 0) {
      result.push({ ...importedSubject, units: importedSubject.units.map((unit) => ({ ...unit, subsections: [...unit.subsections] })), materialProgress: { ...importedSubject.materialProgress } });
      continue;
    }
    const current = result[subjectIndex];
    const units = current.units.map((unit) => ({ ...unit, subsections: [...unit.subsections] }));
    for (const importedUnit of importedSubject.units) {
      const sourceIndex = importedUnit.renameFrom ? units.findIndex((unit) => normalize(unit.name) === normalize(importedUnit.renameFrom!)) : -1;
      const targetIndex = units.findIndex((unit) => normalize(unit.name) === normalize(importedUnit.name));
      if (importedUnit.renameFrom && sourceIndex >= 0 && targetIndex >= 0 && sourceIndex !== targetIndex) {
        const source = units[sourceIndex];
        const target = units[targetIndex];
        const subsections = [...new Set([...target.subsections, ...source.subsections, ...importedUnit.subsections])];
        const mergeFrom = [...new Set([...(target.mergeFrom ?? []), target.renameFrom, ...(source.mergeFrom ?? []), source.renameFrom, source.name, importedUnit.renameFrom].filter((value): value is string => Boolean(value?.trim())).filter((value) => normalize(value) !== normalize(importedUnit.name)))];
        units[targetIndex] = { name: importedUnit.name, subsections, ...(mergeFrom.length ? { mergeFrom } : {}) };
        units.splice(sourceIndex, 1);
        continue;
      }
      const unitIndex = sourceIndex >= 0 ? sourceIndex : targetIndex;
      if (unitIndex < 0) {
        units.push({ name: importedUnit.name, subsections: [...importedUnit.subsections], ...(importedUnit.renameFrom ? { mergeFrom: [importedUnit.renameFrom] } : {}) });
        continue;
      }
      const seen = new Set(units[unitIndex].subsections.map(normalize));
      const subsections = [...units[unitIndex].subsections];
      for (const subsection of importedUnit.subsections) {
        const key = normalize(subsection);
        if (seen.has(key)) continue;
        seen.add(key);
        subsections.push(subsection);
      }
      units[unitIndex] = {
        ...units[unitIndex],
        ...(importedUnit.renameFrom ? { name: importedUnit.name } : {}),
        subsections,
        ...(importedUnit.renameFrom ? { mergeFrom: [...new Set([...(units[unitIndex].mergeFrom ?? []), units[unitIndex].renameFrom, importedUnit.renameFrom].filter((value): value is string => Boolean(value?.trim())).filter((value) => normalize(value) !== normalize(importedUnit.name)))] } : {}),
      };
      if (importedUnit.renameFrom) delete units[unitIndex].renameFrom;
    }
    result[subjectIndex] = {
      ...current,
      units,
      materialProgress: { ...current.materialProgress, ...importedSubject.materialProgress },
    };
  }
  return result;
}

/** Merges one catalog unit into another chosen survivor without losing Cue migration aliases. */
export function mergeLearningCatalogUnits(
  catalog: LearningCatalogSubject[],
  subjectId: string,
  sourceIndex: number,
  targetIndex: number,
): LearningCatalogSubject[] {
  return catalog.map((subject) => {
    if (subject.id !== subjectId) return subject;
    if (sourceIndex === targetIndex || !subject.units[sourceIndex] || !subject.units[targetIndex]) throw new Error('请选择两个不同且存在的大单元。');
    const source = subject.units[sourceIndex];
    const target = subject.units[targetIndex];
    const normalize = (value: string) => value.trim().toLocaleLowerCase();
    const subsections = [...new Set([...target.subsections, ...source.subsections])];
    const mergeFrom = [...new Set([...(target.mergeFrom ?? []), target.renameFrom, ...(source.mergeFrom ?? []), source.renameFrom, source.name].filter((value): value is string => Boolean(value?.trim())).filter((value) => normalize(value) !== normalize(target.name)))];
    const units = subject.units.flatMap((unit, index) => {
      if (index === sourceIndex) return [];
      if (index !== targetIndex) return [{ ...unit, subsections: [...unit.subsections] }];
      return [{ name: target.name, subsections, ...(mergeFrom.length ? { mergeFrom } : {}) }];
    });
    return { ...subject, units };
  });
}

/** Parses one learning unit per line. Legacy subsection syntax remains readable for old imports. */
export function parseLearningUnitOutline(value: string): LearningCatalogUnit[] {
  return value.split(/\r?\n/u).map((line) => line.trim()).filter(Boolean).map((line, index) => {
    const rename = line.match(/^(.+?)\s*(?:->|→)\s*(.+)$/u);
    if (rename) {
      const renameFrom = rename[1].trim().slice(0, 120);
      const name = rename[2].trim().slice(0, 120);
      if (!renameFrom || !name) throw new Error(`第 ${index + 1} 行的重命名格式应为“旧名称 -> 新名称”。`);
      return { name, subsections: [], renameFrom };
    }
    const separator = line.search(/[|｜:：]/u);
    const name = (separator < 0 ? line : line.slice(0, separator)).trim().slice(0, 120);
    if (!name) throw new Error(`第 ${index + 1} 行缺少大单元名称。`);
    const subsections = separator < 0 ? [] : [...new Set(line.slice(separator + 1).split(/[,，;；]/u).map((item) => item.trim().slice(0, 120)).filter(Boolean))];
    return { name, subsections };
  });
}

const SUBJECT_TOKEN_ALIASES: Record<string, string> = {
  math: 'mathematics', maths: 'mathematics', stats: 'statistics', comp: 'computer', cs: 'computerscience',
};
const SUBJECT_NOISE_TOKENS = new Set(['al', 'a', 'as', 'level', 'course', 'class', 'paper']);

function subjectKeywords(value: string): string[] {
  const tokens = value.normalize('NFKC').toLocaleLowerCase().match(/[a-z]+|\p{Script=Han}+|\d+/gu) ?? [];
  return [...new Set(tokens.map((token) => SUBJECT_TOKEN_ALIASES[token] ?? token).filter((token) => !SUBJECT_NOISE_TOKENS.has(token) && !/^\d+$/u.test(token)))];
}

/** Finds one unambiguous learning subject whose meaningful keywords occur in a timetable course name. */
export function matchLearningCatalogSubject(catalog: LearningCatalogSubject[], courseName: string): LearningCatalogSubject | undefined {
  const courseKeywords = new Set(subjectKeywords(courseName));
  if (!courseKeywords.size) return undefined;
  const matches = catalog.flatMap((subject) => {
    const keywords = subjectKeywords(subject.name);
    if (!keywords.length || !keywords.every((keyword) => courseKeywords.has(keyword))) return [];
    return [{ subject, score: keywords.length }];
  }).sort((left, right) => right.score - left.score);
  if (!matches.length || (matches[1] && matches[1].score === matches[0].score)) return undefined;
  return matches[0].subject;
}

/** Rewrites current subject references to catalog identities while leaving historical task titles intact. */
export function reconcileScheduleSubjects(state: ScheduleControlState): ScheduleControlState {
  if (!state.learningCatalog.length) return state;
  const cueSubjectById = new Map(state.cues.map((cue) => [cue.id, cue.subjectId]));
  const resolve = (name?: string, id?: string, cueIds?: string[]) => {
    if (cueIds && new Set(cueIds.map((cueId) => cueSubjectById.get(cueId)).filter(Boolean)).size > 1) return undefined;
    if (id) {
      const exact = state.learningCatalog.find((subject) => subject.id === id);
      if (exact) return exact;
    }
    return name ? matchLearningCatalogSubject(state.learningCatalog, name) : undefined;
  };
  const resolveUnit = (subject: LearningCatalogSubject | undefined, unit?: string) => {
    if (!subject || !unit) return unit;
    const normalized = unit.trim().toLocaleLowerCase();
    return subject.units.find((item) => [item.renameFrom, ...(item.mergeFrom ?? [])].some((alias) => alias?.trim().toLocaleLowerCase() === normalized))?.name ?? unit;
  };
  const reviewProgress: Record<string, ReviewProgress> = {};
  for (const progress of Object.values(state.reviewProgress)) {
    const subject = resolve(progress.subjectName, progress.subjectId);
    const normalized = subject ? { ...progress, subjectId: subject.id, subjectName: subject.name } : progress;
    const previous = reviewProgress[normalized.subjectId];
    if (!previous || normalized.updatedAt > previous.updatedAt) reviewProgress[normalized.subjectId] = normalized;
  }
  return {
    ...state,
    learningCatalog: state.learningCatalog.map((subject) => ({ ...subject, units: subject.units.map((unit) => ({ name: unit.name, subsections: [...unit.subsections] })) })),
    manualTasks: state.manualTasks.map((task) => { const subject = resolve(task.subject, task.subjectId); return subject ? { ...task, subjectId: subject.id, subject: subject.name, ...(task.scope ? { scope: { ...task.scope, ...(task.scope.unit ? { unit: resolveUnit(subject, task.scope.unit) } : {}) } } : {}) } : task; }),
    completions: Object.fromEntries(Object.entries(state.completions).map(([key, completion]) => { const subject = resolve(completion.subjectName, undefined, completion.cueIds ?? completion.scope?.cueIds); return [key, subject ? { ...completion, subjectName: subject.name, ...(completion.scope ? { scope: { ...completion.scope, ...(completion.scope.unit ? { unit: resolveUnit(subject, completion.scope.unit) } : {}) } } : {}) } : completion]; })),
    reviewProgress,
    cues: state.cues.map((cue) => { const subject = resolve(cue.subjectName, cue.subjectId); return subject ? { ...cue, subjectId: subject.id, subjectName: subject.name, unit: resolveUnit(subject, cue.unit) ?? cue.unit } : cue; }),
    cueCollectionUpdates: state.cueCollectionUpdates.map((update) => { const subject = resolve(update.subjectName, update.subjectId); return subject ? { ...update, subjectId: subject.id, subjectName: subject.name } : update; }),
    learningRecords: state.learningRecords.map((record) => {
      const subject = new Set(record.cues.map((cue) => cue.subjectName)).size > 1 ? undefined : resolve(record.subjectName);
      return {
        ...record,
        ...(subject ? { subjectName: subject.name, ...(record.scope?.unit ? { scope: { ...record.scope, unit: resolveUnit(subject, record.scope.unit) } } : {}) } : {}),
        cues: record.cues.map((cue) => { const cueSubject = resolve(cue.subjectName); return cueSubject ? { ...cue, subjectName: cueSubject.name, unit: resolveUnit(cueSubject, cue.unit) ?? cue.unit } : cue; }),
      };
    }),
    cueStudyDraft: undefined,
    cueStudyDrafts: Object.fromEntries(Object.values(allCueStudyDrafts(state)).map((draft) => {
      const subject = resolve(draft.task.subjectName, draft.task.subjectId, draft.cueIds);
      const normalized = { ...draft, task: { ...draft.task, ...(subject ? { subjectId: subject.id, subjectName: subject.name } : {}), ...(draft.task.scope?.unit ? { scope: { ...draft.task.scope, unit: resolveUnit(subject, draft.task.scope.unit) } } : {}) } };
      return [cueDraftKey(normalized), normalized];
    })),
  };
}

export function cueBulkImportTemplate(existingCueId?: string): CueBulkImport {
  return {
    version: 1,
    operations: [
      { action: 'create', unit: 'Kinematics', prompt: 'Acceleration', sourceKind: 'book', source: '教材完整书名及版本（请替换）', sourceLocation: '章节 / 页码 / 题号（请替换）', subtitle: 'Recall the precise physical definition and include the time relationship.', answer: 'Change in velocity per unit time.', type: 'definition', display: 'definition-card', markingPoints: ['change in velocity', 'per unit time'] },
      ...(existingCueId ? [{ action: 'update' as const, id: existingCueId, answer: 'Updated answer.', markingPoints: ['updated marking point'] }] : []),
    ],
  };
}

export function parseCueBulkImport(value: unknown): CueBulkImport {
  const source = record(value);
  if (!source || !Array.isArray(source.operations)) throw new Error('Cue 配置必须包含 operations 数组。');
  if (!source.operations.length) throw new Error('至少需要一条创建或修改操作。');
  if (source.operations.length > 200) throw new Error('一次最多处理 200 条 Cue。');
  const allowedTypes = new Set<CueType>(['general', 'definition', 'explain', 'state', 'calculate', 'formula', 'derivation', 'proof', 'compare', 'process', 'application', 'diagram', 'multiple-choice', 'knowledge-point', 'caution', 'condition-result']);
  const allowedDisplays = new Set<CueDisplayPreset>(['standard', 'headline', 'formula', 'steps', 'stepwise', 'comparison', 'scenario', 'definition-card', 'multiple-choice']);
  const operations = source.operations.map((rawOperation, index): CueBulkOperation => {
    const operation = record(rawOperation);
    if (!operation) throw new Error(`第 ${index + 1} 条 Cue 操作格式错误。`);
    if (operation.action !== 'create' && operation.action !== 'update') throw new Error(`第 ${index + 1} 条 Cue 必须写 action: "create" 或 "update"。`);
    if (operation.action === 'create') {
      const subjectName = optionalText(operation.subjectName, 80);
      const unit = requiredText(operation.unit, `第 ${index + 1} 条创建操作的大单元`, 120);
      const prompt = requiredText(operation.prompt, `第 ${index + 1} 条创建操作的题目`, 500);
      const subtitle = optionalText(operation.subtitle, 500);
      const type = typeof operation.type === 'string' && allowedTypes.has(operation.type as CueType) ? operation.type as CueType : 'general';
      const display = typeof operation.display === 'string' && allowedDisplays.has(operation.display as CueDisplayPreset) ? operation.display as CueDisplayPreset : 'standard';
      const answer = optionalText(operation.answer, 2000);
      const choices = Array.isArray(operation.choices) ? operation.choices.map((item) => requiredText(item, `第 ${index + 1} 条创建操作的选项`, 500)).slice(0, 6) : [];
      const correctChoice = Number.isInteger(operation.correctChoice) ? Number(operation.correctChoice) : undefined;
      if (type === 'multiple-choice' && (choices.length < 2 || correctChoice === undefined || correctChoice < 0 || correctChoice >= choices.length)) throw new Error(`第 ${index + 1} 条创建的选择题必须有 2–6 个选项和有效的 correctChoice（从 0 开始）。`);
      const markingPoints = Array.isArray(operation.markingPoints)
        ? operation.markingPoints.map((item) => requiredText(item, `第 ${index + 1} 条创建操作的 marking point`, 300)).slice(0, 12)
        : [];
      const examples = operation.examples !== undefined ? parseCueExamples(operation.examples) : undefined;
      return { ...parseCueSourceFields(operation), ...(operation.deepUnderstanding !== undefined ? {deepUnderstanding:parseCueDeepUnderstanding(operation.deepUnderstanding)} : {}), ...(examples !== undefined ? { examples } : {}), action: 'create', ...(subjectName ? { subjectName } : {}), unit, prompt, ...(subtitle ? { subtitle } : {}), ...(answer ? { answer } : {}), type, display, ...(choices.length ? { choices, correctChoice } : {}), markingPoints };
    }
    const update = operation;
    const id = requiredText(update.id, `第 ${index + 1} 条补充的 id`, 120);
    const subjectName = optionalText(update.subjectName, 80);
    const unit = optionalText(update.unit, 120);
    const subsection = Object.hasOwn(update, 'subsection')
      ? typeof update.subsection === 'string' ? update.subsection.trim().slice(0, 120) : (() => { throw new Error(`第 ${index + 1} 条补充的 subsection 必须是文字。`); })()
      : undefined;
    const prompt = optionalText(update.prompt, 500);
    const type = typeof update.type === 'string' && allowedTypes.has(update.type as CueType) ? update.type as CueType : undefined;
    const display = typeof update.display === 'string' && allowedDisplays.has(update.display as CueDisplayPreset) ? update.display as CueDisplayPreset : undefined;
    const subtitle = Object.hasOwn(update, 'subtitle')
      ? typeof update.subtitle === 'string' ? update.subtitle.trim().slice(0, 500) : (() => { throw new Error(`第 ${index + 1} 条补充的 subtitle 必须是文字。`); })()
      : undefined;
    const answer = Object.hasOwn(update, 'answer')
      ? typeof update.answer === 'string' ? update.answer.trim().slice(0, 2000) : (() => { throw new Error(`第 ${index + 1} 条补充的 answer 必须是文字。`); })()
      : undefined;
    const markingPoints = Array.isArray(update.markingPoints) ? update.markingPoints.map((item) => requiredText(item, `第 ${index + 1} 条补充的 marking point`, 300)).slice(0, 12) : undefined;
    const choices = Array.isArray(update.choices) ? update.choices.map((item) => requiredText(item, `第 ${index + 1} 条补充的选项`, 500)).slice(0, 6) : undefined;
    const correctChoice = Number.isInteger(update.correctChoice) ? Number(update.correctChoice) : undefined;
    if ((type === 'multiple-choice' || choices) && (!choices || choices.length < 2 || correctChoice === undefined || correctChoice < 0 || correctChoice >= choices.length)) throw new Error(`第 ${index + 1} 条选择题补充必须有 2–6 个选项和有效的 correctChoice。`);
    const examples = update.examples !== undefined ? parseCueExamples(update.examples) : undefined;
    const parsed: CueUpdateOperation = { ...parseCueSourceFields(update), ...(update.deepUnderstanding !== undefined ? {deepUnderstanding:parseCueDeepUnderstanding(update.deepUnderstanding)} : {}), ...(examples !== undefined ? { examples } : {}), action: 'update', id, ...(subjectName ? { subjectName } : {}), ...(unit ? { unit } : {}), ...(subsection !== undefined ? { subsection } : {}), ...(prompt ? { prompt } : {}), ...(subtitle !== undefined ? { subtitle } : {}), ...(answer !== undefined ? { answer } : {}), ...(type ? { type } : {}), ...(display ? { display } : {}), ...(choices ? { choices, correctChoice } : {}), ...(markingPoints ? { markingPoints } : {}) };
    if (Object.keys(parsed).length === 2) throw new Error(`第 ${index + 1} 条修改操作没有要修改的字段。`);
    return parsed;
  });
  const updatedIds = operations.flatMap((operation) => operation.action === 'update' ? [operation.id] : []);
  if (new Set(updatedIds).size !== updatedIds.length) throw new Error('同一个 Cue id 不能在一次导入中重复修改。');
  return { version: 1, operations };
}

export function applyCueUnitMappings(operations: CueBulkOperation[], mappings: Record<string, string>): CueBulkOperation[] {
  return operations.map((operation) => !operation.unit ? operation : {
    ...operation,
    unit: mappings[operation.unit]?.trim() || operation.unit,
  });
}

export const CUE_MAX_REVIEW_DAYS = 180;
export const CUE_WEAK_REVIEW_INTERVALS = { unclear: 1, partial: 3 } as const;

export function cueReviewLevel(cue: StudyCue) {
  if (isCueSuspended(cue)) return '免复习';
  if (!cue.lastReviewedAt) return '待初学';
  if (cueChangedSinceReview(cue)) return '待重新确认';
  if (cue.status === 'unclear') return '重学';
  if (cue.status !== 'stable' || cue.intervalDays < 7) return '巩固';
  if ((cue.masteredIntervalDays && cue.masterySignature === cueContentSignature(cue)) || cue.intervalDays >= 30 || (cue.fsrsStability ?? 0) >= 30) return '熟练';
  return '稳定';
}

const CUE_REVIEW_INTERVALS = [3, 7, 14, 30, 60, 90, 120, CUE_MAX_REVIEW_DAYS];

function nextCueInterval(previous: number): number {
  return CUE_REVIEW_INTERVALS.find((interval) => interval > previous) ?? CUE_MAX_REVIEW_DAYS;
}

export function normalizeCueMetadata(cue: StudyCue, defaultUpdatedAt: string): StudyCue {
  const version = Number.isInteger(cue.version) && Number(cue.version) >= 1 ? Number(cue.version) : 1;
  const updatedAt = typeof cue.updatedAt === 'string' && !Number.isNaN(Date.parse(cue.updatedAt)) ? cue.updatedAt : defaultUpdatedAt;
  const ceiling = cue.lastReviewedAt && Number.isFinite(Date.parse(cue.lastReviewedAt)) ? addCalendarDays(dateKey(new Date(cue.lastReviewedAt)), CUE_MAX_REVIEW_DAYS) : undefined;
  return { ...cue, ...(cue.deepUnderstanding !== undefined ? {deepUnderstanding:parseCueDeepUnderstanding(cue.deepUnderstanding)} : {}), version, updatedAt, ...(ceiling && cue.nextReviewDate && cue.nextReviewDate > ceiling ? { nextReviewDate: ceiling, intervalDays: Math.min(CUE_MAX_REVIEW_DAYS, cue.intervalDays) } : {}) };
}

export type CueActivityTag = 'new' | 'updated' | 'due' | 'focus' | 'building' | 'streak' | 'reviewed';

export type CueStatusFilter = 'all' | 'unreviewed' | 'due' | 'weak' | 'unstable' | 'repeated-weak' | 'recovering' | LearningStatus;

function cueChangedSinceReview(cue: StudyCue): boolean {
  return Boolean(cue.lastReviewedAt && Date.parse(cue.updatedAt) > Date.parse(cue.lastReviewedAt));
}

export function cueMatchesStatusFilter(cue: StudyCue, filter: CueStatusFilter, today: string, reviews: CueReview[] = []): boolean {
  if (filter === 'all') return true;
  if (filter === 'unreviewed') return !cue.lastReviewedAt && !isCueSuspended(cue);
  if (filter === 'due') return !isCueSuspended(cue) && !isCueSnoozed(cue, today) && !isCueSkippedToday(cue, today) && (cueChangedSinceReview(cue) || (!cue.lastReviewedAt || dateKey(new Date(cue.lastReviewedAt)) < today)
    && (!cue.nextReviewDate || cue.nextReviewDate <= today || Boolean(cue.lastReviewedAt && addCalendarDays(dateKey(new Date(cue.lastReviewedAt)), CUE_MAX_REVIEW_DAYS) <= today)));
  if (filter === 'weak') return cue.status === 'partial' || cue.status === 'unclear';
  if (filter === 'unstable' || filter === 'repeated-weak' || filter === 'recovering') {
    const history = reviews.filter((review) => review.cueId === cue.id)
      .toSorted((left, right) => left.reviewedAt.localeCompare(right.reviewedAt));
    if (filter === 'repeated-weak') return history.slice(-5).filter((review) => review.status !== 'stable').length >= 2;
    const recovering = cueIsRecovering(cue, history);
    return filter === 'recovering' ? recovering : cue.status === 'partial' || cue.status === 'unclear' || recovering;
  }
  return cue.status === filter;
}

export function cueActivityTag(cue: StudyCue, today: string): CueActivityTag {
  if (!cue.lastReviewedAt) return 'new';
  if (Date.parse(cue.updatedAt) > Date.parse(cue.lastReviewedAt)) return 'updated';
  if (cue.nextReviewDate && cue.nextReviewDate <= today) return 'due';
  if (cue.status === 'unclear') return 'focus';
  if (cue.status === 'partial') return 'building';
  if (cue.status === 'stable' && cue.streak >= 2) return 'streak';
  return 'reviewed';
}

function cueUpdateChanges(cue: StudyCue, update: Omit<CueUpdateOperation, 'action' | 'id'>): boolean {
  return Object.entries(update).some(([key, value]) => {
    const current = cue[key as keyof StudyCue];
    return value && typeof value === 'object' ? JSON.stringify(value) !== JSON.stringify(current) : value !== current;
  });
}

export function applyCueBulkOperations(
  cues: StudyCue[],
  operations: CueBulkOperation[],
  createCue: (operation: CueCreateOperation) => StudyCue,
  updatedAt: string,
): StudyCue[] {
  const updates = operations.filter((operation): operation is CueUpdateOperation => operation.action === 'update');
  const byId = new Map(updates.map((update) => [update.id, Object.fromEntries(Object.entries(update).filter(([key]) => key !== 'action' && key !== 'id')) as Omit<CueUpdateOperation, 'action' | 'id'>]));
  const created = operations.filter((operation): operation is CueCreateOperation => operation.action === 'create').map(createCue);
  return cues.map((cue) => {
    const update = byId.get(cue.id);
    if (!update || !cueUpdateChanges(cue, update)) return cue;
    return { ...cue, ...update, id: cue.id, version: Math.max(1, Math.floor(cue.version ?? 1)) + 1, updatedAt };
  }).concat(created);
}

export function updateSubjectMaterialProgress(
  subjects: LearningCatalogSubject[],
  subjectName: string,
  materials: LearningMaterialProgress[],
): LearningCatalogSubject[] {
  const normalized = subjectName.trim().toLocaleLowerCase();
  if (!normalized || !materials.some((material) => material.progress?.trim())) return subjects;
  return subjects.map((subject) => subject.name.trim().toLocaleLowerCase() !== normalized ? subject : {
    ...subject,
    materialProgress: {
      ...subject.materialProgress,
      ...Object.fromEntries(materials.flatMap((material) => material.progress?.trim() ? [[material.code, material.progress.trim().slice(0, 200)]] : [])),
    },
  });
}

export function dateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function dateFromKey(key: string): Date {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day, 12);
}

export function addCalendarDays(key: string, days: number): string {
  const date = dateFromKey(key);
  date.setDate(date.getDate() + days);
  return dateKey(date);
}

const IELTS_WEEK_PRESET_IDS = [
  'ielts-listening',
  'ielts-reading',
  'ielts-writing-draft',
  'ielts-speaking',
  'ielts-weekly-review',
] as const;

/** Creates one IELTS module per weekday instead of placing the whole week on Monday. */
export function createIeltsWeekTasks(weekStart: string): ManualLearningTask[] {
  return IELTS_WEEK_PRESET_IDS.flatMap((presetId, index) => {
    const preset = LEARNING_TASK_PRESETS.find((item) => item.id === presetId);
    if (!preset) return [];
    return [{
      id: `ielts:${weekStart}:${presetId}`,
      title: preset.title,
      type: preset.type,
      date: addCalendarDays(weekStart, index),
      durationMinutes: preset.durationMinutes,
      subject: 'IELTS',
      presetId,
      note: preset.note,
      guide: preset.guide,
    } satisfies ManualLearningTask];
  });
}

/** Repairs IELTS weeks created by older clients that assigned every module to Monday. */
export function migrateIeltsWeekTaskDates(tasks: ManualLearningTask[]): ManualLearningTask[] {
  return tasks.map((task) => {
    const match = /^ielts:(\d{4}-\d{2}-\d{2}):(ielts-[a-z-]+)$/u.exec(task.id);
    if (!match || task.date !== match[1]) return task;
    const offset = IELTS_WEEK_PRESET_IDS.indexOf(match[2] as typeof IELTS_WEEK_PRESET_IDS[number]);
    return offset > 0 ? { ...task, date: addCalendarDays(match[1], offset) } : task;
  });
}

export function rescheduleManualTask(tasks: ManualLearningTask[], taskId: string, targetDate: string): ManualLearningTask[] {
  return tasks.map((task) => task.id === taskId ? { ...task, date: targetDate, start: undefined } : task);
}

/** Cancels the visible task and every source/checklist key folded into it. */
export function cancelLearningTask(
  state: ScheduleControlState,
  task: LearningTask,
  cancelledAt = new Date().toISOString(),
): ScheduleControlState {
  const taskKeys = [...new Set([task.key, ...(task.mergedTaskKeys ?? [])])];
  return {
    ...state,
    cancellations: {
      ...state.cancellations,
      ...Object.fromEntries(taskKeys.map((key) => [key, { cancelledAt, reason: 'cancelled' as const }])),
    },
  };
}

/** Moves either a stored task or a generated task while preserving its learning context. */
export function postponeLearningTask(
  state: ScheduleControlState,
  task: LearningTask,
  targetDate: string,
  postponedAt = new Date().toISOString(),
): ScheduleControlState {
  if (task.manual && !task.mergedTaskKeys?.length) {
    return {
      ...state,
      manualTasks: state.manualTasks.map((item) => item.id === task.key ? {
        ...item,
        date: targetDate,
        start: undefined,
        ...(task.overdue ? { overdueSince: item.overdueSince ?? task.date } : {}),
      } : item),
    };
  }
  const id = `postponed:${task.key}`;
  const copy: ManualLearningTask = {
    id,
    title: task.title,
    type: task.type,
    date: targetDate,
    durationMinutes: task.durationMinutes,
    ...(task.subjectId ? { subjectId: task.subjectId } : {}),
    ...(task.subjectName ? { subject: task.subjectName } : {}),
    ...(task.detail ? { note: task.detail } : {}),
    ...(task.scope ? { scope: task.scope } : {}),
    ...(task.materials ? { materials: task.materials } : {}),
    ...(task.guide ? { guide: task.guide } : {}),
    sourceTaskKey: task.key,
    ...(task.overdue ? { overdueSince: task.date } : {}),
  };
  return {
    ...state,
    manualTasks: [...state.manualTasks.filter((item) => item.id !== id), copy],
    cancellations: {
      ...state.cancellations,
      ...Object.fromEntries([...new Set([task.key, ...(task.mergedTaskKeys ?? [])])].map((key) => [key, { cancelledAt: postponedAt, reason: 'postponed' as const, mergedInto: id }])),
    },
  };
}

function manualTaskMergeKey(task: ManualLearningTask): string {
  return JSON.stringify([
    task.presetId ?? '',
    task.type,
    task.title.trim().replace(/\s+/gu, ' ').toLocaleLowerCase(),
    task.subject?.trim().replace(/\s+/gu, ' ').toLocaleLowerCase() ?? '',
    task.scope?.unit?.trim().replace(/\s+/gu, ' ').toLocaleLowerCase() ?? '',
    task.scope?.subsection?.trim().replace(/\s+/gu, ' ').toLocaleLowerCase() ?? '',
  ]);
}

/** Rolls unfinished overdue work into today and merges equivalent due tasks. */
export function rollOverManualTasks(
  state: ScheduleControlState,
  today: string,
  rolledAt = new Date().toISOString(),
): ScheduleControlState {
  const dueGroups = new Map<string, ManualLearningTask[]>();
  for (const task of state.manualTasks) {
    if (task.date > today || state.completions[task.id] || state.cancellations[task.id]) continue;
    const key = manualTaskMergeKey(task);
    dueGroups.set(key, [...(dueGroups.get(key) ?? []), task]);
  }

  const updatedDates = new Map<string, ManualLearningTask>();
  const cancellations = { ...state.cancellations };
  let changed = false;
  for (const tasks of dueGroups.values()) {
    const survivor = tasks.find((task) => task.date === today) ?? tasks[0];
    const overdueSince = tasks.map((task) => task.overdueSince ?? task.date).filter((date) => date < today).sort()[0];
    if (survivor.date < today || overdueSince) {
      updatedDates.set(survivor.id, { ...survivor, date: today, start: survivor.date < today ? undefined : survivor.start, ...(overdueSince ? { overdueSince } : {}) });
      changed = true;
    }
    for (const duplicate of tasks) {
      if (duplicate.id === survivor.id) continue;
      cancellations[duplicate.id] = { cancelledAt: rolledAt, reason: 'merged', mergedInto: survivor.id };
      changed = true;
    }
  }

  if (!changed) return state;
  return {
    ...state,
    manualTasks: state.manualTasks.map((task) => updatedDates.get(task.id) ?? task),
    cancellations,
  };
}

export function isoDay(date: Date): number {
  return date.getDay() === 0 ? 7 : date.getDay();
}

export function mondayOf(date: Date): Date {
  const result = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
  result.setDate(result.getDate() - (isoDay(result) - 1));
  return result;
}

export function weekDates(date: Date): Date[] {
  const monday = mondayOf(date);
  return Array.from({ length: 7 }, (_, index) => {
    const result = new Date(monday);
    result.setDate(monday.getDate() + index);
    return result;
  });
}

export function termWeek(timetable: TimetableImport, date: Date): number | null {
  if (!timetable.termStart) return null;
  const start = mondayOf(dateFromKey(timetable.termStart));
  const target = mondayOf(date);
  const startUtc = Date.UTC(start.getFullYear(), start.getMonth(), start.getDate());
  const targetUtc = Date.UTC(target.getFullYear(), target.getMonth(), target.getDate());
  return Math.floor((targetUtc - startUtc) / 604_800_000) + 1;
}

export function sessionOccurs(timetable: TimetableImport, session: CourseSession, date: Date): boolean {
  const key = dateKey(date);
  if (timetable.termStart && key < timetable.termStart) return false;
  if (timetable.termEnd && key > timetable.termEnd) return false;
  if (session.day !== isoDay(date)) return false;
  if (!session.weeks?.length) return true;
  const week = termWeek(timetable, date);
  return week === null || session.weeks.includes(week);
}

export function sessionsForDate(timetable: TimetableImport | null, date: Date): Array<CourseSession & { course: ScheduleCourse }> {
  if (!timetable) return [];
  const override = timetable.dateOverrides?.find((item) => item.date === dateKey(date));
  if (override) return override.sessions.flatMap((session) => {
    const course = timetable.courses.find((item) => item.id === session.courseId);
    return course ? [{ ...session, day: isoDay(date), course }] : [];
  }).sort((a, b) => a.start.localeCompare(b.start));
  return timetable.courses
    .flatMap((course) => course.sessions.filter((session) => sessionOccurs(timetable, session, date)).map((session) => ({ ...session, course })))
    .sort((a, b) => a.start.localeCompare(b.start));
}

function reviewDetail(type: 'daily' | 'interval' | 'weekly'): string {
  if (type === 'weekly') return '只验证本周 Cue、△ / ○、重复错误和精选 Problematic Questions；稳定的 √ 不需要全部重做。';
  if (type === 'interval') return '先闭卷检索，再用笔记、教材或代表题核对；根据证据更新 Cue 与易错点。';
  return '闭卷回忆 Cue → 对照笔记或教材 → 按需做 1–2 道代表题 → 用 √ / △ / ○ 记录状态。';
}

const CUE_REVIEW_TARGET = 15;
const CUE_REVIEW_MAX = 20;
const LIGHT_DAY_CUE_BATCH_LIMIT = 2;
const HEAVY_DAY_CUE_BATCH_LIMIT = 1;
const HEAVY_DAY_SESSION_COUNT = 4;

/** Keeps normal units whole, combines small units, and splits units that are too large for one review. */
export function buildCueReviewBatches(cues: StudyCue[]): StudyCue[][] {
  const cueOrder = new Map(cues.map((cue, index) => [cue.id, index]));
  const units = new Map<string, StudyCue[]>();
  for (const cue of cues) units.set(cue.unit || '未分单元', [...(units.get(cue.unit || '未分单元') ?? []), cue]);

  const batches: StudyCue[][] = [];
  const wholeUnits: StudyCue[][] = [];
  for (const unitCues of units.values()) {
    if (unitCues.length <= CUE_REVIEW_MAX) {
      wholeUnits.push(unitCues);
      continue;
    }
    const batchCount = Math.ceil(unitCues.length / CUE_REVIEW_MAX);
    const baseSize = Math.floor(unitCues.length / batchCount);
    let cursor = 0;
    for (let index = 0; index < batchCount; index += 1) {
      const size = baseSize + (index < unitCues.length % batchCount ? 1 : 0);
      batches.push(unitCues.slice(cursor, cursor + size));
      cursor += size;
    }
  }

  const bins: StudyCue[][] = [];
  for (const unitCues of wholeUnits.toSorted((left, right) => right.length - left.length)) {
    const candidates = bins
      .map((batch, index) => ({ index, size: batch.length + unitCues.length }))
      .filter((candidate) => candidate.size <= CUE_REVIEW_MAX)
      .toSorted((left, right) => Math.abs(CUE_REVIEW_TARGET - left.size) - Math.abs(CUE_REVIEW_TARGET - right.size));
    if (candidates[0]) bins[candidates[0].index].push(...unitCues);
    else bins.push([...unitCues]);
  }
  batches.push(...bins);
  return batches.toSorted((left, right) => (cueOrder.get(left[0].id) ?? 0) - (cueOrder.get(right[0].id) ?? 0));
}

type CueReviewSource = 'regular' | 'weak' | 'today';

function cueReviewSource(cue: StudyCue, date: string): CueReviewSource | null {
  if (isCueMasteryPaused(cue, date) || !cueMatchesStatusFilter(cue, 'due', date)) return null;
  if (cueChangedSinceReview(cue)) return 'regular';
  if (!cue.lastReviewedAt && dateKey(new Date(cue.createdAt)) === date) return 'today';
  return cue.status === 'partial' || cue.status === 'unclear' ? 'weak' : 'regular';
}

function cueNeedsReview(cue: StudyCue, date: string): boolean {
  return cueReviewSource(cue, date) !== null;
}

function cueIsRecovering(cue: StudyCue, orderedHistory: CueReview[]): boolean {
  const latest = orderedHistory.at(-1);
  return cue.status === 'stable' && latest !== undefined
    && weightedWeakRisk(orderedHistory, dateKey(new Date(latest.reviewedAt))) >= 0.5;
}

export const CUE_REVIEW_PRIORITY_LABELS = ['优先', '巩固', '维持'] as const;

export function cueReviewPriority(cue: StudyCue, reviews: CueReview[]) {
  const recent = recentCueReviewDays(reviews).slice(0, 5);
  const misses = recent.filter((review) => review.status !== 'stable').length;
  const changed = cueChangedSinceReview(cue);
  const fresh = !cue.lastReviewedAt && !cue.status;
  const tested = cue.examStatus === 'tested';
  const important = cue.reviewImportant === true;
  const stable = cue.status === 'stable' && !changed && misses === 0;
  const reason = important ? '已标为重点' : cue.status === 'unclear' ? '上次没想起'
    : misses >= 2 ? `近 ${recent.length} 次有 ${misses} 次不稳`
    : tested && !stable ? '有考查记录'
    : changed ? '内容已修改'
    : cue.status === 'partial' ? '上次只想起一部分'
    : fresh ? '首次复习'
    : !stable ? '近期仍需巩固'
    : tested ? '有考查记录，已稳定'
    : '近期回忆稳定';
  const priority = important || cue.status === 'unclear' || misses >= 2 || (tested && !stable) ? 0 : stable ? 2 : 1;
  const score = Number(important) * 12 + Number(tested) * 4 + misses * 3 + Number(cue.status === 'unclear') * 5
    + Number(changed) * 3 + Number(cue.status === 'partial') * 2 + Number(fresh);
  return { priority, score, reason };
}

export function prioritizeCueReviews(cues: StudyCue[], reviews: CueReview[]) {
  const history = new Map<string, CueReview[]>();
  const byId = new Map(cues.map((cue) => [cue.id, cue]));
  for (const review of reviews) {
    if (!byId.has(review.cueId)) continue;
    const entries = history.get(review.cueId);
    if (entries) entries.push(review);
    else history.set(review.cueId, [review]);
  }
  return [...byId.values()].map((cue) => {
    const { priority, score, reason } = cueReviewPriority(cue, history.get(cue.id) ?? []);
    return { cue, priority, score, reason, dueDate: cue.nextReviewDate ?? cue.createdAt.slice(0, 10) };
  }).sort((a, b) => a.priority - b.priority || b.score - a.score || a.dueDate.localeCompare(b.dueDate) || a.cue.id.localeCompare(b.cue.id));
}

function dailyCueReviewBatchLimit(state: ScheduleControlState, date: Date, protectQuestionDeadline = false): number {
  const hardLimit = state.settings.mode === 'term' && state.timetable && sessionsForDate(state.timetable, date).length >= HEAVY_DAY_SESSION_COUNT ? HEAVY_DAY_CUE_BATCH_LIMIT : LIGHT_DAY_CUE_BATCH_LIMIT;
  const advice = state.dailyLearningAdvice;
  // AI can reduce today's workload only inside the existing capacity ceiling.
  // Overdue content remains visible and cannot be hidden by a stale suggestion.
  const urgent = state.cues.some((cue) => cue.lastReviewedAt && addCalendarDays(dateKey(new Date(cue.lastReviewedAt)), CUE_MAX_REVIEW_DAYS) <= dateKey(date));
  return !urgent && !protectQuestionDeadline && advice?.date === dateKey(date) && Number.isInteger(advice.batchLimit) ? Math.max(1, Math.min(hardLimit, advice.batchLimit)) : hardLimit;
}

function courseReviewTasks(state: ScheduleControlState, date: Date): LearningTask[] {
  if (state.settings.mode !== 'term' || !state.settings.postClassTasksEnabled || !state.timetable) return [];
  const key = dateKey(date);
  const courses = new Map<string, { course: ScheduleCourse; end: string }>();
  for (const session of sessionsForDate(state.timetable, date)) {
    if (!session.course.review) continue;
    const previous = courses.get(session.course.id);
    if (!previous || session.end > previous.end) courses.set(session.course.id, { course: session.course, end: session.end });
  }
  return [...courses.values()].flatMap(({ course, end }) => {
    const catalogSubject = matchLearningCatalogSubject(state.learningCatalog, `${course.name} ${course.shortName ?? ''}`);
    const progress = state.reviewProgress[catalogSubject?.id ?? course.id];
    const failedToday = progress?.lastStatus === 'unclear' && dateKey(new Date(progress.updatedAt)) === key;
    if (failedToday) return [];
    const subjectId = catalogSubject?.id ?? course.id;
    const subjectName = catalogSubject?.name ?? course.name;
    const cueIds = state.cues.filter((cue) => cue.subjectId === subjectId && cueNeedsReview(cue, key)).map((cue) => cue.id);
    const steps = [
      {
        key: `post-class-notes:${key}:${course.id}`,
        type: 'completeness-audit' as const,
        title: `补全并上传 ${course.shortName ?? course.name} 课堂笔记`,
        detail: '补齐课堂留下的空白；对照课堂平台、PPT 或教材检查缺口，并上传或更新笔记。',
      },
      {
        key: `post-class-cues:${key}:${course.id}`,
        type: 'study' as const,
        title: '阅读笔记并生成 / 修订 Cue',
        detail: '把本节需要主动检索的定义、公式、解释链和易错点写成清晰 Cue。',
      },
      {
        key: `post-class-recall:${key}:${course.id}`,
        type: 'cue-review' as const,
        title: `复习 ${course.shortName ?? course.name} Cue`,
        detail: '闭卷完成今天选中的 Cue 复习单；同一条 Cue 只出现一次。',
      },
    ];
    return [{
      key: `course-review:${key}:${course.id}`,
      title: `课后复习单 · ${course.shortName ?? course.name}`,
      detail: '按课堂笔记 → 生成 / 修订 Cue → Cue 闭卷复习完成本节课闭环。',
      type: 'course-review',
      date: key,
      start: end,
      durationMinutes: 35,
      subjectId,
      subjectName,
      guide: { tab: 'learn', subTab: 'cornell' },
      ...(cueIds.length ? { cueIds, scope: { cueIds } } : {}),
      mergedTaskKeys: steps.map((step) => step.key),
      mergedTasks: steps,
    } satisfies LearningTask];
  });
}

function intervalReviewTasks(state: ScheduleControlState, date: Date): LearningTask[] {
  const key = dateKey(date);
  return Object.values(state.reviewProgress).flatMap((progress) => {
    if (progress.nextReviewDate > key || dateKey(new Date(progress.updatedAt)) >= key) return [];
    const taskKey = `interval-review:${progress.nextReviewDate}:${progress.subjectId}`;
    if (state.completions[taskKey]) return [];
    // Once a subject has Cue-level scheduling, the older subject-level progress
    // record is only metadata. Emitting both would count the same review twice.
    if (state.cues.some((cue) => cue.subjectId === progress.subjectId)) return [];
    return [{
      key: taskKey,
      title: `${progress.subjectName} · 间隔复习`,
      detail: `复习：${progress.lastStudiedContent || progress.subjectName}`,
      type: 'interval-review' as const,
      date: key,
      durationMinutes: 25,
      subjectId: progress.subjectId,
      subjectName: progress.subjectName,
      overdue: progress.nextReviewDate < key,
    }];
  });
}

function weeklyReviewTasks(state: ScheduleControlState, date: Date): LearningTask[] {
  if (state.settings.mode !== 'term' || !state.timetable || isoDay(date) !== state.settings.weekendReviewDay) return [];
  const key = dateKey(date);
  const courses = new Map<string, ScheduleCourse>();
  for (const day of weekDates(date)) {
    for (const session of sessionsForDate(state.timetable, day)) if (session.course.review) courses.set(session.course.id, session.course);
  }
  return [...courses.values()].map((course) => {
    const catalogSubject = matchLearningCatalogSubject(state.learningCatalog, `${course.name} ${course.shortName ?? ''}`);
    return {
      key: `weekly-review:${key}:${course.id}`,
      title: `本周集中复习 · ${course.shortName ?? course.name}`,
      detail: reviewDetail('weekly'),
      type: 'weekly-review' as const,
      date: key,
      durationMinutes: 35,
      subjectId: catalogSubject?.id ?? course.id,
      subjectName: catalogSubject?.name ?? course.name,
    };
  });
}

function cueReviewTasks(state: ScheduleControlState, date: Date): LearningTask[] {
  const key = dateKey(date);
  const ranked = prioritizeCueReviews(state.cues.filter((cue) => cueNeedsReview(cue, key)), state.cueReviews);
  const order = new Map(ranked.map(({ cue, priority }, index) => [cue.id, { index, priority }]));
  const due = ranked.map(({ cue }) => cue);
  const groups = new Map<string, StudyCue[]>();
  for (const cue of due) {
    groups.set(cue.subjectId, [...(groups.get(cue.subjectId) ?? []), cue]);
  }
  const candidates = [...groups.values()].flatMap((subjectCues) => buildCueReviewBatches(subjectCues).map((cues, batchIndex) => ({ cues, batchIndex })));
  const batchLimit = dailyCueReviewBatchLimit(state, date);
  const capacityNote = batchLimit === HEAVY_DAY_CUE_BATCH_LIMIT
    ? '今天课程较多，只安排 1 个 Cue 复习批次；其余 Cue 自动留在队列。'
    : `今天最多安排 ${batchLimit} 个 Cue 复习批次；其余 Cue 自动留在队列。`;
  return candidates
    .map(({ cues, batchIndex }) => ({ cues: cues.toSorted((a, b) => order.get(a.id)!.index - order.get(b.id)!.index), batchIndex }))
    .toSorted((left, right) => order.get(left.cues[0].id)!.index - order.get(right.cues[0].id)!.index)
    .map(({ cues, batchIndex }) => {
      const cueIds = cues.map((cue) => cue.id);
      const unitNames = [...new Set(cues.map((cue) => cue.unit || '未分单元'))];
      const sameScope = unitNames.length === 1;
      const batchSuffix = batchIndex ? `:batch-${batchIndex + 1}` : '';
      // A completed task for the previous content must not hide today's revised deck.
      const latestContentUpdate = cues.filter(cueChangedSinceReview).map(cue => cue.updatedAt).toSorted().at(-1);
      const revisionSuffix = latestContentUpdate ? `:updated-${encodeURIComponent(latestContentUpdate)}` : '';
      const reviewMode = sameScope ? `单元复习 · ${unitNames[0]}` : `组合复习 · ${unitNames.join(' + ')}`;
      const sourceCounts = cues.reduce<Record<CueReviewSource, number>>((counts, cue) => {
        const source = cueReviewSource(cue, key);
        if (source) counts[source] += 1;
        return counts;
      }, { regular: 0, weak: 0, today: 0 });
      const sourceSummary = `本批来源：${[
        sourceCounts.regular ? `常规到期 ${sourceCounts.regular}` : '',
        sourceCounts.weak ? `黄色 / 红色 ${sourceCounts.weak}` : '',
        sourceCounts.today ? `今日新增 ${sourceCounts.today}` : '',
      ].filter(Boolean).join(' · ')}`;
      return {
        key: `cue-review:${key}:${cues[0].subjectId}${revisionSuffix}${batchSuffix}`,
        title: `${cues[0].subjectName} · ${reviewMode} · ${cues.length} 条 Cue`,
        detail: `${sourceSummary}。${sameScope ? '保持单元上下文' : '按数量合并较小单元'}，闭卷完成且不重复；结束后修订不准确、过时或反复为 △ / ○ 的旧 Cue。${capacityNote}`,
        type: 'cue-review' as const,
        reviewPriority: order.get(cues[0].id)!.priority,
        date: key,
        durationMinutes: Math.min(60, Math.max(20, cues.length * 4)),
        subjectId: cues[0].subjectId,
        subjectName: cues[0].subjectName,
        cueIds,
        scope: { ...(sameScope && cues[0].unit ? { unit: cues[0].unit } : {}), cueIds },
        guide: { tab: 'learn' as const, subTab: 'review' },
        overdue: cues.some((cue) => Boolean(cue.nextReviewDate && cue.nextReviewDate < key)),
      };
    });
}

function cueCollectionMaintenanceTasks(state: ScheduleControlState, date: Date): LearningTask[] {
  if (!state.settings.cueCollectionReminderEnabled || !state.cues.length) return [];
  const key = dateKey(date);
  const subjects = new Map<string, StudyCue[]>();
  for (const cue of state.cues) subjects.set(cue.subjectId, [...(subjects.get(cue.subjectId) ?? []), cue]);
  const due = [...subjects.entries()].flatMap(([subjectId, cues]) => {
    const latest = state.cueCollectionUpdates
      .filter((update) => update.subjectId === subjectId && isRecordedCueCollectionBatch(update))
      .toSorted((left, right) => right.updatedAt.localeCompare(left.updatedAt))[0];
    const firstCueDate = cues.map((cue) => cue.createdAt).toSorted()[0];
    const nextReminderDate = nextCueCollectionReminderDate(latest?.updatedAt ?? firstCueDate, state.settings.cueCollectionReminderDays);
    if (nextReminderDate > key) return [];
    return [{
      subjectId,
      subjectName: cues[0].subjectName,
      nextReminderDate,
      lastUpdatedAt: latest?.updatedAt,
    }];
  });
  if (!due.length) return [];
  const earliest = due.map((item) => item.nextReminderDate).toSorted()[0];
  return [{
    key: `cue-maintenance:${earliest}:${due.map((item) => item.subjectId).toSorted().join(',')}`,
    title: `整批检查 Cue 更新 · ${due.length} 科`,
    detail: `到期科目：${due.map((item) => `${item.subjectName}（${item.lastUpdatedAt ? `上次整批更新 ${dateKey(new Date(item.lastUpdatedAt))}` : '尚未记录整批更新'}）`).join('；')}。把该科全部 Cue 与最新笔记交给 AI，导回新增 / 修改结果；一次实际新增或修改至少 5 条时自动记录，也可在导入时手动标记。`,
    type: 'completeness-audit',
    date: key,
    durationMinutes: 20,
    overdue: earliest < key,
    guide: { tab: 'learn', subTab: 'cornell' },
  }];
}

/** Recalculates due dates when the user changes the reminder interval. */
export function nextCueCollectionReminderDate(updatedAt: string, intervalDays: number): string {
  return addCalendarDays(dateKey(new Date(updatedAt)), Math.max(1, Math.min(365, Math.trunc(intervalDays) || 30)));
}

export function toggleCueIds(current: string[], groupIds: string[], checked: boolean): string[] {
  return checked ? [...new Set([...current, ...groupIds])] : current.filter((id) => !groupIds.includes(id));
}

function previewTasks(state: ScheduleControlState, date: Date): LearningTask[] {
  if (state.settings.mode !== 'term' || !state.settings.previewEnabled || !state.timetable) return [];
  let targetDate: Date | null = null;
  let sessions: ReturnType<typeof sessionsForDate> = [];
  for (let offset = 1; offset <= 7; offset += 1) {
    const candidate = dateFromKey(addCalendarDays(dateKey(date), offset));
    const candidateSessions = sessionsForDate(state.timetable, candidate);
    if (candidateSessions.length) { targetDate = candidate; sessions = candidateSessions; break; }
  }
  if (!targetDate) return [];
  const courses = new Map<string, ScheduleCourse>();
  for (const session of sessions) courses.set(session.course.id, session.course);
  const today = dateKey(date);
  const target = dateKey(targetDate);
  return [...courses.values()].map((course) => ({
    key: `preview:${today}:${target}:${course.id}`,
    title: `预习 ${course.shortName ?? course.name}`,
    detail: '只在新 Unit 开始时快速看 Structure、Logic、Connection；普通续课只写下明天要确认的问题。',
    type: 'preview',
    date: today,
    durationMinutes: 15,
    subjectId: course.id,
    subjectName: course.name,
  }));
}

function taskAction(type: LearningTaskType): string {
  return ['course-review', 'interval-review', 'weekly-review', 'cue-review', 'unit-review', 'cumulative-review'].includes(type) ? 'review' : type;
}

function mergeSameSubjectActions(tasks: LearningTask[], cues: StudyCue[]): LearningTask[] {
  const primaryTypePriority: Partial<Record<LearningTaskType, number>> = {
    'course-review': 3,
    'interval-review': 2,
    'weekly-review': 1,
  };
  const groups = new Map<string, LearningTask[]>();
  for (const task of tasks) {
    const subject = task.subjectId ?? task.subjectName?.trim().toLocaleLowerCase();
    const batch = task.key.match(/:batch-(\d+)$/)?.[1];
    const action = task.questionIds?.length ? 'review' : taskAction(task.type);
    const signature = subject
      ? `${action}:${subject}${batch ? `:batch-${batch}` : ''}`
      : JSON.stringify([task.type, task.title, task.scope?.unit ?? '', task.scope?.subsection ?? '']);
    groups.set(signature, [...(groups.get(signature) ?? []), task]);
  }
  return [...groups.values()].map((group) => {
    if (group.length === 1) return group[0];
    const primary = group.toSorted((left, right) => (
      (right.cueIds?.length ?? 0) - (left.cueIds?.length ?? 0)
      || (primaryTypePriority[right.type] ?? 0) - (primaryTypePriority[left.type] ?? 0)
    ))[0];
    const cueIds = [...new Set(group.flatMap((task) => task.cueIds ?? task.scope?.cueIds ?? []))];
    const questionIds = [...new Set(group.flatMap((task) => task.questionIds ?? task.scope?.questionIds ?? []))];
    const mergedCues = cueIds.flatMap((cueId) => { const cue = cues.find((item) => item.id === cueId); return cue ? [cue] : []; });
    const sameUnit = mergedCues.length > 0 && mergedCues.every((cue) => cue.unit === mergedCues[0].unit);
    const sameSubsection = sameUnit && mergedCues.every((cue) => cue.subsection === mergedCues[0].subsection);
    const review = taskAction(primary.type) === 'review' || questionIds.length > 0;
    const timedCourseReview = group.find((task) => task.type === 'course-review' && task.start);
    const subjectName = primary.subjectName ?? group.find((task) => task.subjectName)?.subjectName;
    const hasEmbeddedCueReview = group.some((task) => task.mergedTasks?.some((item) => item.type === 'cue-review'));
    const mergedTasks = group.flatMap((task) => task.mergedTasks ?? (hasEmbeddedCueReview && task.type === 'cue-review' ? [] : [{ key: task.key, type: task.type, title: task.title, detail: task.detail }]));
    const detail = mergedCues.length
      ? `复习：${mergedCues.map((cue) => cue.prompt).join('；')}`
      : [...new Set(group.map((task) => task.detail).filter(Boolean))].join('\n');
    return {
      ...primary,
      title: review ? `联合复习 · ${subjectName ?? primary.title}${cueIds.length ? ` · ${cueIds.length} 条 Cue` : ''}${questionIds.length ? ` · ${questionIds.length} 题` : ''}` : primary.title,
      detail,
      type: review && cueIds.length ? 'cue-review' : primary.type,
      durationMinutes: questionIds.length ? Math.min(120, Math.max(cueIds.length * 4 + questionIds.length * 8, ...group.map((task) => task.durationMinutes))) : cueIds.length ? Math.min(60, Math.max(15, cueIds.length * 5, ...group.map((task) => task.durationMinutes))) : Math.min(120, Math.max(...group.map((task) => task.durationMinutes))),
      ...(timedCourseReview?.start ? { start: timedCourseReview.start } : {}),
      ...(cueIds.length ? { cueIds, scope: { ...(sameUnit ? { unit: mergedCues[0].unit } : {}), ...(sameSubsection && mergedCues[0].subsection ? { subsection: mergedCues[0].subsection } : {}), cueIds } } : {}),
      ...(questionIds.length ? { questionIds, scope: { ...(primary.scope ?? {}), cueIds, questionIds } } : {}),
      mergedTaskKeys: [...new Set(group.flatMap((task) => task.mergedTaskKeys ?? [task.key]))],
      mergedTasks,
      manual: group.every((task) => task.manual),
      overdue: group.some((task) => task.overdue),
    };
  });
}

export function tasksForDate(state: ScheduleControlState, date: Date, questionTasks: LearningTask[] = []): LearningTask[] {
  const key = dateKey(date);
  const reviewBatches = [...cueReviewTasks(state, date), ...questionTasks]
    .filter((task) => !state.completions[task.key] && !state.cancellations[task.key])
    .toSorted((a, b) => (a.reviewPriority ?? 4) - (b.reviewPriority ?? 4) || Number(Boolean(b.overdue)) - Number(Boolean(a.overdue)))
    .slice(0, dailyCueReviewBatchLimit(state, date, questionTasks.some((task) => task.reviewPriority === -1)));
  const selectedCueIds = new Set(reviewBatches.flatMap((task) => task.cueIds ?? []));
  const daily = courseReviewTasks(state, date).map((task) => {
    const cueIds = (task.cueIds ?? []).filter((id) => selectedCueIds.has(id));
    return { ...task, cueIds, scope: { ...task.scope, cueIds } };
  });
  const automatic = state.settings.automaticTasksEnabled === false ? [] : [
    ...reviewBatches,
    ...cueCollectionMaintenanceTasks(state, date),
    ...intervalReviewTasks(state, date),
    ...daily,
    ...weeklyReviewTasks(state, date).map((task) => {
      const cueIds = state.cues.filter((cue) => cue.subjectId === task.subjectId && selectedCueIds.has(cue.id)).map((cue) => cue.id);
      return { ...task, cueIds, scope: { ...task.scope, cueIds } };
    }),
    ...previewTasks(state, date),
  ];
  const manual = state.manualTasks
    .filter((task) => task.date <= key && !state.completions[task.id] && !state.cancellations[task.id])
    .map((task): LearningTask => ({
      key: task.id,
      title: task.title,
      detail: task.note || (task.type === 'exam' ? '按当前考试日期安排 Diagnose、Repair、Verify 与 Simulate。' : '自定义学习任务。'),
      type: task.type,
      date: task.date,
      start: task.start,
      durationMinutes: task.durationMinutes,
      subjectId: task.subjectId,
      subjectName: task.subject,
      note: task.note,
      scope: task.scope,
      materials: task.materials,
      guide: task.guide,
      cueIds: task.scope?.cueIds,
      questionIds: task.scope?.questionIds,
      manual: true,
      overdue: Boolean(task.overdueSince || task.date < key),
    }));
  const available = [...manual, ...automatic].filter((task) => {
    const allSubtasksComplete = Boolean(task.mergedTasks?.length && task.mergedTasks.every((item) => state.completions[item.key]));
    return !state.completions[task.key] && !state.cancellations[task.key] && !allSubtasksComplete;
  });
  return mergeSameSubjectActions(available, state.cues)
    .sort((a, b) => Number(Boolean(b.overdue)) - Number(Boolean(a.overdue)) || (a.start ?? '99:99').localeCompare(b.start ?? '99:99') || a.type.localeCompare(b.type));
}

/** Marks a checklist-style child of a merged task complete without fabricating Cue evidence. */
export function completeLearningSubtask(
  state: ScheduleControlState,
  task: LearningTask,
  subtaskKey: string,
  completedAt: Date,
): ScheduleControlState {
  const subtask = task.mergedTasks?.find((item) => item.key === subtaskKey);
  if (!subtask) throw new Error('联合任务中不存在这个小任务。');
  if (state.completions[subtaskKey]) return state;
  return {
    ...state,
    completions: {
      ...state.completions,
      [subtaskKey]: {
        completedAt: completedAt.toISOString(),
        studiedContent: subtask.title,
        ...(task.subjectName ? { subjectName: task.subjectName } : {}),
        ...(task.scope ? { scope: task.scope } : {}),
      },
    },
  };
}

function trailingStableReviews(reviews: CueReview[]): number {
  const ordered = [...reviews].toSorted((left, right) => right.reviewedAt.localeCompare(left.reviewedAt));
  let count = 0;
  for (const review of ordered) {
    if (review.status !== 'stable' || review.sameDayWeak) break;
    count += 1;
  }
  return count;
}

function reviewIntervalDays(review: CueReview): number {
  if (Number.isFinite(review.intervalDays)) return Math.max(0, Math.round(review.intervalDays ?? 0));
  const reviewed = dateKey(new Date(review.reviewedAt)).split('-').map(Number);
  const next = review.nextReviewDate.split('-').map(Number);
  return Math.max(0, Math.round((Date.UTC(next[0], next[1] - 1, next[2]) - Date.UTC(reviewed[0], reviewed[1] - 1, reviewed[2])) / 86_400_000));
}

function calendarDaysBetween(earlier: string, later: string): number {
  const [startYear, startMonth, startDay] = earlier.slice(0, 10).split('-').map(Number);
  const [endYear, endMonth, endDay] = later.slice(0, 10).split('-').map(Number);
  return Math.max(0, Math.round((Date.UTC(endYear, endMonth - 1, endDay) - Date.UTC(startYear, startMonth - 1, startDay)) / 86_400_000));
}

/** A second green on the same day confirms repair, not retention across an interval. */
function spacedGreenRun(history: CueReview[], reviewedDate: string): number {
  const days = new Set<string>([reviewedDate]);
  for (let index = history.length - 1; index >= 0; index -= 1) {
    if (history[index].status !== 'stable' || history[index].sameDayWeak) break;
    days.add(dateKey(new Date(history[index].reviewedAt)));
  }
  return days.size;
}

/** A day of repeated attempts contributes a single result, keeping its weakest evidence. */
function recentCueReviewDays(history: CueReview[]) {
  const days = new Map<string, { date: string; status: LearningStatus }>();
  const severity = { stable: 0, partial: 1, unclear: 2 };
  for (const review of history) {
    if (review.practiceOnly || !Number.isFinite(Date.parse(review.reviewedAt))) continue;
    const date = dateKey(new Date(review.reviewedAt));
    const status = review.weakestStatus ?? (review.sameDayWeak && review.status === 'stable' ? 'partial' : review.status);
    const existing = days.get(date);
    if (!existing || severity[status] > severity[existing.status]) days.set(date, { date, status });
  }
  return [...days.values()].sort((a, b) => b.date.localeCompare(a.date));
}

/** Recent misses matter most. A later clean recall reduces their influence. */
function weightedWeakRisk(history: CueReview[], reviewedDate: string): number {
  let cleanDays = 1;
  let risk = 0;
  for (const { status, date } of recentCueReviewDays(history).slice(0, 8)) {
    if (status === 'stable') {
      if (date !== reviewedDate) cleanDays++;
    } else {
      risk += (status === 'unclear' ? 1.65 : 0.8) * 0.7 ** cleanDays;
    }
  }
  return risk;
}

/** Uses FSRS forgetting-curve when grade is provided, or recorded outcomes and elapsed calendar days for legacy callers. */
export function planCueReview(
  cue: StudyCue,
  previousReviews: CueReview[],
  status: LearningStatus,
  reviewedAt: Date,
  options?: { grade?: FsrsGrade; fsrsConfig?: CueFsrsConfig; evidence?: FsrsReviewEvidence },
): CueReviewPlan {
  const reviewedDate = dateKey(reviewedAt);
  const cueHistory = previousReviews
    .filter((review) => review.cueId === cue.id && review.reviewedAt <= reviewedAt.toISOString())
    .toSorted((left, right) => left.reviewedAt.localeCompare(right.reviewedAt));
  const priorStableStreak = cueHistory.length ? trailingStableReviews(cueHistory) : Math.max(0, cue.streak);
  const latestReview = cueHistory.at(-1);
  const previousInterval = latestReview ? reviewIntervalDays(latestReview) : Math.max(0, cue.intervalDays);
  const previousReviewedAt = latestReview?.reviewedAt ?? cue.lastReviewedAt;
  const updatedSincePreviousReview = Boolean(previousReviewedAt && previousReviewedAt < cue.updatedAt && cue.updatedAt <= reviewedAt.toISOString());

  if (options?.grade) {
    const fsrs = scheduleFsrsReview(cue, cueHistory, options.grade, reviewedAt, options.fsrsConfig ?? DEFAULT_CUE_FSRS_CONFIG, options.evidence);
    const sameDayWeak = Boolean(
      previousReviewedAt &&
      dateKey(new Date(previousReviewedAt)) === reviewedDate &&
      ((latestReview?.status ?? cue.status) !== 'stable' || latestReview?.sameDayWeak) &&
      options.grade >= 3,
    );
    const intervalDays = sameDayWeak ? 1 : fsrs.intervalDays;
    const nextReviewDate = sameDayWeak ? addCalendarDays(reviewedDate, 1) : fsrs.nextReviewDate;
    const streak = options.grade >= 3 && !sameDayWeak ? priorStableStreak + 1 : 0;
    const easeFromDifficulty = Math.round((3.0 - ((fsrs.difficulty - 1.2) / 8.6) * 1.7) * 100) / 100;
    return {
      intervalDays,
      easeFactor: Math.min(3, Math.max(1.3, easeFromDifficulty)),
      streak,
      nextReviewDate,
      scheduleReason: sameDayWeak ? '当天从 △ / ○ 转绿：明天短间隔闭卷确认。' : fsrs.scheduleReason,
      fsrsStability: fsrs.stability,
      fsrsDifficulty: fsrs.difficulty,
      fsrsLapses: fsrs.lapses,
      fsrsReps: fsrs.reps,
      fsrsTodayAnchor: fsrs.todayAnchor,
      isSameDayRegrade: fsrs.isSameDayRegrade,
    };
  }

  const scheduled = scheduleReview({
    intervalDays: previousInterval,
    easeFactor: latestReview?.easeFactor ?? cue.easeFactor,
    streak: priorStableStreak,
  }, status === 'stable' ? 5 : status === 'partial' ? 2 : 1, reviewedAt);

  if (status !== 'stable') {
    const repeats = status === 'partial' && recentCueReviewDays(cueHistory).slice(0, 4).filter(day => day.status !== 'stable').length >= 2;
    const intervalDays = repeats ? 2 : CUE_WEAK_REVIEW_INTERVALS[status];
    return {
      intervalDays,
      easeFactor: scheduled.easeFactor,
      streak: 0,
      nextReviewDate: addCalendarDays(reviewedDate, intervalDays),
      scheduleReason: status === 'unclear' ? '本次为 ○：明天重学并闭卷确认。' : `本次为 △：${intervalDays} 天后巩固并闭卷确认。`,
    };
  }

  if (previousReviewedAt && dateKey(new Date(previousReviewedAt)) === reviewedDate
    && ((latestReview?.status ?? cue.status) !== 'stable' || latestReview?.sameDayWeak)) {
    return {
      intervalDays: 1,
      easeFactor: scheduled.easeFactor,
      streak: 0,
      nextReviewDate: addCalendarDays(reviewedDate, 1),
      scheduleReason: '当天从 △ / ○ 转绿：明天短间隔确认。',
    };
  }

  if (cue.masteredIntervalDays && cue.masterySignature === cueContentSignature(cue) && !updatedSincePreviousReview) {
    const elapsed = cue.lastReviewedAt ? calendarDaysBetween(dateKey(new Date(cue.lastReviewedAt)), reviewedDate) : 0;
    const previous = Math.max(10, cue.masteredIntervalDays);
    const intervalDays = elapsed >= previous ? nextCueInterval(previous) : previous;
    return { intervalDays, easeFactor: scheduled.easeFactor, streak: priorStableStreak + 1, nextReviewDate: addCalendarDays(reviewedDate, intervalDays), scheduleReason: `已熟练掌握：到期答对后逐步延长，最长 ${CUE_MAX_REVIEW_DAYS} 天；提前练习不增加间隔。` };
  }
  const streak = priorStableStreak + 1;
  // Only successful retrievals on distinct dates grow the interval. All weak
  // history contributes to risk, decaying after later spaced green retrievals.
  const spacedGreens = cueHistory.length
    ? spacedGreenRun(cueHistory, reviewedDate)
    : Math.max(1, Math.min(CUE_REVIEW_INTERVALS.length, cue.streak + 1));
  const difficulty = effectiveCueDifficulty(cue, cueHistory);
  const baseInterval = CUE_REVIEW_INTERVALS[Math.min(spacedGreens, CUE_REVIEW_INTERVALS.length) - 1] * difficultyFactors[difficulty];
  const risk = weightedWeakRisk(cueHistory, reviewedDate);
  let intervalDays = Math.min(CUE_MAX_REVIEW_DAYS, Math.max(1, Math.round(baseInterval / (1 + 1.2 * risk))));
  // Revising an answer calls for a short confirmation, but does not erase every
  // previous successful retrieval or turn an all-green history into a failure.
  if (updatedSincePreviousReview) intervalDays = Math.min(intervalDays, 3);
  let previousDueDate: string | undefined;
  // Extra practice keeps the original due date unless the new evidence calls for a sooner review.
  if (previousReviewedAt && (latestReview?.status ?? cue.status) === 'stable') {
    const elapsedDays = calendarDaysBetween(dateKey(new Date(previousReviewedAt)), reviewedDate);
    const recordedDueDate = latestReview?.nextReviewDate ?? cue.nextReviewDate;
    const early = elapsedDays === 0 || (recordedDueDate ? recordedDueDate > reviewedDate : elapsedDays < previousInterval);
    if (early && recordedDueDate && recordedDueDate > reviewedDate) previousDueDate = recordedDueDate;
    const growthLimit = early ? Math.max(1, previousInterval) : nextCueInterval(previousInterval);
    intervalDays = Math.min(intervalDays, growthLimit);
  }
  const calculatedDate = addCalendarDays(reviewedDate, intervalDays);
  const nextReviewDate = previousDueDate && previousDueDate < calculatedDate ? previousDueDate : calculatedDate;
  const weakKinds = [cueHistory.some((review) => review.status === 'partial') ? '△' : '',
    cueHistory.some((review) => review.status === 'unclear') ? '○' : ''].filter(Boolean).join(' / ');
  return {
    intervalDays,
    easeFactor: scheduled.easeFactor,
    streak,
    nextReviewDate,
    scheduleReason: `本次 √，连续通过 ${streak} 次，其中跨天 ${spacedGreens} 次。${risk > 0 ? `历史 ${weakKinds} 的加权风险 ${risk.toFixed(2)}；后续跨天通过会逐步降低影响。` : ''}${updatedSincePreviousReview ? '内容更新后先短间隔确认。' : ''}结合历史权重和实际复习间隔，${calendarDaysBetween(reviewedDate, nextReviewDate)} 天后再检索（难度 ${difficultyLabels[difficulty]}；最长 ${CUE_MAX_REVIEW_DAYS} 天）。`,
  };
}

/** Replays old ratings once so existing Cues receive the same plan as newly reviewed Cues. */
export function recalculateLegacyCueSchedules(state: ScheduleControlState): ScheduleControlState {
  const revision = state.cueScheduleRevision ?? 0;
  if (revision >= 6) return state;
  const reviewsByCue = new Map<string, CueReview[]>();
  for (const review of state.cueReviews) {
    const history = reviewsByCue.get(review.cueId) ?? [];
    history.push(review);
    reviewsByCue.set(review.cueId, history);
  }
  const replacements = new Map<string, CueReview>();
  const cues = state.cues.map((cue) => {
    const history = reviewsByCue.get(cue.id)?.toSorted((left, right) => left.reviewedAt.localeCompare(right.reviewedAt));
    const latest = history?.at(-1);
    if (!history || !latest || !cue.lastReviewedAt || cue.lastReviewedAt !== latest.reviewedAt
      || cue.status !== latest.status || !cue.nextReviewDate || cue.nextReviewDate !== latest.nextReviewDate
      || (latest.intervalDays !== undefined && cue.intervalDays !== latest.intervalDays)
      || cueChangedSinceReview(cue)) return cue;

    if (history.some((review) => !Number.isFinite(Date.parse(review.reviewedAt))
      || !['stable', 'partial', 'unclear'].includes(review.status))) return cue;

    if (revision >= 5) {
      if (cue.status !== 'stable' || cue.masteredIntervalDays || latest.practiceOnly) return cue;
      const recent = recentCueReviewDays(history);
      const firstMiss = recent.findIndex(day => day.status !== 'stable');
      const clean = recent.slice(0, Math.min(5, firstMiss === -1 ? recent.length : firstMiss));
      if (clean.length < 3) return cue;
      const gaps = clean.slice(1).map((day, index) => calendarDaysBetween(day.date, clean[index].date));
      const longest = Math.max(...gaps);
      if (longest < 7) return cue;
      const proven = Math.min(longest * 3, CUE_REVIEW_INTERVALS[Math.min(clean.length + 1, CUE_REVIEW_INTERVALS.length) - 1]);
      const stagger = [...cue.id].reduce((sum, character) => (sum * 31 + character.codePointAt(0)!) % 7, 0);
      const intervalDays = Math.min(CUE_MAX_REVIEW_DAYS, proven + stagger);
      const nextReviewDate = addCalendarDays(dateKey(new Date(latest.reviewedAt)), intervalDays);
      if (nextReviewDate <= cue.nextReviewDate) return cue;
      replacements.set(cue.id, { ...latest, intervalDays, nextReviewDate, scheduleReason: `近期已有跨天稳定回忆，按实际间隔重新排至 ${nextReviewDate}。` });
      return { ...cue, intervalDays, nextReviewDate };
    }

    let replayCue: StudyCue = { ...cue, intervalDays: 0, easeFactor: 2.5, streak: 0 };
    const replayed: CueReview[] = [];
    let plan: CueReviewPlan | undefined;
    for (const review of history) {
      plan = planCueReview(replayCue, replayed, review.status, new Date(review.reviewedAt));
      replayed.push({ ...review, ...plan });
      replayCue = { ...replayCue, status: review.status, intervalDays: plan.intervalDays, easeFactor: plan.easeFactor, streak: plan.streak, nextReviewDate: plan.nextReviewDate, lastReviewedAt: review.reviewedAt };
    }
    if (!plan) return cue;
    const samePlan = plan.nextReviewDate === cue.nextReviewDate && plan.intervalDays === cue.intervalDays
      && plan.streak === cue.streak && plan.easeFactor === cue.easeFactor;
    const scheduleReason = `旧 Cue 历史重算：${plan.scheduleReason}`;
    if (samePlan && latest.scheduleReason === scheduleReason) return cue;
    replacements.set(cue.id, { ...latest, intervalDays: plan.intervalDays, easeFactor: plan.easeFactor,
      nextReviewDate: plan.nextReviewDate, scheduleReason });
    return samePlan ? cue : { ...cue, intervalDays: plan.intervalDays, easeFactor: plan.easeFactor, streak: plan.streak,
      nextReviewDate: plan.nextReviewDate };
  });
  return {
    ...state,
    cueScheduleRevision: 6,
    cues,
    cueReviews: state.cueReviews.map((review) => {
      const replacement = replacements.get(review.cueId);
      return replacement?.id === review.id ? replacement : review;
    }),
  };
}

function normalizeFocusSeconds(value?: number): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  const rounded = Math.round(value);
  if (rounded < 5) return undefined;
  return Math.min(1800, rounded);
}

function nextRollingFocus(cue: StudyCue, focusSeconds?: number): { avgFocusSeconds?: number; focusSamples?: number } {
  const sample = normalizeFocusSeconds(focusSeconds);
  if (sample === undefined) return {};
  const prevSamples = Math.max(0, Math.floor(cue.focusSamples ?? 0));
  const prevAvg = typeof cue.avgFocusSeconds === 'number' && Number.isFinite(cue.avgFocusSeconds) && cue.avgFocusSeconds > 0 ? cue.avgFocusSeconds : sample;
  const weight = Math.min(prevSamples + 1, 8);
  const avgFocusSeconds = Math.round(((prevAvg * (weight - 1)) + sample) / weight);
  return { avgFocusSeconds, focusSamples: prevSamples + 1 };
}

export function completeCueReviews(
  state: ScheduleControlState,
  assessments: CueAssessment[],
  completedAt: Date,
  taskKey?: string,
): ScheduleControlState {
  if (!assessments.length) throw new Error('请至少评估一条 Cue。');
  const byCueId = new Map(assessments.map((assessment) => [assessment.cueId, assessment]));
  if (byCueId.size !== assessments.length) throw new Error('同一条 Cue 不能重复评估。');
  const reviewedAt = completedAt.toISOString();
  const found = new Set<string>();
  const reviews: CueReview[] = [];
  const scheduledCountsByDate: Record<string, number> = {};
  for (const c of state.cues) {
    if (c.nextReviewDate && !c.reviewSuspended) {
      scheduledCountsByDate[c.nextReviewDate] = (scheduledCountsByDate[c.nextReviewDate] ?? 0) + 1;
    }
  }
  const buildEvidence = (cueId: string, focusSecondsRaw?: number): FsrsReviewEvidence => {
    const card = state.cueAnswerCards?.find((c) => c.cueId === cueId && c.comparison && c.comparison.markingPoints.length > 0);
    const markingCoverage = card?.comparison && card.comparison.markingPoints.length > 0
      ? card.comparison.checkedPoints.length / card.comparison.markingPoints.length
      : undefined;
    const focusSeconds = normalizeFocusSeconds(focusSecondsRaw);
    return {
      ...(markingCoverage !== undefined ? { markingCoverage } : {}),
      ...(focusSeconds !== undefined ? { focusSeconds } : {}),
      scheduledCountsByDate,
    };
  };
  const cues = state.cues.map((cue) => {
    const assessment = byCueId.get(cue.id);
    if (!assessment) return cue;
    found.add(cue.id);
    const plan = planCueReview(
      cue,
      state.cueReviews,
      assessment.status,
      completedAt,
      assessment.grade ? { grade: assessment.grade, fsrsConfig: assessment.fsrsConfig, evidence: buildEvidence(cue.id, assessment.focusSeconds) } : undefined,
    );
    const sameDayWeak = assessment.status === 'stable' && plan.streak === 0;
    const focusSeconds = normalizeFocusSeconds(assessment.focusSeconds);
    const rollingFocus = nextRollingFocus(cue, focusSeconds);
    const stuckStep = assessment.stuckStep !== undefined ? assessment.stuckStep.trim().slice(0, 400) || undefined : undefined;
    const nextVerifyPrompt = assessment.nextVerifyPrompt !== undefined ? assessment.nextVerifyPrompt.trim().slice(0, 400) || undefined : undefined;
    reviews.push({
      id: `${cue.id}:${reviewedAt}`,
      cueId: cue.id,
      subjectId: cue.subjectId,
      subjectName: cue.subjectName,
      ...(taskKey ? { taskKey } : {}),
      status: assessment.status,
      ...(assessment.grade ? { fsrsGrade: assessment.grade } : {}),
      priorFsrs: {
        stability: cue.fsrsStability,
        difficulty: cue.fsrsDifficulty,
        lapses: cue.fsrsLapses,
        reps: cue.fsrsReps,
      },
      ...(assessment.recallMode ? { recallMode: assessment.recallMode } : {}),
      ...(focusSeconds !== undefined ? { focusSeconds } : {}),
      ...(stuckStep ? { stuckStep } : {}),
      ...(nextVerifyPrompt ? { nextVerifyPrompt } : {}),
      ...(sameDayWeak ? { sameDayWeak: true } : {}),
      ...(assessment.training ? {training:validateCueTrainingEvidence(assessment.training), trainingSessions:{[assessment.training.sessionId??taskKey??reviewedAt]:validateCueTrainingEvidence(assessment.training)!}} : {}),
      ...(assessment.note?.trim() ? { note: assessment.note.trim().slice(0, 1000) } : {}),
      reviewedAt,
      nextReviewDate: plan.nextReviewDate,
      intervalDays: plan.intervalDays,
      easeFactor: plan.easeFactor,
      scheduleReason: plan.scheduleReason,
    });
    return {
      ...cue,
      status: assessment.status,
      snoozeUntil: undefined,
      masteredIntervalDays: assessment.status === 'stable' && !sameDayWeak && cue.masterySignature === cueContentSignature(cue) ? cue.masteredIntervalDays ? plan.intervalDays : undefined : undefined,
      masterySignature: assessment.status === 'stable' && !sameDayWeak && cue.masterySignature === cueContentSignature(cue) ? cue.masterySignature : undefined,
      intervalDays: plan.intervalDays,
      easeFactor: plan.easeFactor,
      streak: plan.streak,
      nextReviewDate: plan.nextReviewDate,
      lastReviewedAt: reviewedAt,
      ...rollingFocus,
      ...(assessment.stuckStep !== undefined ? { stuckStep } : {}),
      ...(assessment.nextVerifyPrompt !== undefined ? { nextVerifyPrompt } : {}),
      ...(plan.fsrsStability !== undefined ? { fsrsStability: plan.fsrsStability } : {}),
      ...(plan.fsrsDifficulty !== undefined ? { fsrsDifficulty: plan.fsrsDifficulty } : {}),
      ...(plan.fsrsLapses !== undefined ? { fsrsLapses: plan.fsrsLapses } : {}),
      ...(plan.fsrsReps !== undefined ? { fsrsReps: plan.fsrsReps } : {}),
      ...(plan.fsrsTodayAnchor ? { fsrsTodayAnchor: plan.fsrsTodayAnchor } : {}),
    };
  });
  if (found.size !== byCueId.size) throw new Error('评估中包含不存在的 Cue。');
  const reviewedDay = dateKey(completedAt);
  const replacedCueIds = new Set(
    reviews
      .filter((rev) => {
        const c = state.cues.find((item) => item.id === rev.cueId);
        return Boolean(c?.lastReviewedAt && dateKey(new Date(c.lastReviewedAt)) === reviewedDay);
      })
      .map((rev) => rev.cueId),
  );
  const retainedReviews = replacedCueIds.size
    ? state.cueReviews.filter((rev) => !(replacedCueIds.has(rev.cueId) && dateKey(new Date(rev.reviewedAt)) === reviewedDay))
    : state.cueReviews;
  return {
    ...state,
    cues,
    cueReviews: [...retainedReviews, ...reviews],
  };
}

/** Saves one Cue rating immediately; repeating it in the same study session corrects the saved rating instead of creating another review. */
export function recordCueStudyAssessment(
  state: ScheduleControlState,
  assessment: CueAssessment,
  reviewedAt: Date,
  sessionKey: string,
  practice = false,
  editPractice = false,
): ScheduleControlState {
  const cue = state.cues.find((item) => item.id === assessment.cueId);
  if (!cue) throw new Error('评估中包含不存在的 Cue。');
  const existing = state.cueReviews.find((review) => review.cueId === assessment.cueId && review.taskKey === sessionKey && dateKey(new Date(review.reviewedAt)) === dateKey(reviewedAt) && Date.parse(review.reviewedAt) >= Date.parse(cue.updatedAt));
  if (!existing) {
    if (!practice) return completeCueReviews(state, [assessment], reviewedAt, sessionKey);
    const originalStatus = state.cues.find(item => item.id === assessment.cueId)?.status ?? assessment.status;
    const created = completeCueReviews(state, [{ ...assessment, status: originalStatus }], reviewedAt, sessionKey);
    created.cueReviews = created.cueReviews.map(review => review.cueId === assessment.cueId && review.reviewedAt === reviewedAt.toISOString() ? { ...review, practiceOnly: true } : review);
    return recordCueStudyAssessment(created, assessment, reviewedAt, sessionKey, true, false);
  }
  const priorReviews = state.cueReviews.filter((review) => review.cueId === cue.id && review.id !== existing.id);
  const latestPrior = priorReviews.toSorted((left, right) => right.reviewedAt.localeCompare(left.reviewedAt))[0];
  const baselineCue: StudyCue = {
    ...cue,
    intervalDays: latestPrior ? reviewIntervalDays(latestPrior) : 0,
    easeFactor: latestPrior?.easeFactor ?? 2.5,
    streak: trailingStableReviews(priorReviews),
    status: latestPrior?.status,
    lastReviewedAt: latestPrior?.reviewedAt,
    ...(existing.priorFsrs
      ? {
          fsrsStability: existing.priorFsrs.stability,
          fsrsDifficulty: existing.priorFsrs.difficulty,
          fsrsLapses: existing.priorFsrs.lapses,
          fsrsReps: existing.priorFsrs.reps,
        }
      : {}),
  };
  const weakStatuses = practice
    ? [existing.weakestStatus, existing.status, assessment.status]
    : [assessment.status];
  const weakestStatus = weakStatuses.includes('unclear') ? 'unclear' as const : weakStatuses.includes('partial') ? 'partial' as const : undefined;
  const scheduledCountsByDate: Record<string, number> = {};
  for (const c of state.cues) {
    if (c.nextReviewDate && !c.reviewSuspended && c.id !== cue.id) {
      scheduledCountsByDate[c.nextReviewDate] = (scheduledCountsByDate[c.nextReviewDate] ?? 0) + 1;
    }
  }
  const latestCard = state.cueAnswerCards?.find((c) => c.cueId === cue.id && c.comparison && c.comparison.markingPoints.length > 0);
  const markingCoverage = latestCard?.comparison && latestCard.comparison.markingPoints.length > 0
    ? latestCard.comparison.checkedPoints.length / latestCard.comparison.markingPoints.length
    : undefined;
  const evidence: FsrsReviewEvidence = {
    ...(markingCoverage !== undefined ? { markingCoverage } : {}),
    ...(normalizeFocusSeconds(assessment.focusSeconds) !== undefined ? { focusSeconds: normalizeFocusSeconds(assessment.focusSeconds) } : {}),
    scheduledCountsByDate,
  };
  const plan = planCueReview(
    baselineCue,
    priorReviews,
    assessment.status,
    reviewedAt,
    assessment.grade ? { grade: assessment.grade, fsrsConfig: assessment.fsrsConfig, evidence } : undefined,
  );
  // Direct in-session re-rating (practice=false) corrects a misclick cleanly without carrying over a 1-day penalty;
  // in-round practice retries (practice=true) preserve sameDayWeak so short-term memory never inflates FSRS intervals.
  const sameDayWeak = practice
    ? Boolean(existing.sameDayWeak || existing.status !== 'stable' || assessment.status !== 'stable' || plan.streak === 0)
    : Boolean(assessment.status !== 'stable' || plan.streak === 0);
  const attempts = existing.practiceAttempts ?? [];
  const practiceAttempts = !practice ? existing.practiceAttempts : editPractice && attempts.length ? attempts.map((attempt, index) => index === attempts.length - 1 ? { ...attempt, status: assessment.status } : attempt) : [...attempts, { status: assessment.status, reviewedAt: reviewedAt.toISOString() }];
  if (assessment.status === 'stable' && sameDayWeak) {
    plan.intervalDays = 1;
    plan.nextReviewDate = addCalendarDays(dateKey(reviewedAt), 1);
    plan.scheduleReason = practice ? '本轮曾为 △ / ○：重练通过单独记录并保留原评价，明天短间隔闭卷确认；本轮重练不增加跨天通过证据。' : '本轮曾为 △ / ○：当天转绿可能受瞬时记忆影响，明天短间隔闭卷确认；本轮重练不增加跨天通过证据。';
  }
  const focusSeconds = normalizeFocusSeconds(assessment.focusSeconds);
  const rollingFocus = focusSeconds !== undefined && existing.focusSeconds === undefined ? nextRollingFocus(cue, focusSeconds) : {};
  const stuckStep = assessment.stuckStep !== undefined ? assessment.stuckStep.trim().slice(0, 400) || undefined : undefined;
  const nextVerifyPrompt = assessment.nextVerifyPrompt !== undefined ? assessment.nextVerifyPrompt.trim().slice(0, 400) || undefined : undefined;
  return {
    ...state,
    cues: state.cues.map((item) => item.id === assessment.cueId ? { ...item, status: practice ? item.status : assessment.status, snoozeUntil: undefined, masteredIntervalDays: assessment.status === 'stable' && !sameDayWeak && cue.masterySignature === cueContentSignature(cue) ? cue.masteredIntervalDays ? plan.intervalDays : undefined : undefined, masterySignature: assessment.status === 'stable' && !sameDayWeak ? cue.masterySignature : undefined, intervalDays: practice ? item.intervalDays : plan.intervalDays, easeFactor: practice ? item.easeFactor : plan.easeFactor, streak: practice ? item.streak : plan.streak, nextReviewDate: practice ? item.nextReviewDate : plan.nextReviewDate, lastReviewedAt: existing.reviewedAt, ...rollingFocus, ...(assessment.stuckStep !== undefined ? { stuckStep } : {}), ...(assessment.nextVerifyPrompt !== undefined ? { nextVerifyPrompt } : {}), ...(!practice && plan.fsrsStability !== undefined ? { fsrsStability: plan.fsrsStability } : {}), ...(!practice && plan.fsrsDifficulty !== undefined ? { fsrsDifficulty: plan.fsrsDifficulty } : {}), ...(!practice && plan.fsrsLapses !== undefined ? { fsrsLapses: plan.fsrsLapses } : {}), ...(!practice && plan.fsrsReps !== undefined ? { fsrsReps: plan.fsrsReps } : {}) } : item),
    cueReviews: state.cueReviews.map((review) => review.id === existing.id ? { ...review, ...(assessment.grade ? { fsrsGrade: assessment.grade } : {}), ...(assessment.recallMode ? { recallMode: assessment.recallMode } : {}), ...(focusSeconds !== undefined ? { focusSeconds: existing.focusSeconds ? Math.min(1800, existing.focusSeconds + focusSeconds) : focusSeconds } : {}), ...(assessment.stuckStep !== undefined ? { stuckStep } : {}), ...(assessment.nextVerifyPrompt !== undefined ? { nextVerifyPrompt } : {}), ...(assessment.training ? {training:validateCueTrainingEvidence(assessment.training), trainingSessions:{...review.trainingSessions,[assessment.training.sessionId??sessionKey??reviewedAt.toISOString()]:validateCueTrainingEvidence(assessment.training)!}} : {}), sameDayWeak, ...(weakestStatus ? { weakestStatus } : {}), ...(practiceAttempts ? { practiceAttempts } : {}), status: practice ? existing.status : assessment.status, nextReviewDate: plan.nextReviewDate, intervalDays: plan.intervalDays, easeFactor: plan.easeFactor, scheduleReason: plan.scheduleReason, ...(assessment.note?.trim() ? { note: assessment.note.trim().slice(0, 1000) } : { note: undefined }) } : review),
  };
}

export function deriveLearningStatus(cueIds: string[], assessments: CueAssessment[]): LearningStatus {
  const assessed = new Map(assessments.map((assessment) => [assessment.cueId, assessment.status]));
  if (cueIds.some((cueId) => assessed.get(cueId) === 'unclear')) return 'unclear';
  if (cueIds.length > 0 && cueIds.every((cueId) => assessed.get(cueId) === 'stable')) return 'stable';
  return 'partial';
}

/** Resolves the Cue deck for a scheduled task, preferring explicit Cue ids over its subject/unit scope. */
/** Explicit mastery is independent of AI difficulty and persists in the synced Cue record. */
export function isCueSkippedToday(cue: StudyCue, date: string): boolean {
  return cue.reviewSkippedOn === date;
}

export function setCueReviewSkipped(state: ScheduleControlState, cueId: string, date: string, skip: boolean): ScheduleControlState {
  const cue = state.cues.find(item => item.id === cueId);
  if (!cue || isCueSkippedToday(cue, date) === skip) return state;
  return { ...state, cues: state.cues.map(item => item.id === cueId ? { ...item, reviewSkippedOn: skip ? date : undefined } : item) };
}

/** Permanently suspend or restore a CUE from review queues ("too easy / no need to review"). */
export function setCueReviewSuspended(state: ScheduleControlState, cueId: string, suspended: boolean): ScheduleControlState {
  const cue = state.cues.find(item => item.id === cueId);
  if (!cue || Boolean(cue.reviewSuspended) === suspended) return state;
  return {
    ...state,
    cues: state.cues.map(item => item.id === cueId ? { ...item, reviewSuspended: suspended || undefined } : item),
  };
}

/** Snooze a CUE for N days without resetting its FSRS stability. */
export function snoozeCueReview(state: ScheduleControlState, cueId: string, days: number, today: string): ScheduleControlState {
  const cue = state.cues.find(item => item.id === cueId);
  if (!cue) return state;
  const clampedDays = Math.max(1, Math.min(180, Math.round(days)));
  const targetDate = addCalendarDays(today, clampedDays);
  const nextReviewDate = cue.nextReviewDate && cue.nextReviewDate > targetDate ? cue.nextReviewDate : targetDate;
  return {
    ...state,
    cues: state.cues.map(item => item.id === cueId ? { ...item, snoozeUntil: targetDate, nextReviewDate } : item),
  };
}

/** Batch triage helper for rapidly clearing review backlogs: suspend, easy-graduate (+30d), or snooze. */
export function batchTriageCues(
  state: ScheduleControlState,
  cueIds: string[],
  action: 'suspend' | 'unsuspend' | 'easy-30d' | 'snooze-7d',
  at = new Date(),
): ScheduleControlState {
  const ids = new Set(cueIds);
  if (!ids.size) return state;
  const today = dateKey(at);
  const iso = at.toISOString();
  if (action === 'suspend' || action === 'unsuspend') {
    const flag = action === 'suspend';
    return {
      ...state,
      cues: state.cues.map(cue => ids.has(cue.id) ? { ...cue, reviewSuspended: flag || undefined } : cue),
    };
  }
  if (action === 'snooze-7d') {
    const until = addCalendarDays(today, 7);
    return {
      ...state,
      cues: state.cues.map(cue => ids.has(cue.id) ? { ...cue, snoozeUntil: until, nextReviewDate: cue.nextReviewDate && cue.nextReviewDate > until ? cue.nextReviewDate : until } : cue),
    };
  }
  // 'easy-30d': graduate cards to 30+ days stability so they stop flooding today's queue
  const targetDate = addCalendarDays(today, 30);
  return {
    ...state,
    cues: state.cues.map(cue => ids.has(cue.id) ? {
      ...cue,
      status: 'stable',
      intervalDays: Math.max(30, cue.intervalDays || 30),
      fsrsStability: Math.max(30, cue.fsrsStability || 30),
      fsrsDifficulty: Math.min(3.5, cue.fsrsDifficulty ?? 3.0),
      fsrsReps: (cue.fsrsReps ?? 0) + 1,
      streak: Math.max(2, cue.streak + 1),
      nextReviewDate: targetDate,
      lastReviewedAt: iso,
      snoozeUntil: undefined,
    } : cue),
  };
}

/**
 * Smoothly spread clustered/overdue old CUEs across upcoming days (e.g. max 18/day)
 * while preserving periodic review and keeping the most urgent cards due today.
 */
export function rebalanceCueBacklogState(
  state: ScheduleControlState,
  today: string,
  dailyTarget = 18,
  subjectId?: string,
  config: CueFsrsConfig = DEFAULT_CUE_FSRS_CONFIG,
): { state: ScheduleControlState; movedCount: number; daysSpanned: number } {
  const scoped = subjectId ? state.cues.filter(c => c.subjectId === subjectId) : state.cues;
  const { updates, movedCount, daysSpanned } = computeBacklogRebalanceDates(
    scoped,
    state.cueReviews,
    today,
    dailyTarget,
    config,
  );
  if (!movedCount) return { state, movedCount: 0, daysSpanned: 1 };
  return {
    state: {
      ...state,
      cues: state.cues.map(cue => {
        const nextDate = updates.get(cue.id);
        return nextDate ? { ...cue, nextReviewDate: nextDate } : cue;
      }),
    },
    movedCount,
    daysSpanned,
  };
}

export function isCueMasteryPaused(cue: StudyCue, date: string): boolean {
  return Boolean(cue.masteredIntervalDays && cue.masterySignature === cueContentSignature(cue) && cue.status === 'stable' && cue.nextReviewDate && cue.nextReviewDate > date && !cueChangedSinceReview(cue));
}
export function markCueMastered(state: ScheduleControlState, cueId: string, at: Date, sessionKey: string): ScheduleControlState {
  const cue = state.cues.find(item => item.id === cueId);
  if (!cue) throw new Error('Cue 已不存在');
  // Repeated K in the same cooldown never extends it or creates more evidence.
  if (isCueMasteryPaused(cue, dateKey(at))) return state;
  const next = recordCueStudyAssessment(state, { cueId, status: 'stable', note: '用户标记为已熟练掌握' }, at, sessionKey);
  const intervalDays = cue.masteredIntervalDays && cue.masterySignature === cueContentSignature(cue) ? Math.min(CUE_MAX_REVIEW_DAYS, Math.max(10, next.cues.find(item => item.id === cueId)!.intervalDays)) : 10;
  const nextReviewDate = addCalendarDays(dateKey(at), intervalDays);
  return { ...next, cues: next.cues.map(item => item.id === cueId ? { ...item, masteredIntervalDays: intervalDays, masterySignature: cueContentSignature(item), intervalDays, nextReviewDate, lastReviewedAt: at.toISOString() } : item), cueReviews: next.cueReviews.map(review => review.cueId === cueId && review.taskKey === sessionKey && dateKey(new Date(review.reviewedAt)) === dateKey(at) ? { ...review, intervalDays, nextReviewDate, scheduleReason: `用户明确标记熟练掌握，${intervalDays} 天后闭卷确认。` } : review) };
}

export function cuesForLearningTask(cues: StudyCue[], task: LearningTask): StudyCue[] {
  const explicitIds = task.cueIds ?? task.scope?.cueIds;
  const reviewTask = new Set<LearningTask['type']>(['course-review', 'interval-review', 'weekly-review', 'cue-review', 'unit-review', 'cumulative-review']).has(task.type);
  const reviewDate = task.date;
  const effectiveDate = reviewDate || dateKey(new Date());
  const alreadyReviewedToday = (cue: StudyCue) =>
    Boolean(cue.lastReviewedAt && dateKey(new Date(cue.lastReviewedAt)) === effectiveDate && cueActivityTag(cue, effectiveDate) !== 'updated');
  const eligibleForReview = (cue: StudyCue) =>
    !alreadyReviewedToday(cue)
    && !isCueSkippedToday(cue, effectiveDate) && !isCueMasteryPaused(cue, effectiveDate)
    && (!reviewTask || !reviewDate || cueMatchesStatusFilter(cue, 'due', reviewDate));
  if (explicitIds !== undefined) {
    const order = new Map(explicitIds.map((id, index) => [id, index]));
    return cues
      .filter((cue) => order.has(cue.id) && eligibleForReview(cue))
      .toSorted((left, right) => order.get(left.id)! - order.get(right.id)!);
  }
  return cues.filter((cue) => {
    const sameSubject = task.subjectId ? cue.subjectId === task.subjectId : !task.subjectName || cue.subjectName === task.subjectName;
    return sameSubject && (!task.scope?.unit || cue.unit === task.scope.unit) && eligibleForReview(cue);
  });
}

function createSystemReport(cues: LearningRecordCue[], status: LearningStatus): LearningSystemReport {
  const stableCount = cues.filter((cue) => cue.status === 'stable').length;
  const partialCount = cues.filter((cue) => cue.status === 'partial').length;
  const unclearCount = cues.filter((cue) => cue.status === 'unclear').length;
  const linkedCount = cues.filter((cue) => cue.status === 'linked').length;
  const passRate = cues.length ? Math.round((stableCount / cues.length) * 100) : 0;
  const nextActions = status === 'unclear'
    ? ['按 StudyGuide 重开 Notes / Textbook，只修复红色 Cue 的最小缺口。', '关闭资料重新检索；需要应用时补一道代表题。']
    : status === 'partial'
      ? ['定位黄色或未验证 Cue 缺失的关键词、限定条件或中间因果。', '完成 minimal repair，并在次日闭卷重测。']
      : ['保持间隔复习，不机械重做已经稳定的 Cue。', '到期时先闭卷检索，再用证据核对。'];
  const summary = cues.length
    ? `本次关联 ${cues.length} 条 Cue：√ ${stableCount}、△ ${partialCount}、○ ${unclearCount}、未验证 ${linkedCount}；完全通过率 ${passRate}%。`
    : '本次没有关联 Cue，因此缺少可验证的主动检索证据，状态记为部分通过。';
  return { cueTotal: cues.length, stableCount, partialCount, unclearCount, linkedCount, passRate, summary, nextActions };
}

/** Records what actually happened when any learning task is finished. */
export function completeLearningSession(
  state: ScheduleControlState,
  task: LearningTask,
  details: ReviewDetails,
  evidence: LearningSessionEvidence,
  completedAt: Date,
): ScheduleControlState {
  if (evidence.sessionId && state.learningRecords.some((record) => record.id === evidence.sessionId)) return state;
  const questionAttempts = evidence.questionAttempts ?? [];
  const status = deriveLearningStatus(
    [...evidence.cueIds.map((id) => `cue:${id}`), ...questionAttempts.map((item) => `question:${item.questionId}`)],
    [...evidence.assessments.map((item) => ({ ...item, cueId: `cue:${item.cueId}` })), ...questionAttempts.map((item) => ({ cueId: `question:${item.questionId}`, status: item.status }))],
  );
  const suppliedContent = details.studiedContent.trim().slice(0, 1000);
  const note = details.note.trim().slice(0, 1000);

  const reviewedDate = dateKey(completedAt);
  const scheduledNewCues = evidence.newCues.map((cue) => normalizeCueMetadata({
    ...cue,
    nextReviewDate: cue.nextReviewDate ?? addCalendarDays(reviewedDate, 1),
  }, completedAt.toISOString()));
  const existingCueIds = new Set(state.cues.map((cue) => cue.id));
  for (const cue of scheduledNewCues) {
    if (existingCueIds.has(cue.id)) throw new Error('新建 Cue 的 id 不能重复。');
    existingCueIds.add(cue.id);
  }
  const cueIds = [...new Set(evidence.cueIds)];
  if (cueIds.some((cueId) => !existingCueIds.has(cueId))) throw new Error('学习记录包含不存在的 Cue。');
  const assessmentIds = new Set(evidence.assessments.map((assessment) => assessment.cueId));
  if ([...assessmentIds].some((cueId) => !cueIds.includes(cueId))) throw new Error('只有本次关联的 Cue 才能评分。');
  const assessmentByCueId = new Map(evidence.assessments.map((assessment) => [assessment.cueId, assessment.status]));
  const allCues = [...state.cues, ...scheduledNewCues];
  const recordCues = cueIds.map((cueId): LearningRecordCue => {
    const cue = allCues.find((item) => item.id === cueId)!;
    return {
      cueId,
      ...parseCueSourceFields(cue as unknown as Record<string, unknown>),
      subjectName: cue.subjectName,
      unit: cue.unit,
      subsection: cue.subsection,
      prompt: cue.prompt,
      ...(cue.subtitle ? { subtitle: cue.subtitle } : {}),
      type: cue.type,
      ...(cue.display ? { display: cue.display } : {}),
      ...(cue.choices ? { choices: [...cue.choices], correctChoice: cue.correctChoice } : {}),
      markingPoints: [...cue.markingPoints],
      ...(cue.deepUnderstanding ? {deepUnderstanding:structuredClone(cue.deepUnderstanding)} : {}),
      status: assessmentByCueId.get(cueId) ?? 'linked',
    };
  });
  const scopeLabel = [evidence.subjectName?.trim() || task.subjectName, evidence.scope?.unit || task.scope?.unit, evidence.scope?.subsection || task.scope?.subsection].filter(Boolean).join(' → ');
  const materialLabel = evidence.materials.filter((material) => material.progress?.trim()).map((material) => `${material.code} 到 ${material.progress?.trim()}`).join('、');
  const cueLabel = recordCues.slice(0, 6).map((cue) => cue.prompt).join('；');
  const studiedContent = suppliedContent || [scopeLabel || task.title, materialLabel ? `资料：${materialLabel}` : '', cueLabel ? `完成 Cue：${cueLabel}` : '', questionAttempts.length ? `完成题目：${questionAttempts.map((item) => item.snapshot.prompt).join('；')}` : ''].filter(Boolean).join('；').slice(0, 1000);
  const weakCueLabels = [...recordCues.filter((cue) => cue.status !== 'stable').map((cue) => `${[cue.unit, cue.subsection].filter(Boolean).join(' / ')}：${cue.prompt}`), ...questionAttempts.filter((item) => item.status !== 'stable').map((item) => `${item.snapshot.prompt}：${item.issue || '需要继续练习'}`)];
  const issue = status === 'stable'
    ? ''
    : (details.issue.trim().slice(0, 1000) || (weakCueLabels.length ? `需要继续处理：${weakCueLabels.join('；')}`.slice(0, 1000) : '本次没有提供全部通过的 Cue 证据。'));

  const withCues = { ...state, cues: [...state.cues, ...scheduledNewCues] };
  const subjectReviewTypes = new Set<LearningTaskType>(['course-review', 'interval-review', 'weekly-review']);
  const isSubjectReview = Boolean(task.subjectId && task.subjectName && (
    subjectReviewTypes.has(task.type) || task.mergedTasks?.some((item) => subjectReviewTypes.has(item.type))
  ));
  let updated = isSubjectReview
    ? completeReview(withCues, task, status, { studiedContent, issue, note }, completedAt)
    : {
        ...withCues,
        completions: status === 'unclear' ? withCues.completions : {
          ...withCues.completions,
          [task.key]: { completedAt: completedAt.toISOString(), status, studiedContent, issue, note },
        },
      };

  const completion = updated.completions[task.key];
  if (completion) {
    const detailedCompletion = {
      ...completion,
      ...(evidence.subjectName?.trim() ? { subjectName: evidence.subjectName.trim().slice(0, 80) } : {}),
      ...(evidence.scope ? { scope: evidence.scope } : {}),
      materials: evidence.materials,
      cueIds,
      ...(questionAttempts.length ? { questionIds: questionAttempts.map((item) => item.questionId) } : {}),
    };
    updated = {
      ...updated,
      completions: {
        ...updated.completions,
        ...Object.fromEntries([...new Set([...(task.mergedTaskKeys ?? [task.key]), ...(task.mergedTasks?.map((item) => item.key) ?? [])])].map((key) => [key, detailedCompletion])),
      },
    };
  }
  updated = evidence.assessments.length && !evidence.cueReviewsAlreadyRecorded
    ? completeCueReviews(updated, evidence.assessments, completedAt, task.key)
    : updated;
  const completedAtIso = completedAt.toISOString();
  const record: LearningRecord = {
    id: evidence.sessionId ?? `${task.key}:${completedAtIso}`,
    taskKey: task.key,
    taskTitle: task.title,
    taskType: task.type,
    completedAt: completedAtIso,
    status,
    studiedContent,
    issue,
    note,
    ...(evidence.subjectName?.trim() || task.subjectName ? { subjectName: evidence.subjectName?.trim().slice(0, 80) || task.subjectName } : {}),
    ...(evidence.scope ? { scope: evidence.scope } : task.scope ? { scope: task.scope } : {}),
    materials: evidence.materials,
    cues: recordCues,
    ...(questionAttempts.length ? { questionAttempts } : {}),
    ...(task.guide ? { guide: task.guide } : {}),
    systemReport: {
      ...createSystemReport(recordCues, status),
      ...(questionAttempts.length ? { summary: `知识 CUE ${recordCues.length} 条；题目 ${questionAttempts.length} 题：√ ${questionAttempts.filter((item) => item.status === 'stable').length}、△ ${questionAttempts.filter((item) => item.status === 'partial').length}、○ ${questionAttempts.filter((item) => item.status === 'unclear').length}。正确性与掌握评价分别记录。`, nextActions: [...createSystemReport(recordCues, status).nextActions, ...questionAttempts.filter((item) => item.status !== 'stable').map((item) => `复习 ${item.snapshot.prompt}：${item.issue || '重新独立作答'}`)] } : {}),
    },
  };
  const change = createCueChangeRecord(state.cues, withCues.cues, 'lesson', completedAtIso, `cue-change:${record.id}`);
  return { ...updated, learningRecords: [record, ...updated.learningRecords], cueChangeHistory: [...(updated.cueChangeHistory ?? []), ...(change ? [change] : [])] };
}

export function isCueReviewTask(type: LearningTaskType): boolean {
  return ['course-review', 'interval-review', 'weekly-review', 'cue-review', 'unit-review', 'cumulative-review'].includes(type);
}

export function completeReview(
  state: ScheduleControlState,
  task: LearningTask,
  status: LearningStatus,
  details: ReviewDetails,
  completedAt: Date,
): ScheduleControlState {
  if (!task.subjectId || !task.subjectName) throw new Error('复习任务缺少科目信息。');
  const studiedContent = details.studiedContent.trim().slice(0, 1000);
  const issue = status === 'stable' ? '' : details.issue.trim().slice(0, 1000);
  const note = details.note.trim().slice(0, 1000);
  if (!studiedContent) throw new Error('请填写本次复习了什么。');
  if (status !== 'stable' && !issue) throw new Error('△ 和 ○ 必须填写发现的问题。');
  const previous = state.reviewProgress[task.subjectId];
  const scheduled = scheduleReview({
    intervalDays: previous?.intervalDays ?? 0,
    easeFactor: previous?.easeFactor ?? 2.5,
    streak: previous?.streak ?? 0,
  }, status === 'stable' ? 5 : status === 'partial' ? 2 : 1, completedAt);
  const reviewedDate = dateKey(completedAt);
  const passed = status !== 'unclear';
  const intervalDays = status === 'stable' ? Math.max(3, scheduled.intervalDays) : 1;
  const nextReviewDate = addCalendarDays(reviewedDate, intervalDays);
  return {
    ...state,
    completions: passed ? {
      ...state.completions,
      [task.key]: { completedAt: completedAt.toISOString(), status, studiedContent, issue, note },
    } : state.completions,
    reviewProgress: {
      ...state.reviewProgress,
      [task.subjectId]: {
        subjectId: task.subjectId,
        subjectName: task.subjectName,
        intervalDays,
        easeFactor: scheduled.easeFactor,
        streak: status === 'unclear' ? 0 : scheduled.streak,
        nextReviewDate,
        lastStatus: status,
        lastStudiedContent: studiedContent,
        lastIssue: issue,
        lastNote: note,
        updatedAt: completedAt.toISOString(),
      },
    },
  };
}

/** Applies the user's explicit subject selection after an import preview. */
export function withReviewCourseSelection(timetable: TimetableImport, courseIds: Iterable<string>): TimetableImport {
  const selected = new Set(courseIds);
  return {
    ...timetable,
    courses: timetable.courses.map((course) => ({ ...course, review: selected.has(course.id) })),
  };
}

/** Preserves only explicit timetable choices; new courses remain unselected until the user enables them. */
export function preservedReviewCourseIds(
  timetable: TimetableImport,
  currentTimetable: TimetableImport | null,
): string[] {
  return timetable.courses.flatMap((course) => {
    const previous = currentTimetable?.courses.find((item) => (
      item.id === course.id
      || item.name === course.name
      || Boolean(item.shortName && course.shortName && item.shortName === course.shortName)
    ));
    return course.review || previous?.review ? [course.id] : [];
  });
}

export function timetableImportTemplate(): TimetableImport {
  return {
    version: 1,
    name: '我的课表',
    scheduleRole: 'primary',
    termStart: '2026-09-01',
    termEnd: '2027-01-31',
    courses: [{
      id: 'example-course',
      name: '示例课程',
      shortName: '示例',
      color: '#3b82f6',
      review: false,
      sessions: [{ day: 1, start: '08:00', end: '08:45', location: '教室', teacher: '教师', weeks: [1, 2, 3] }],
    }],
  };
}
