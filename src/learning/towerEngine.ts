import type { PlayerProfile } from '../types/game';
import { ProgressionEngine } from '../services/progressionEngine';
import { WULIN_LESSONS, type WulinLesson, type WulinQuestion } from './wulinLessons';

// A choice and a written answer to the same prompt are separate skills.
// Only stable identifiers and aggregate progress are saved. No learner text.
export type Track = 'read' | 'write';
export interface TowerCard {
  id: string;
  lesson: WulinLesson;
  track: Track;
  question: WulinQuestion;
}
export interface Memory {
  attempts: number;
  stage: number; // 0 = a mistake or an assisted answer; retry now
  due: number;
}
export interface TowerJournal {
  lastUnit: string;
  cards: Record<string, Memory>;
  seals: Record<string, true>;
}
export type Result = 'correct' | 'assisted' | 'miss';
export const XP = { read: 15, write: 20, gate: 30 } as const;
export const INTERVALS = [1, 3, 7, 14, 30];
export const GATE_SIZE = 6;
export const GATE_PASS = 5;
export const REVIEW_LIMIT = 8;
const DAY = 86_400_000;
const entries = WULIN_LESSONS.flatMap(lesson =>
  lesson.questions.flatMap(question => {
    const tracks: Track[] = question.kind === 'grammar' || question.kind === 'vocabulary'
      ? ['read', 'write'] : ['read'];
    return tracks.map(track => ({ id: track + ':' + question.id, lesson, track, question }));
  })
);

export function unitCards(lesson: WulinLesson, track: Track) {
  return entries.filter(card => card.lesson.unitId === lesson.unitId && card.track === track);
}

export function sealId(lesson: WulinLesson, mode: Track | 'gate') {
  return mode === 'gate' ? 'gate:' + lesson.grade + ':' + lesson.review : mode + ':' + lesson.unitId;
}

export function normalizeAnswer(text: string) {
  return text.normalize('NFKC').toLowerCase().replace(/[’‘]/g, "'").trim()
    .replace(/[.!?,;:]+$/, '').trim().replace(/\s+/g, ' ');
}

export function expected(question: WulinQuestion) {
  return question.choices[question.answer];
}

export function judge(card: TowerCard, answer: string, helped: boolean): Result {
  const accepted = [expected(card.question)];
  if (card.track === 'write') accepted.push(...(card.question.alternatives ?? []));
  if (!accepted.some(a => normalizeAnswer(answer) === normalizeAnswer(a))) return 'miss';
  return helped ? 'assisted' : 'correct';
}

export function example(question: WulinQuestion) {
  return question.prompt.replace(/\s*\([^()]*\)/g, '').replace('___', expected(question));
}

// Rotate choices each time a learner revisits a card, not on React renders.
export function choicesFor({ question, id }: TowerCard, journal?: TowerJournal) {
  const offset = (journal?.cards[id]?.attempts ?? 0) % question.choices.length;
  return [...question.choices.slice(offset), ...question.choices.slice(0, offset)];
}

export function schedule(prior: Memory | undefined, result: Result, now: number): Memory {
  const attempts = (prior?.attempts ?? 0) + 1;
  if (result !== 'correct') return { attempts, stage: 0, due: now };
  // Practising early is fine; cramming cannot fast-forward a spaced review.
  if (prior && prior.stage > 0 && prior.due > now) return { ...prior, attempts };
  const stage = Math.min((prior?.stage ?? 0) + 1, INTERVALS.length);
  return { attempts, stage, due: now + INTERVALS[stage - 1] * DAY };
}

export function reviewQueue(journal: TowerJournal | undefined, now: number) {
  if (!journal) return [];
  const { cards } = journal;
  return entries.filter(c => cards[c.id]?.due <= now).sort((a, b) => {
    const x = cards[a.id], y = cards[b.id];
    return Number(x.stage > 0) - Number(y.stage > 0) || x.due - y.due;
  });
}

export function dueSoon(journal: TowerJournal | undefined) {
  if (!journal) return undefined;
  const times = entries.map(c => journal.cards[c.id]?.due).filter(Number.isFinite);
  return times.length ? Math.min(...times) : undefined;
}

// A multiple-choice card would give away a written answer to the same prompt.
// Keep the two forms in separate batches and leave the second in the queue.
export function reviewBatch(queue: TowerCard[]) {
  const seen = new Set<string>();
  const batch: TowerCard[] = [];
  for (const card of queue) {
    if (seen.has(card.question.id)) continue;
    seen.add(card.question.id);
    batch.push(card);
    if (batch.length === REVIEW_LIMIT) break;
  }
  return batch;
}

// Prioritise mistakes, due, unseen and then least-practised prompts. Include
// each unit, both recall and recognition, and never repeat a prompt in a gate.
export function gateCards(lesson: WulinLesson, journal: TowerJournal | undefined, now: number) {
  const units = WULIN_LESSONS.filter(l => l.grade === lesson.grade && l.review === lesson.review);
  const result: TowerCard[] = [];
  function rank(card: TowerCard) {
    const memory = journal?.cards[card.id];
    if (!memory) return 2;
    return !memory.stage ? 0 : memory.due <= now ? 1 : 3;
  }
  function order(a: TowerCard, b: TowerCard) {
    const x = journal?.cards[a.id], y = journal?.cards[b.id];
    return rank(a) - rank(b) || (x?.attempts ?? 0) - (y?.attempts ?? 0) || (x?.due ?? 0) - (y?.due ?? 0);
  }
  for (let i = 0; i < GATE_SIZE; i++) {
    const unit = units[i % units.length];
    const track = (i % units.length + Math.floor(i / units.length)) % 2 ? 'write' : 'read';
    const pool = unitCards(unit, track).filter(c => !result.some(r => r.question.id === c.question.id));
    // Include one comprehension item per unit even on a brand-new save.
    const comprehension = pool.filter(c => c.question.kind === 'reading' || c.question.kind === 'dialogue');
    const pick = (comprehension.length ? comprehension : pool).sort(order)[0];
    if (pick) result.push(pick);
  }
  return result;
}

export function unitRound(lesson: WulinLesson, track: Track, journal?: TowerJournal) {
  const all = unitCards(lesson, track);
  const remaining = all.filter(c => !journal?.cards[c.id]?.stage);
  return remaining.length ? remaining : all;
}

export interface Turn {
  card: TowerCard;
  result: Result;
  now: number;
  gate?: { total: number; independent: number };
}

export function recordTurn(profile: PlayerProfile, turn: Turn) {
  const { card, now, result, gate } = turn;
  const { lesson, track } = card;
  const prior = profile.learningTower;
  const cards = { ...prior?.cards, [card.id]: schedule(prior?.cards[card.id], result, now) };
  const seals = { ...prior?.seals };
  let xp = 0;
  const earn = (mode: Track | 'gate') => {
    const key = sealId(lesson, mode);
    if (!seals[key]) {
      seals[key] = true;
      xp += XP[mode];
    }
  };
  if (unitCards(lesson, track).every(c => cards[c.id]?.stage > 0)) earn(track);
  if (gate && gate.total === GATE_SIZE && gate.independent >= GATE_PASS) earn('gate');
  // Reuse the game's level-up and equipment math. No quest, boss, unlock,
  // existing vocabulary mastery or active map is modified by the side path.
  const rewarded = xp ? ProgressionEngine.completeTrainingSession(profile, xp).profile : profile;
  return {
    ...rewarded,
    learningTower: { cards, seals, lastUnit: lesson.unitId },
  };
}
