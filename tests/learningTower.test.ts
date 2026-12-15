import { afterEach, describe, expect, it, vi } from 'vitest';
import { StorageService, createDefaultProfile } from '../src/services/storage';
import { WULIN_LESSONS } from '../src/learning/wulinLessons';
import {
  choicesFor, dueSoon, example, expected, gateCards, GATE_PASS, GATE_SIZE,
  INTERVALS, judge, normalizeAnswer, recordTurn, reviewBatch, reviewQueue,
  REVIEW_LIMIT, schedule, sealId, unitCards, unitRound, XP,
} from '../src/learning/towerEngine';

const today = 1_800_000_000_000, day = 86_400_000;
const first = WULIN_LESSONS[0];
const profile = () => createDefaultProfile('Review', 'female');
const read = unitCards(first, 'read'), write = unitCards(first, 'write');
afterEach(() => vi.unstubAllGlobals());

describe('Tháp Văn Xương · coverage, retrieval and awards', () => {
  it('pairs 150 choice cards and 90 written clozes without answer collisions', () => {
    const ids = new Set<string>();
    expect(WULIN_LESSONS).toHaveLength(30);
    for (const lesson of WULIN_LESSONS) {
      const choices = unitCards(lesson, 'read'), blanks = unitCards(lesson, 'write');
      expect(choices).toHaveLength(5);
      expect(blanks).toHaveLength(3);
      for (const card of [...choices, ...blanks]) {
        ids.add(card.id);
        const { question } = card;
        for (const opt of question.choices) {
          expect(judge(card, opt, false)).toBe(opt === expected(question) ? 'correct' : 'miss');
        }
        if (card.track === 'write') {
          expect(example(question)).not.toMatch(/___|[()]/);
          expect(example(question)).toContain(expected(question));
          for (const alt of question.alternatives ?? []) expect(judge(card, alt, false)).toBe('correct');
        }
      }
    }
    expect(ids.size).toBe(240);
  });

  it('accepts harmless formatting without grading a wrong form as correct', () => {
    expect(normalizeAnswer('  I’ll    Take IT! ')).toBe("i'll take it");
    expect(judge(write[0], '  WASHES. ', false)).toBe('correct');
    expect(judge(write[0], 'wash', false)).toBe('miss');
    expect(judge(write[0], 'washes', true)).toBe('assisted');
    expect(judge(unitCards(WULIN_LESSONS[29], 'write')[0], 'to practice', false)).toBe('correct');
  });

  it('builds 12 mixed gates, each covering every unit of its group with varied prompts', () => {
    const groups = new Set<string>();
    for (const lesson of WULIN_LESSONS) {
      groups.add(sealId(lesson, 'gate'));
      const gate = gateCards(lesson, undefined, today);
      const expectedUnits = WULIN_LESSONS.filter(l => l.grade === lesson.grade && l.review === lesson.review);
      expect(gate).toHaveLength(GATE_SIZE);
      expect(new Set(gate.map(c => c.question.id)).size).toBe(GATE_SIZE);
      expect(new Set(gate.map(c => c.lesson.unitId))).toEqual(new Set(expectedUnits.map(l => l.unitId)));
      for (const l of expectedUnits) {
        const here = gate.filter(c => c.lesson.unitId === l.unitId);
        expect(new Set(here.map(c => c.track))).toEqual(new Set(['read', 'write']));
      }
      let p = profile();
      for (const card of gate) p = recordTurn(p, { card, result: 'correct', now: today });
      const replay = gateCards(lesson, p.learningTower, today);
      expect(replay.map(c => c.id)).not.toEqual(gate.map(c => c.id));
    }
    expect(groups.size).toBe(12);
  });

  it('resumes unfinished questions, keeps assisted ones due and never advances a map', () => {
    const old = profile();
    const partial = recordTurn(old, { card: write[0], result: 'correct', now: today });
    expect(unitRound(first, 'write', partial.learningTower)).toEqual(write.slice(1));
    const helped = recordTurn(partial, { card: write[1], result: 'assisted', now: today });
    const end = recordTurn(helped, { card: write[2], result: 'correct', now: today });
    expect(end.stats.xp).toBe(0);
    expect(reviewQueue(end.learningTower, today)).toEqual([write[1]]);
    const fixed = recordTurn(end, { card: write[1], result: 'correct', now: today });
    expect(fixed.stats.xp).toBe(XP.write);
    expect(unitRound(first, 'write', fixed.learningTower)).toEqual(write);
    expect(unitRound(first, 'read', fixed.learningTower)).toEqual(read);
    expect(fixed.unitStates).toEqual(old.unitStates);
    expect(fixed.quests).toEqual(old.quests);
    expect(fixed.unitProgress).toBe(0);
    expect(fixed.knowledgeMastery).toEqual({});
    expect(old.learningTower).toBeUndefined();
    expect(fixed.learningTower!.cards[write[1].id].attempts).toBe(2);
    expect(choicesFor(write[1], fixed.learningTower)).not.toEqual(choicesFor(write[1]));
  });

  it('awards each seal once including a shared review across different entry lessons', () => {
    let p = profile();
    for (let n = 0; n < 2; n++) {
      for (const card of [...read, ...write]) p = recordTurn(p, { card, result: 'correct', now: today });
    }
    expect(p.stats.xp).toBe(XP.read + XP.write);
    const finish = (independent: number, total: number, card = read[0]) =>
      recordTurn(p, { card, result: 'correct', now: today, gate: { independent, total } });
    expect(finish(GATE_PASS - 1, GATE_SIZE).stats.xp).toBe(p.stats.xp);
    expect(finish(GATE_PASS, GATE_SIZE - 1).stats.xp).toBe(p.stats.xp);
    p = finish(GATE_PASS, GATE_SIZE);
    expect(p.stats.xp).toBe(XP.read + XP.write + XP.gate);
    expect(finish(GATE_SIZE, GATE_SIZE, unitCards(WULIN_LESSONS[1], 'read')[0]).stats.xp).toBe(p.stats.xp);
  });

  it('schedules only successful due reviews 1/3/7/14/30 days out, resetting on errors', () => {
    let m = schedule(undefined, 'miss', today);
    expect(m).toMatchObject({ stage: 0, due: today });
    for (const d of [...INTERVALS, 30]) {
      const now = m.due;
      m = schedule(m, 'correct', now);
      expect(m.due).toBe(now + d * day);
      expect(schedule(m, 'correct', now + 1)).toEqual({ ...m, attempts: m.attempts + 1 });
    }
    expect(schedule(m, 'assisted', m.due)).toMatchObject({ stage: 0, due: m.due });
    expect(schedule(m, 'miss', m.due)).toMatchObject({ stage: 0, due: m.due });
  });

  it('preserves a v1 save and actual missed cards across grades after reload, not raw text', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    });
    const previous = profile();
    previous.unitProgress = 42;
    previous.learnedVocabIds.push('legacy');
    StorageService.saveProfile(previous);
    let p = StorageService.loadProfile()!;
    expect(reviewQueue(p.learningTower, today)).toEqual([]);
    expect(dueSoon(p.learningTower)).toBeUndefined();
    p = recordTurn(p, { card: read[0], result: 'correct', now: today });
    expect(dueSoon(p.learningTower)).toBe(today + day);
    const other = unitCards(WULIN_LESSONS[29], 'write')[0];
    p = recordTurn(p, { card: other, result: 'miss', now: today + day + 1 });
    StorageService.saveProfile(p);
    const reloaded = StorageService.loadProfile()!;
    expect(reloaded.unitProgress).toBe(42);
    expect(reloaded.learnedVocabIds).toEqual(['legacy']);
    expect(reloaded.selectedUnitId).toBe(first.unitId);
    expect(reviewQueue(reloaded.learningTower, today + day + 1)).toEqual([other, read[0]]);
    expect(Object.keys(reloaded.learningTower!.cards[other.id]).sort()).toEqual(['attempts', 'due', 'stage']);
    StorageService.clearProfile();
    expect(StorageService.loadProfile()).toBeNull();
  });

  it('bounds review batches and never leaks an answer via a choice card in the same round', () => {
    const all = WULIN_LESSONS.flatMap(l => [...unitCards(l, 'read'), ...unitCards(l, 'write')]);
    const batch = reviewBatch(all);
    expect(batch).toHaveLength(REVIEW_LIMIT);
    expect(new Set(batch.map(c => c.question.id)).size).toBe(REVIEW_LIMIT);
    expect(reviewBatch([write[0], read[0]])).toEqual([write[0]]);
  });
});
