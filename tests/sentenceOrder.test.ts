import { describe, expect, it } from 'vitest';
import { ALL_GLOBAL_SUCCESS_UNITS } from '../content/global-success';
import { sentenceGuides } from '../src/data/sentenceGuides';
import { GuardianService } from '../src/services/guardianService';
import {
  checkOrder, normalizeOrder, orderFeedback, orderLesson, orderSeconds, shuffleTiles,
} from '../src/services/sentenceOrder';
import { UnitContentService } from '../src/services/unitContentService';

describe('Sentence practice in ordinary, boss and guardian encounters', () => {
  it('keeps 60 independently written, distinct guides with no accidental answer in the clue', () => {
    expect(new Set(sentenceGuides.map(([parts]) => normalizeOrder(parts.replaceAll('|', ' ')))).size).toBe(60);
    for (const [parts, meaning, hint] of sentenceGuides) {
      expect(normalizeOrder(hint + ' ' + meaning)).not.toContain(normalizeOrder(parts.replaceAll('|', ' ')));
    }
  });

  for (const { metadata: { unit_id: unitId } } of ALL_GLOBAL_SUCCESS_UNITS) {
    it(`${unitId}: both difficulties are solvable in all three real ordering activities`, () => {
      const questions = UnitContentService.getUnitCombatQuestions(unitId);
      const unseal = questions.find(q => q.combatMode === 'unseal')!;
      const boss = questions.find(q => q.combatMode === 'triple_combo')!.comboSteps![2];
      const npc = GuardianService.getGuardianQuestData('ho_phap_dang_tran_ha', unitId).exercise;
      expect(orderLesson(npc.correctAnswer)).toEqual(orderLesson(boss.correctAnswer));
      for (const question of [unseal, boss, npc]) {
        const lesson = orderLesson(question.correctAnswer);
        expect(lesson.meaning).toBeTruthy();
        expect(lesson.phrases!.length).toBeGreaterThanOrEqual(3);
        expect(lesson.phrases!.length).toBeLessThanOrEqual(5);
        expect(lesson.words.length).toBeGreaterThan(lesson.phrases!.length);
        expect(lesson.phrases!.join(' ')).toEqual(lesson.words.join(' '));
        expect(lesson.target).not.toMatch(/->|\(Simple\)/);
        expect(orderSeconds(lesson)).toBeGreaterThanOrEqual(45);
        expect(orderSeconds(lesson)).toBeGreaterThanOrEqual(lesson.words.length * 5);
        for (const source of [lesson.phrases!, lesson.words]) {
          // Deliberately force Fisher–Yates to return a solved bank.
          const tiles = shuffleTiles(source, () => 0.9999);
          const wrong = tiles.map((_, id) => id);
          expect(checkOrder(lesson, tiles, wrong, 1100)?.correct).toBe(false);
          const available = new Set(wrong);
          const chosen = source.map(token => {
            const id = [...available].find(i => tiles[i] === token)!;
            available.delete(id);
            return id;
          });
          expect(checkOrder(lesson, tiles, chosen, 2500)).toEqual({
            sentence: lesson.target, correct: true, responseTimeSec: 2.5,
          });
          expect(checkOrder(lesson, tiles, chosen.slice(1), 500)).toBeNull();
        }
      }
    });
  }

  it('keeps duplicate tokens distinct; punctuation and case are cosmetic, missing or repeated IDs are not', () => {
    const lesson = orderLesson('The more, the better.');
    const tiles = ['more', 'the', 'better', 'The'];
    expect(checkOrder(lesson, tiles, [1, 0, 3, 2], 60)?.correct).toBe(true);
    expect(checkOrder(lesson, tiles, [1, 0, 1, 2], 60)).toBeNull();
    expect(checkOrder(lesson, tiles, [-1, 2, 1, 0], 60)).toBeNull();
    expect(checkOrder(lesson, tiles, [0, 2, 3, 1], 60)?.correct).toBe(false);
    expect(orderFeedback(lesson, 'The more better the')).toContain('thứ 3');
    expect(orderFeedback(lesson, null)).toContain('Hết giờ');
  });

  it('does not invent phrases or mix in the direct speech prompt and part-of-sentence label', () => {
    expect(orderLesson('The cat naps.').phrases).toBeUndefined();
    expect(orderLesson('A direct quote -> He said he was tired.').target).toEqual('He said he was tired.');
    expect(orderLesson('I went home. (Simple)').target).toEqual('I went home.');
    expect(orderSeconds(orderLesson('I went home.'), 70)).toBe(70);
    expect(normalizeOrder('self-discipline')).not.toBe(normalizeOrder('self discipline'));
  });
});
