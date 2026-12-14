import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowRight, Check, MoveHorizontal, RotateCcw } from 'lucide-react';
import type { Gender, PlayerProfile } from '../types/game';
import type { StartBackdrop3D } from '../game3d/preview/StartBackdrop3D';
import { soundService } from '../services/sound';

interface StartScreenProps {
  existingProfile: PlayerProfile | null;
  onStartNewGame: (name: string, gender: Gender) => void;
  onResumeGame: () => void;
}

const names: Record<Gender, string> = { male: 'Nam Tiêu Dao', female: 'Nữ Linh Lung' };
const portrait = (gender: Gender) => '/assets/game/characters/player/' + gender + '_idle.png';
const defaultName = 'Tiểu Thiếu Hiệp';

/** The sky, gate and selected player all live in one renderer. The two small
 * portrait buttons are ordinary HTML and remain usable before the chunk loads. */
function Vista({ gender, gear }: { gender: Gender; gear?: PlayerProfile['equipment'] }) {
  const host = useRef<HTMLDivElement>(null);
  const live = useRef<StartBackdrop3D>();
  const selection = useRef({ gender, gear });
  const drag = useRef<{ id: number; x: number; moved: boolean }>();
  const [visible, setVisible] = useState(false);

  useLayoutEffect(() => {
    selection.current = { gender, gear };
    live.current?.setAvatar(gender, gear);
  }, [gender, gear]);

  useEffect(() => {
    if (typeof WebGL2RenderingContext === 'undefined') return;
    let cancelled = false;
    void import('../game3d/preview/StartBackdrop3D').then(({ StartBackdrop3D }) => {
      if (cancelled || !host.current) return;
      const current = selection.current;
      live.current = new StartBackdrop3D(host.current, current.gender, current.gear, setVisible);
    }).catch(error => {
      if (!cancelled) console.warn('Sơn Môn: dùng tranh mở đầu.', error);
    });
    return () => {
      cancelled = true;
      live.current?.dispose();
      live.current = undefined;
    };
  }, []);

  const endTurn = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (drag.current?.id !== event.pointerId) return;
    live.current?.setDragging(false);
    drag.current = undefined;
  };
  return (
    <div className="wulin-vista" data-start-scene={visible ? '3d' : 'painted'} data-hero={gender}>
      <img src="/assets/game/story/opening-path.png" alt="" draggable={false}
        className="pointer-events-none absolute inset-0 h-full w-full object-cover" />
      <div ref={host} aria-hidden="true"
        className={'pointer-events-none absolute inset-0 ' + (visible ? 'opacity-100 motion-safe:transition-opacity motion-safe:duration-500' : 'opacity-0')} />
      <div className="wulin-ink absolute inset-0 pointer-events-none" />
      {visible && (
        <button type="button" aria-label={'Xoay nhân vật ' + names[gender]} className="wulin-spin"
          onPointerDown={event => {
            if (!event.isPrimary || event.button !== 0) return;
            drag.current = { id: event.pointerId, x: event.clientX, moved: false };
            event.currentTarget.setPointerCapture(event.pointerId);
            live.current?.setDragging(true);
          }}
          onPointerMove={event => {
            const press = drag.current;
            if (!press || press.id !== event.pointerId) return;
            const dx = event.clientX - press.x;
            if (!press.moved && Math.abs(dx) < 4) return;
            press.moved = true;
            press.x = event.clientX;
            live.current?.turn(dx * .018);
          }}
          onPointerUp={event => {
            if (drag.current?.id === event.pointerId && !drag.current.moved) live.current?.turn(Math.PI / 4);
            endTurn(event);
          }}
          onPointerCancel={endTurn} onLostPointerCapture={endTurn}
          onClick={event => { if (!event.detail) live.current?.turn(Math.PI / 4); }}
          onKeyDown={event => {
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
            event.preventDefault();
            live.current?.turn((event.key === 'ArrowRight' ? 1 : -1) * Math.PI / 8);
          }}>
          <span className="inline-flex items-center gap-2 whitespace-nowrap rounded-full bg-[#091e22]/75 px-3 py-1.5 text-xs font-medium text-amber-50">
            <MoveHorizontal size={15} aria-hidden /> Kéo để xoay
          </span>
        </button>
      )}
    </div>
  );
}

export const StartScreen: React.FC<StartScreenProps> = ({ existingProfile, onStartNewGame, onResumeGame }) => {
  const [gender, setGender] = useState<Gender>('male');
  const [name, setName] = useState(defaultName);
  const [showForm, setShowForm] = useState(!existingProfile);
  const resume = !showForm ? existingProfile : null;
  return (
    <main className="start-screen fixed inset-0 z-50 overflow-y-auto bg-[#071d20] text-[#fff5de]">
      <style>{styles}</style>
      <div className="wulin-cover">
        <Vista gender={resume?.gender ?? gender} gear={resume?.equipment} />
        <div className="wulin-panel">
          <header className="wulin-title">
            <h1>
              <span className="flex items-center gap-3 text-xs font-semibold uppercase tracking-[.32em] text-amber-200 sm:text-sm">
                <svg width="58" height="22" viewBox="0 0 58 22" aria-hidden="true">
                  <path fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round"
                    d="M1 18L14 8l7 5 11-11 13 12 4-3 8 7H1ZM18 16l6-5m3-3 5 3 4-3M8 21h38" />
                </svg>
                Global Success
              </span>
              <span className="wulin-mark">Wulin</span>
            </h1>
            <p className="wulin-subtitle">Học tiếng Anh qua từng chặng đường.</p>
          </header>
          {resume ? (
            <div className="wulin-controls">
              <div className="flex min-w-0 items-center gap-4 rounded-xl border border-amber-100/25 bg-[#082124]/80 p-3">
                <img src={portrait(resume.gender)} alt="Nhân vật của bạn" className="h-16 w-14 object-contain" />
                <div className="min-w-0">
                  <strong className="block break-words text-lg">{resume.name}</strong>
                  <span className="text-sm text-amber-100">Lớp {resume.selectedGrade || 10} · Bài {parseInt((resume.selectedUnitId || 'g10-u01').split('-u')[1] || '1', 10)}</span>
                </div>
              </div>
              <button type="button" onClick={() => { soundService.playGong(); onResumeGame(); }} className="wulin-cta">
                Chơi tiếp <ArrowRight size={19} aria-hidden />
              </button>
              <button type="button" onClick={() => setShowForm(true)} className="flex min-h-11 items-center justify-center gap-2 text-sm text-stone-200 hover:text-amber-200">
                <RotateCcw size={15} aria-hidden /> Chơi lại từ đầu
              </button>
            </div>
          ) : (
            <form className="wulin-controls" onSubmit={event => {
              event.preventDefault();
              soundService.playGong();
              onStartNewGame(name.trim() || defaultName, gender);
            }}>
              <fieldset className="min-w-0">
                <legend>Chọn nhân vật</legend>
                <div className="grid grid-cols-2 gap-3">
                  {(['male', 'female'] as const).map(choice => (
                    <button key={choice} type="button" onClick={() => setGender(choice)} aria-pressed={gender === choice}
                      className="wulin-portrait">
                      <img src={portrait(choice)} alt="" draggable={false} className="object-contain" />
                      <span>{names[choice]}</span>
                      {gender === choice && <Check size={15} aria-hidden strokeWidth={3} className="absolute right-2 top-2 text-amber-200" />}
                    </button>
                  ))}
                </div>
              </fieldset>
              <label>Tên của bạn
                <input value={name} onChange={e => setName(e.target.value)} maxLength={20}
                  className="mt-2 block min-h-12 w-full rounded-xl border border-[#fbebcb]/35 bg-[#021217]/70 px-4 text-base font-normal text-white outline-none focus:border-amber-300" placeholder="Nhập tên" />
              </label>
              <button type="submit" className="wulin-cta">Bắt đầu <ArrowRight size={19} aria-hidden /></button>
              {existingProfile && <button type="button" onClick={() => setShowForm(false)} className="min-h-11 text-sm text-stone-200 hover:text-amber-200">Quay lại</button>}
            </form>
          )}
        </div>
      </div>
    </main>
  );
};

const styles = `
.start-screen { font-family:"Be Vietnam Pro",sans-serif; }
.start-screen button:focus-visible { outline:2px solid #ffe296; outline-offset:4px; }
.wulin-cover { position:relative; display:flex; align-items:center; min-height:100%; }
.wulin-vista { --hero-x:.712; position:absolute; inset:0; overflow:hidden; }
.wulin-ink {
  background:linear-gradient(90deg,#061b20 0%,#071d20ef 23%,#071d20c9 35%,#071d2030 54%,transparent 68%),
    linear-gradient(0deg,#03161dbf,transparent 22%),radial-gradient(ellipse at 69% 44%,transparent 39%,#071f243b 69%,#071f24aa);
}
.wulin-spin {
  position:absolute; left:calc(100% * var(--hero-x)); transform:translateX(-50%); width:min(46%,28rem);
  top:32%; height:64%; display:flex; align-items:flex-end; justify-content:center; touch-action:pan-y;
  cursor:grab; border-radius:1.5rem; -webkit-tap-highlight-color:transparent;
}
.wulin-spin:active { cursor:grabbing; }
.wulin-panel {
  position:relative; width:clamp(300px,34vw,440px); margin-left:max(7vw,env(safe-area-inset-left));
  padding-top:max(1.5rem,env(safe-area-inset-top)); padding-bottom:max(1.5rem,env(safe-area-inset-bottom));
}
.wulin-title { margin-bottom:clamp(22px,4.8vh,48px); }
.wulin-mark {
  display:block; width:fit-content; font-weight:700; letter-spacing:.024em; text-transform:uppercase;
  font-size:clamp(68px,8.75vw,112px); line-height:1.2; margin-left:-.035em;
  background:linear-gradient(#fffbde 20%,#ffde91 64%,#e49e52 90%);
  background-clip:text; -webkit-background-clip:text; color:transparent;
}
.wulin-subtitle { color:#e5e9dd; font-size:clamp(14px,1.18vw,17px); margin-top:6px; }
.wulin-controls { display:grid; gap:clamp(16px,2.8vh,26px); }
.wulin-controls legend, .wulin-controls label { font-size:.875rem; font-weight:600; }
.wulin-controls legend { margin-bottom:.55rem; }
.wulin-portrait {
  min-width:0; position:relative; display:flex; gap:4px; flex-direction:column; align-items:center; justify-content:center;
  background:#081d21bf; border:1px solid #fff4d93d; padding:10px 3px; border-radius:.8rem;
  font-size:.875rem; font-weight:600; transition:background .16s,border-color .16s;
}
.wulin-portrait img { height:clamp(60px,9.4vh,88px); width:80%; }
.wulin-portrait:hover { border-color:#fcda89; }
.wulin-portrait[aria-pressed=true] {
  color:#ffe197; border-color:#ffd476;
  background:radial-gradient(ellipse at center top,#c18f43a8,#59452ad1 68%,#342c1f);
  box-shadow:inset 0 0 0 3px #211d1a66;
}
.wulin-cta {
  display:flex; gap:12px; align-items:center; justify-content:center; min-height:54px; border-radius:.8rem;
  color:#22170b; font-size:1.02rem; font-weight:700; border:1px solid #ffe6ac;
  background:linear-gradient(115deg,#f7b84f,#ffe7a0 54%,#f4bb58);
  box-shadow:0 8px 30px #160e0680, inset 0 -3px 0 #ba6c2852;
}
.wulin-cta:hover { filter:brightness(1.08); }
.wulin-cta:active { transform:scale(.985); }
@media (max-height:620px) and (min-aspect-ratio:1/1) {
  .wulin-panel { padding-block:12px; margin-left:max(4vw,env(safe-area-inset-left)); width:clamp(245px,41vw,395px); }
  .wulin-title { margin-bottom:12px; }
  .wulin-mark { font-size:clamp(36px,11vh,64px); }
  .wulin-controls { gap:10px; }
  .wulin-portrait { padding:4px 2px; font-size:12px; }
  .wulin-portrait img { height:42px; }
  .wulin-controls input, .wulin-cta { min-height:44px; }
  .wulin-controls legend, .wulin-controls label { font-size:.8rem; }
  .wulin-subtitle { display:none; }
  .wulin-ink { background:linear-gradient(90deg,#061b20 0%,#061b20c9 42%,transparent 63%); }
  .wulin-spin { height:66%; padding-bottom:env(safe-area-inset-bottom); }
}
@media (max-aspect-ratio:1/1), (max-width:540px) {
  .wulin-cover { flex-direction:column; }
  .wulin-vista { --hero-x:.5; position:relative; flex:1 0 195px; width:100%; }
  .wulin-ink { background:linear-gradient(0deg,#071d20,transparent 19%),radial-gradient(ellipse at center,transparent 45%,#091f234d); }
  .wulin-panel { margin:0; width:min(90%,440px); padding-top:0; padding-bottom:max(1.2rem,env(safe-area-inset-bottom)); }
  .wulin-title { margin-bottom:clamp(12px,2.3vh,24px); }
  .wulin-title h1 { display:flex; align-items:center; justify-content:space-between; gap:8px; }
  .wulin-title h1 > span:first-child { max-width:120px; font-size:11px; letter-spacing:.19em; gap:8px; }
  .wulin-title svg { flex-shrink:0; width:36px; }
  .wulin-mark { font-size:clamp(34px,11vw,55px); }
  .wulin-controls { gap:clamp(12px,2vh,20px); }
  .wulin-portrait { font-size:13px; padding:6px; }
  .wulin-portrait img { height:clamp(42px,7.4vh,76px); }
  .wulin-cta { min-height:48px; }
  .wulin-subtitle { text-align:center; margin:4px 0 0; font-size:13px; }
  .wulin-spin { width:70%; height:67%; padding-bottom:1%; }
  .wulin-spin > span { font-size:11px; padding:4px 10px; }
}
@media (forced-colors:active) { .wulin-mark { color:CanvasText; } }
`;
