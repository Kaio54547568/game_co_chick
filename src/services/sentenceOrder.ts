import { sentenceGuides } from '../data/sentenceGuides';

export interface OrderLesson {
  target: string;
  words: string[];
  phrases?: string[];
  meaning?: string;
  clue: string;
}

export interface OrderAttempt {
  sentence: string;
  correct: boolean;
  responseTimeSec: number;
}

// Some grammar examples teach a transformation or label the sentence type.
// Neither the original quotation nor the annotation is part of the answer.
function targetSentence(raw: string): string {
  return raw.split(/(?:->|→)/).pop()!.replace(/\s*\(Simple\)\s*$/i, '').trim().replace(/\s+/g, ' ');
}

export function normalizeOrder(sentence: string): string {
  return sentence.toLowerCase().replace(/[.,!?]/g, '').replace(/[’‘]/g, "'").trim().replace(/\s+/g, ' ');
}

const bySentence = new Map(sentenceGuides.map(([parts, meaning, clue]) => {
  const phrases = parts.split('|');
  return [normalizeOrder(phrases.join(' ')), { phrases, meaning, clue }] as const;
}));

export function orderLesson(raw: string): OrderLesson {
  const clean = targetSentence(raw);
  const guide = bySentence.get(normalizeOrder(clean));
  // The grammar NPC stores punctuation-free answers. Restore the punctuation
  // from our matched guide, including commas that delimit the two clauses.
  const target = guide?.phrases.join(' ') ?? clean;
  return {
    target,
    words: target.split(' ').filter(Boolean),
    clue: 'Tìm chủ ngữ và động từ chính trước, sau đó thêm các cụm bổ nghĩa.',
    ...guide,
  };
}

// Give ordering its own clock even at the end of a long listening combo.
// Budget by word count, not difficulty selection; switching is never a refill.
export const orderSeconds = (lesson: OrderLesson, authoredSeconds = 0) =>
  Math.max(45, lesson.words.length * 5, authoredSeconds);

// Randomize once per board. Reset/undo restore the same shuffled bank rather
// than leaking the original source order. The shuffled index is the tile ID.
export function shuffleTiles(source: readonly string[], random = Math.random): string[] {
  const tiles = source.slice();
  for (let i = tiles.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [tiles[i], tiles[j]] = [tiles[j], tiles[i]];
  }
  if (tiles.length > 1 && normalizeOrder(tiles.join(' ')) === normalizeOrder(source.join(' '))) {
    const other = tiles.findIndex(tile => normalizeOrder(tile) !== normalizeOrder(tiles[0]));
    if (other > 0) [tiles[0], tiles[other]] = [tiles[other], tiles[0]];
  }
  return tiles;
}

export function checkOrder(
  lesson: OrderLesson, tiles: readonly string[], selection: readonly number[], elapsedMs: number,
): OrderAttempt | null {
  if (!tiles.length || selection.length !== tiles.length || new Set(selection).size !== tiles.length ||
      selection.some(id => !Number.isInteger(id) || id < 0 || id >= tiles.length)) return null;
  const sentence = selection.map(id => tiles[id]).join(' ');
  return {
    sentence,
    correct: normalizeOrder(sentence) === normalizeOrder(lesson.target),
    responseTimeSec: Math.max(0.5, elapsedMs / 1000),
  };
}

export function orderFeedback(lesson: OrderLesson, answer: string | null) {
  if (!answer) return 'Hết giờ. Thử lại theo cụm, rồi chuyển sang từng từ khi đã quen.';
  const actual = normalizeOrder(answer).split(' ');
  const first = normalizeOrder(lesson.target).split(' ').findIndex((word, i) => word !== actual[i]);
  return first < 0 ? 'Xem lại số từ trong câu.' :
    first === 0 ? 'Chỗ đầu tiên chưa khớp câu mẫu: từ mở đầu.' :
    `Bạn đã xếp đúng ${first} từ đầu. Kiểm tra lại từ thứ ${first + 1}.`;
}
