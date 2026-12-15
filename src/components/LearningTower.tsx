import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowLeft, ArrowRight, BookOpen, Castle, Check, ChevronRight, Feather, Flag,
  Gem, Lightbulb, RefreshCw, Volume2, X,
} from 'lucide-react';
import type { PlayerProfile } from '../types/game';
import { soundService } from '../services/sound';
import { speechService } from '../services/speechService';
import { WULIN_LESSONS, type WulinLesson } from '../learning/wulinLessons';
import {
  choicesFor, dueSoon, example, expected, gateCards, GATE_PASS, GATE_SIZE, judge, recordTurn,
  reviewBatch, reviewQueue, REVIEW_LIMIT, sealId, unitCards, unitRound, XP,
  type Result, type TowerCard, type TowerJournal, type Track,
} from '../learning/towerEngine';

type Mode = Track | 'gate' | 'due';
type Round = {
  mode: Mode;
  cards: TowerCard[];
  index: number;
  results: Result[];
  initialSeals: TowerJournal['seals'];
  initialLevel: number;
};
type Start = (mode: Mode, cards: TowerCard[]) => void;
const names = { read: 'Đọc hiểu', write: 'Luyện bút', gate: 'Ải liên hoàn', due: 'Ôn lại' };
const skills = { grammar: 'Ngữ pháp', vocabulary: 'Từ vựng', reading: 'Đọc hiểu', dialogue: 'Hội thoại' };
const primary = 'inline-flex items-center justify-center gap-2 rounded-xl bg-amber-200 px-4 py-3 font-bold text-stone-950 hover:bg-amber-100 disabled:opacity-40';
const secondary = 'inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 px-4 py-3 font-semibold text-amber-100 hover:bg-white/10';
const countCorrect = (results: Result[]) => results.filter(r => r === 'correct').length;
function dateLabel(time: number) {
  return new Date(time).toLocaleString('vi-VN', {
    day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
  });
}

function ReadAloud({ text }: { text: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => () => speechService.stop(), [text]);
  if (soundService.isMuted || !('speechSynthesis' in window)) return null;
  if (failed) return <small>Thiết bị chưa đọc được câu này.</small>;
  return (
    <button type="button" className="inline-flex min-h-11 items-center gap-2 text-xs font-bold text-amber-200"
      onClick={() => {
        speechService.stop();
        speechService.speak(text, { useStandardAudio: false, rate: 0.9, onError: () => setFailed(true) });
      }}>
      <Volume2 size={16} /> Nghe mẫu
    </button>
  );
}

function Library({ lesson, select, journal, start }: {
  lesson: WulinLesson; select: (l: WulinLesson) => void; journal?: TowerJournal; start: Start;
}) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const units = WULIN_LESSONS.filter(l => l.grade === lesson.grade);
  const group = units.filter(l => l.review === lesson.review);
  const queue = reviewQueue(journal, now);
  const soon = dueSoon(journal);
  const read = unitCards(lesson, 'read'), write = unitCards(lesson, 'write');
  const earned = (l: WulinLesson, mode: Track | 'gate') => !!journal?.seals[sealId(l, mode)];
  const unitSeals = (l: WulinLesson) => Number(earned(l, 'read')) + Number(earned(l, 'write'));
  const ledger = Object.keys(journal?.seals ?? {}).length;
  const gates = units.filter((l, i) => l.review !== units[i - 1]?.review);
  const revisited = Object.values(journal?.cards ?? {}).filter(m => m.stage >= 2).length;
  const missions = [
    { mode: 'read', cards: read, Icon: BookOpen, description: 'Chọn đáp án theo ngữ cảnh' },
    { mode: 'write', cards: write, Icon: Feather, description: 'Tự điền từ hoặc cụm từ' },
    { mode: 'gate', cards: gateCards(lesson, journal, now), Icon: Flag,
      description: 'Bài ' + group.map(l => l.unit).join(', ') + ' · Đúng ' + GATE_PASS + '/' + GATE_SIZE + ' câu' },
  ] as const;
  return (
    <div className="grid gap-4 md:grid-cols-[15rem_1fr] md:gap-6">
      <div>
        <div className="flex items-center justify-between gap-2">
          {([10, 11, 12] as const).map(grade =>
            <button key={grade} onClick={() => select(WULIN_LESSONS.find(l => l.grade === grade)!)}
              aria-pressed={lesson.grade === grade}
              className="min-h-11 flex-1 rounded-xl bg-white/5 font-bold hover:bg-white/10 aria-pressed:bg-amber-200 aria-pressed:text-stone-950">
              Lớp {grade}
            </button>
          )}
        </div>
        <div className="mt-2 grid grid-cols-5 gap-1 md:grid-cols-1">
          {units.map(l =>
            <button key={l.unitId} aria-label={'Bài ' + l.unit + ': ' + l.title}
              aria-pressed={lesson === l} onClick={() => select(l)}
              className="flex min-h-11 items-center justify-center gap-1 rounded-lg border border-transparent bg-white/[.03] px-1 text-xs text-stone-300 hover:bg-white/10 aria-pressed:border-amber-200/60 aria-pressed:bg-amber-200/10 aria-pressed:text-amber-100 md:justify-start md:gap-2 md:px-2">
              <b className="text-sm tabular-nums">{String(l.unit).padStart(2, '0')}</b>
              <span className="hidden min-w-0 flex-1 text-left leading-snug md:block">{l.title}</span>
              {unitSeals(l) === 2 ? <Check className="text-emerald-300" size={15} />
                : unitSeals(l) === 1 ? <Gem className="text-amber-300" size={12} /> : null}
            </button>
          )}
        </div>
      </div>

      <section className="min-w-0 space-y-3" key={lesson.unitId}>
        <div className="relative isolate overflow-hidden rounded-2xl border border-white/15 p-4 sm:p-5">
          <img alt="" className="absolute inset-0 -z-20 h-full w-full object-cover"
            src={'/assets/game/units/grade-' + lesson.grade + '/unit-' + String(lesson.unit).padStart(2, '0') + '-card.jpg'} />
          <div className="absolute inset-0 -z-10 bg-gradient-to-r from-[#091e20] via-[#091e20]/85 to-[#091e20]/25" />
          <div className="flex items-center gap-2 text-xs font-semibold text-amber-200">
            BÀI {lesson.unit} · <Gem size={14} /> {unitSeals(lesson)}/2 ấn
          </div>
          <h3 className="mt-2 font-wuxia text-2xl font-bold leading-tight text-white sm:text-3xl" lang="en">{lesson.title}</h3>
          <p className="mt-2 max-w-sm text-sm leading-relaxed text-white">{lesson.outcome}</p>
        </div>

        {queue.length > 0 && (
          <button onClick={() => start('due', reviewBatch(queue))}
            className="flex min-h-12 w-full items-center justify-between gap-3 rounded-xl border border-emerald-300/30 bg-emerald-200/10 px-4 py-2 text-left font-bold text-emerald-200 hover:bg-emerald-200/20">
            <RefreshCw size={17} /> <span className="flex-1">Ôn lại · {queue.length} câu đến hạn
              <small className="block font-normal text-stone-200">Cả 3 lớp · Ưu tiên câu sai · Tối đa {REVIEW_LIMIT} câu/lượt</small>
            </span><ChevronRight size={17} />
          </button>
        )}

        <details className="rounded-xl border border-white/10 bg-[#1c3031] px-3">
          <summary className="cursor-pointer py-3 font-semibold text-amber-100">
            Đọc bí kíp · {write.length} câu mẫu
          </summary>
          {write.map(({ question }) =>
            <article key={question.id} className="border-t border-white/10 pt-3">
              <p lang="en" className="select-text font-semibold leading-relaxed text-white">{example(question)}</p>
              <p className="mt-1 text-stone-300">{question.explanation}</p>
              <ReadAloud text={example(question)} />
            </article>
          )}
        </details>

        <div className="space-y-2">
          {missions.map(({ mode, cards, Icon, description }) => {
            const complete = earned(lesson, mode);
            const ready = cards.filter(c => journal?.cards[c.id]?.stage).length;
            return (
              <button key={mode} data-mission={mode}
                onClick={() => start(mode, mode === 'gate' ? cards : unitRound(lesson, mode, journal))}
                className="flex w-full items-center gap-3 rounded-xl border border-white/10 bg-white/5 p-3 text-left hover:border-amber-300/60 hover:bg-white/10">
                <Icon size={20} className="shrink-0 text-amber-200" />
                <span className="min-w-0 flex-1">
                  <b className="block text-stone-50">{names[mode]} {mode === 'gate' ? lesson.review : ' · ' + ready + '/' + cards.length}</b>
                  <span className="block text-xs leading-relaxed text-stone-300">{description}</span>
                </span>
                {complete ? <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-200"><Check size={14} /> Có ấn</span>
                  : <span className="text-xs font-bold text-amber-200">+{XP[mode]} XP</span>}
                <ChevronRight size={16} className="hidden sm:block" />
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-2">
          <span className="mr-auto text-xs text-stone-200">Ải lớp {lesson.grade}</span>
          {gates.map(l =>
            <button key={l.review} onClick={() => select(l)}
              aria-label={'Xem ải ' + l.review + (earned(l, 'gate') ? ', đã nhận ấn' : '')}
              aria-pressed={l.review === lesson.review}
              className="grid h-11 w-11 place-items-center rounded-xl border border-white/10 bg-white/5 text-sm font-bold text-amber-100 aria-pressed:border-amber-200">
              {earned(l, 'gate') ? <Gem className="text-emerald-200" size={18} /> : l.review}
            </button>
          )}
        </div>
        <div className="space-y-1 text-xs leading-relaxed text-stone-300">
          <p><b className="text-amber-200">{ledger}/72 ấn</b> · {revisited} câu nhớ đúng khi ôn đến hạn.</p>
          <p>Tự trả lời đúng để nhận ấn và XP một lần. Luyện tháp không mở khóa bản đồ chính.</p>
          {soon && !queue.length ? <p className="text-emerald-200">Lượt ôn tiếp theo: {dateLabel(soon)}.</p>
            : <p>Câu sai hoặc dùng gợi ý sẽ trở lại. Câu đã nhớ được ôn sau 1, 3, 7, 14 rồi 30 ngày.</p>}
        </div>
      </section>
    </div>
  );
}

function Exercise({ round, submit, next, journal }: {
  round: Round; submit: (answer: string, helped: boolean) => void; next: () => void; journal?: TowerJournal;
}) {
  const { index, cards, results, mode } = round;
  const card = cards[index];
  const { question, lesson, track } = card;
  const [answer, setAnswer] = useState('');
  const [helped, setHelped] = useState(false);
  const [choices] = useState(() => choicesFor(card, journal));
  const submitted = useRef(false);
  const result = results[index];
  const check = (text: string) => {
    if (submitted.current || !text.trim()) return;
    submitted.current = true;
    setAnswer(text);
    submit(text, helped);
  };
  const final = index === cards.length - 1;
  const memory = journal?.cards[card.id];
  const written = track === 'write';
  return (
    <section className="mx-auto max-w-xl space-y-4 sm:py-3">
      <div className="flex items-center justify-between gap-2 font-bold text-amber-200">
        <span>{names[mode]} · {index + 1}/{cards.length}</span>
        <span className="text-xs text-emerald-200">Đúng không gợi ý: {countCorrect(results)}</span>
      </div>
      {mode === 'gate' && <p className="text-xs text-stone-200">Vượt ải khi đúng ít nhất {GATE_PASS}/{GATE_SIZE} câu không cần gợi ý.</p>}
      <div className="flex gap-1.5" aria-hidden>
        {cards.map((c, i) =>
          <div key={c.id} className={'h-1 flex-1 rounded-full ' + (results[i] === 'correct' ? 'bg-emerald-300' : results[i] ?
            'bg-orange-300' : i === index ? 'bg-amber-100' : 'bg-white/15')} />
        )}
      </div>
      <div>
        <p className="text-xs font-semibold text-stone-300">Lớp {lesson.grade} · Bài {lesson.unit} · {skills[question.kind]}</p>
        <h3 lang="en" className="mt-2 select-text text-lg font-semibold leading-relaxed text-white sm:text-xl">{question.prompt}</h3>
      </div>
      {!result && written && !helped && (
        <form onSubmit={e => { e.preventDefault(); check(answer); }} className="space-y-3">
          <label className="block text-stone-200">
            Điền phần còn thiếu, không cần chép cả câu
            <input value={answer} onChange={e => setAnswer(e.target.value)} maxLength={100}
              autoComplete="off" autoCapitalize="none" spellCheck={false} aria-label="Từ còn thiếu"
              className="mt-2 min-h-12 w-full select-text rounded-xl border border-amber-300/60 bg-black/20 px-4 text-base text-white focus:outline-amber-200" />
          </label>
          <button className={primary + ' w-full'} disabled={!answer.trim()}>Kiểm tra <ArrowRight size={17} /></button>
          <button type="button" className="flex min-h-11 items-center gap-2 text-sm text-amber-200" onClick={() => setHelped(true)}>
            <Lightbulb size={18} /> Gợi ý: chuyển sang chọn đáp án
          </button>
        </form>
      )}
      {!result && (!written || helped) && (
        <div className="space-y-2">
          {helped && <p className="text-xs text-amber-100">Lượt có gợi ý sẽ được ôn lại bằng cách tự viết.</p>}
          {choices.map((text, i) =>
            <button key={text} onClick={() => check(text)} className="flex min-h-12 w-full items-center gap-3 rounded-xl border border-white/15 bg-white/5 p-3 text-left text-base text-white hover:border-amber-300 hover:bg-white/10">
              <b className="text-xs text-amber-200">{String.fromCharCode(i + 65)}</b><span lang="en">{text}</span>
            </button>
          )}
        </div>
      )}
      {result && (
        <>
          <article role="status" aria-live="polite" className="space-y-2 rounded-xl border border-white/15 bg-white/5 p-4">
            <b className={result === 'correct' ? 'text-emerald-200' : 'text-amber-200'}>
              {result === 'correct' ? 'Chính xác!' : result === 'assisted' ? 'Đúng với gợi ý' : 'Chưa khớp đáp án'}
            </b>
            {result === 'miss' && <p className="text-stone-300">Bạn trả lời: <span lang="en">{answer}</span></p>}
            <p className="select-text text-base font-bold text-white">Đáp án: <span lang="en">{expected(question)}</span></p>
            {written && <p lang="en" className="select-text italic text-stone-200">{example(question)}</p>}
            <p className="leading-relaxed text-stone-100">{question.explanation}</p>
            <p className="text-xs text-stone-300">
              {result === 'correct' && memory ? 'Ôn lại: ' + dateLabel(memory.due) : 'Đã thêm vào lượt ôn lại.'}
            </p>
          </article>
          <button autoFocus className={primary + ' w-full'} onClick={next}>
            {final ? 'Xem kết quả' : 'Câu tiếp theo'} <ArrowRight size={17} />
          </button>
        </>
      )}
    </section>
  );
}

function Recap({ round, profile, lesson, start, back, select }: {
  round: Round; profile: PlayerProfile; lesson: WulinLesson;
  start: Start; back: () => void; select: (l: WulinLesson) => void;
}) {
  const journal = profile.learningTower;
  const { cards, results, mode, initialSeals, initialLevel } = round;
  const retry = cards.filter((_, i) => results[i] !== 'correct');
  const newSeals = Object.keys(journal?.seals ?? {}).filter(k => !initialSeals[k]);
  const xp = newSeals.reduce((sum, k) => sum + XP[k.split(':')[0] as keyof typeof XP], 0);
  const correct = countCorrect(results);
  const nextLesson = WULIN_LESSONS[WULIN_LESSONS.indexOf(lesson) + 1];
  const nextDue = reviewQueue(journal, Date.now());
  const failedGate = mode === 'gate' && correct < GATE_PASS;
  return (
    <div className="mx-auto max-w-lg space-y-4 text-center sm:py-4">
      <Gem className="mx-auto text-amber-200" size={36} />
      <h3 className="font-wuxia text-2xl font-bold text-white">
        {mode === 'gate' ? failedGate ? 'Cần luyện thêm' : 'Vượt ải thành công!' : 'Hoàn tất lượt luyện'}
      </h3>
      <p className="text-emerald-200">Tự trả lời đúng <b>{correct}/{cards.length}</b> câu</p>
      {xp > 0 && <p className="rounded-xl bg-amber-100/10 p-3 font-bold text-amber-200">
        +{newSeals.length} ấn · +{xp} XP {profile.stats.level > initialLevel && ' · Lên cấp ' + profile.stats.level}
      </p>}
      {retry.length > 0 && (
        <div className="rounded-xl bg-black/15 p-3 text-left">
          <h4 className="font-bold text-amber-200">Còn {retry.length} câu sai hoặc dùng gợi ý</h4>
          {retry.map(({ id, lesson: l, question: q }) =>
            <details key={id} className="mt-2 border-t border-white/10 text-stone-200">
              <summary className="cursor-pointer py-3">Lớp {l.grade} · Bài {l.unit} · {skills[q.kind]} · <b lang="en">{expected(q)}</b></summary>
              <p lang="en" className="mb-1 text-white">{q.prompt}</p>
              <p>{q.explanation}</p>
            </details>
          )}
        </div>
      )}
      <div className="grid gap-2">
        {retry.length > 0 && <button className={primary} onClick={() => start('due', retry)}>Ôn {retry.length} câu vừa vấp</button>}
        {failedGate && <button className={secondary} onClick={() => start('gate', gateCards(lesson, journal, Date.now()))}>
          Thử ải mới · Cần đúng {GATE_PASS}/{GATE_SIZE}
        </button>}
        {!retry.length && mode === 'read' && <button className={primary} onClick={() => start('write', unitRound(lesson, 'write', journal))}>Thử tự điền từ <Feather size={16} /></button>}
        {!retry.length && mode === 'write' && <button className={primary} onClick={() => start('gate', gateCards(lesson, journal, Date.now()))}>Thử ải liên hoàn {lesson.review} <Flag size={16} /></button>}
        {!retry.length && mode === 'due' && nextDue.length > 0 && <button className={primary} onClick={() => start('due', reviewBatch(nextDue))}>Ôn tiếp · Còn {nextDue.length} câu</button>}
        {nextLesson && mode !== 'due' && <button className={secondary} onClick={() => { select(nextLesson); back(); }}>
          Sang bài {nextLesson.unit} · Lớp {nextLesson.grade} <ArrowRight size={16} />
        </button>}
        <button className={secondary} onClick={back}>Về tháp</button>
      </div>
    </div>
  );
}

interface Props {
  profile: PlayerProfile;
  setProfile: React.Dispatch<React.SetStateAction<PlayerProfile | null>>;
  onClose: () => void;
}

export default function LearningTower({ profile, setProfile, onClose }: Props) {
  const journal = profile.learningTower;
  const [lesson, select] = useState(() => WULIN_LESSONS.find(l => l.unitId === (journal?.lastUnit ?? profile.selectedUnitId)) ?? WULIN_LESSONS[0]);
  const [round, setRound] = useState<Round>();
  const main = useRef<HTMLDivElement>(null);
  const start: Start = (mode, cards) => {
    if (cards.length === 0) return;
    soundService.playClick();
    setRound({ mode, cards, index: 0, results: [], initialSeals: journal?.seals ?? {}, initialLevel: profile.stats.level });
  };
  const back = () => setRound(undefined);
  const submit = (answer: string, helped: boolean) => {
    if (!round || round.results.length !== round.index) return;
    const card = round.cards[round.index];
    const result = judge(card, answer, helped);
    const results = [...round.results, result];
    const gate = round.mode === 'gate' && results.length === round.cards.length
      ? { total: results.length, independent: countCorrect(results) } : undefined;
    const now = Date.now();
    setProfile(p => p && recordTurn(p, { card, result, gate, now }));
    setRound({ ...round, results });
    if (result === 'correct') soundService.playGong();
    else soundService.playClick();
  };
  const next = () => setRound(r => r && r.results.length === r.index + 1 ? { ...r, index: r.index + 1 } : r);
  const finished = round && round.index === round.cards.length;
  useLayoutEffect(() => {
    const panel = main.current;
    if (!panel) return;
    panel.scrollTop = 0;
    panel.focus({ preventScroll: true });
  }, [round?.index, round?.mode]);
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="tower-title"
      className="fixed inset-0 z-[60] grid place-items-center bg-[#030b10]/90 p-4 text-sm text-stone-100"
      onKeyDown={e => { if (e.key === 'Escape' && !e.nativeEvent.isComposing) { round ? back() : onClose(); } }}>
      <div className="flex h-full max-h-[46rem] min-h-0 w-full min-w-0 max-w-[54rem] flex-col overflow-hidden rounded-2xl border border-amber-200/30 bg-gradient-to-br from-[#142a2c] via-[#122225] to-[#10191b] shadow-2xl">
        <header className="flex shrink-0 items-center gap-2 border-b border-white/10 px-3 py-1.5 text-amber-100 sm:px-5 sm:py-3">
          {round ? <button className="grid h-11 w-11 place-items-center rounded-full hover:bg-white/10" onClick={back} aria-label="Về tháp"><ArrowLeft size={21} /></button>
            : <Castle className="mx-1" size={23} />}
          <h2 id="tower-title" className="flex-1 font-wuxia text-lg font-bold sm:text-2xl">Tháp Văn Xương</h2>
          <button className="grid h-11 w-11 place-items-center rounded-full hover:bg-white/10" onClick={onClose} aria-label="Đóng tháp"><X size={21} /></button>
        </header>
        <div ref={main} tabIndex={-1} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 outline-none [overflow-wrap:anywhere] sm:p-5">
          {!round ? <Library lesson={lesson} select={select} journal={journal} start={start} />
            : finished ? <Recap round={round} profile={profile} lesson={lesson} start={start} back={back} select={select} />
            : <Exercise key={round.index} round={round} journal={journal} submit={submit} next={next} />}
        </div>
      </div>
    </div>
  );
}
