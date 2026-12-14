import React, { useState } from 'react';
import { Lightbulb, RotateCcw, Undo2, X } from 'lucide-react';
import { checkOrder, OrderAttempt, orderFeedback, OrderLesson, shuffleTiles } from '../services/sentenceOrder';
import { soundService } from '../services/sound';

interface SentenceOrderProps {
  lesson: OrderLesson;
  disabled: boolean;
  advanced: boolean;
  submitText: string;
  onSubmit: (attempt: OrderAttempt) => void;
  onHint?: () => void;
  onEdit?: () => void;
}

// Remount for a new question, step or attempt. A ticking clock, a mastery
// update, and a stage render must never reshuffle the player's selection.
export function SentenceOrder({ lesson, disabled, advanced, submitText, onSubmit, onHint, onEdit }: SentenceOrderProps) {
  const [started] = useState(() => Date.now());
  const [phrases] = useState(() => lesson.phrases && shuffleTiles(lesson.phrases));
  const [words] = useState(() => shuffleTiles(lesson.words));
  const [guided, setGuided] = useState(Boolean(phrases && !advanced));
  const [hint, setHint] = useState(false);
  const [chosen, setChosen] = useState<number[]>([]);
  const submitting = React.useRef(false);
  const [lastSubmitted, setLastSubmitted] = useState<string | null>(null);
  const tiles = (guided && phrases) || words;
  const complete = chosen.length > 0 && chosen.length === tiles.length;
  const replay = complete && lastSubmitted === chosen.map(id => tiles[id]).join(' ');
  const edit = (next: number[]) => {
    soundService.playClick();
    submitting.current = false;
    onEdit?.();
    setChosen(next);
  };
  const submit = () => {
    if (disabled || replay || submitting.current) return;
    const attempt = checkOrder(lesson, tiles, chosen, Date.now() - started);
    if (!attempt) return;
    submitting.current = true;
    setLastSubmitted(attempt.sentence);
    onSubmit(attempt);
  };
  const secondary = '!min-h-11 min-w-11 inline-flex items-center justify-center rounded-lg px-2 font-semibold text-sm text-stone-200 hover:bg-stone-700 disabled:opacity-40';
  return (
    <div data-order-mode={guided ? 'phrases' : 'words'} className="space-y-2 text-sm text-stone-100">
      <div className="flex flex-wrap items-center justify-between gap-1">
        {phrases && (
          <div className="inline-flex rounded-xl border border-stone-700 bg-stone-950 p-0.5" role="group" aria-label="Độ khó xếp câu">
            {[true, false].map(easy => (
              <button type="button" key={String(easy)} disabled={disabled} aria-pressed={guided === easy}
                onClick={() => { if (easy !== guided) { edit([]); setGuided(easy); } }}
                className={`!min-h-11 px-2 rounded-lg text-sm font-semibold ${guided === easy ? 'bg-amber-300 text-stone-950' : 'text-stone-300 hover:bg-stone-800'}`}>
                {easy ? 'Theo cụm' : 'Từng từ'}
              </button>
            ))}
          </div>
        )}
        <button type="button" aria-expanded={hint} disabled={disabled} className={`${secondary} gap-1 !text-amber-300`}
          onClick={() => { if (!hint) onHint?.(); setHint(!hint); }}>
          <Lightbulb size={16} aria-hidden /> {hint ? 'Ẩn mẹo' : 'Gợi ý'}
        </button>
      </div>
      {hint && (
        <p className="rounded-xl border border-amber-600/40 bg-amber-950/40 p-2 text-amber-100 leading-snug">
          {lesson.clue} <strong>Chữ cái đầu: {lesson.target.charAt(0)}.</strong>
          {onHint && <span className="block text-xs mt-1">Chiêu có gợi ý sẽ giảm sức đánh cơ bản.</span>}
        </p>
      )}
      <div className="flex flex-wrap gap-1.5 items-center min-h-14 rounded-xl border border-dashed border-amber-400/70 bg-stone-950/80 p-1.5"
        role="group" aria-label="Câu bạn xếp">
        {!chosen.length && <span className="px-1 text-stone-300 text-sm">Chạm để ghép, chạm lại để gỡ.</span>}
        {chosen.map(id => (
          <button key={id} type="button" disabled={disabled} aria-label={`Gỡ ${tiles[id]}`}
            onClick={() => edit(chosen.filter(key => key !== id))}
            className="inline-flex items-center gap-1 !min-h-11 max-w-full rounded-lg bg-amber-200 hover:bg-amber-100 text-stone-950 px-2 font-semibold text-left leading-snug">
            <span lang="en">{tiles[id]}</span><X size={13} className="shrink-0" aria-hidden />
          </button>
        ))}
      </div>
      {!complete && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Mảnh còn lại">
          {tiles.map((tile, id) => chosen.includes(id) ? null : (
            <button key={id} type="button" lang="en" disabled={disabled} onClick={() => edit([...chosen, id])}
              className="!min-h-11 max-w-full rounded-lg border border-stone-600 bg-stone-800 hover:border-amber-400 hover:bg-stone-700 px-2.5 text-left font-medium leading-snug">
              {tile}
            </button>
          ))}
        </div>
      )}
      <div className="flex flex-wrap gap-1 items-center">
        <button type="button" className={secondary} onClick={() => edit(chosen.slice(0, -1))} disabled={disabled || !chosen.length} aria-label="Hoàn tác" title="Hoàn tác">
          <Undo2 size={18} aria-hidden />
        </button>
        <button type="button" className={secondary} onClick={() => edit([])} disabled={disabled || !chosen.length} aria-label="Xếp lại" title="Xếp lại">
          <RotateCcw size={17} aria-hidden />
        </button>
        <span aria-live="polite" className="tabular-nums text-xs text-amber-200">{chosen.length}/{tiles.length}</span>
        <button type="button" onClick={submit} disabled={disabled || !complete || replay}
          className="ml-auto !min-h-11 flex-1 min-w-[7rem] rounded-xl bg-gradient-to-r from-amber-500 to-yellow-400 text-stone-950 disabled:opacity-50 px-2 font-bold text-sm">
          {submitText}
        </button>
      </div>
    </div>
  );
}

export function OrderReview({ lesson, correct, answer }: { lesson: OrderLesson; correct: boolean; answer: string | null }) {
  return (
    <div className="text-left text-sm leading-snug text-stone-200 space-y-1">
      {correct ? <strong lang="en" className="block text-emerald-200">{lesson.target}</strong> :
        <strong className="block text-amber-200">{orderFeedback(lesson, answer)}</strong>}
      <p>{lesson.clue}</p>
      {!correct && (
        <details>
          <summary className="cursor-pointer py-2 text-amber-300">Xem câu mẫu</summary>
          <p lang="en">{lesson.target}</p>
        </details>
      )}
    </div>
  );
}
