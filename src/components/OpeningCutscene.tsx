import React, { useEffect, useState } from 'react';
import { ArrowRight, X } from 'lucide-react';

interface OpeningCutsceneProps {
  playerName: string;
  onFinish: () => void;
}

const scenes = [
  {
    image: '/assets/game/story/opening-path.png',
    eyebrow: 'Một chuyến đi mới',
    line: 'Những con chữ từng làm ngôi làng sáng lên.',
  },
  {
    image: '/assets/game/story/lost-words.png',
    eyebrow: 'Rồi một ngày',
    line: 'Nhiều từ biến mất. Mọi người cần bạn giúp tìm lại.',
  },
  {
    image: '/assets/game/story/opening-path.png',
    eyebrow: 'Bắt đầu từ đây',
    line: 'Gặp Hồng Y Tông Chủ ở đầu đường. Mỗi bài học đưa bạn đi xa hơn.',
  },
];

export const OpeningCutscene: React.FC<OpeningCutsceneProps> = ({ playerName, onFinish }) => {
  const [index, setIndex] = useState(0);
  const next = () => index < scenes.length - 1 ? setIndex(index + 1) : onFinish();

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.repeat || event.isComposing || event.defaultPrevented) return;
      if (event.key === 'Escape') { onFinish(); return; }
      // Space/Enter on a focused button must activate that button, including Skip.
      if (event.target instanceof HTMLButtonElement) return;
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        next();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [index, onFinish]);

  const scene = scenes[index];
  return (
    <div className="cutscene fixed inset-0 z-[80] bg-[#07110f] text-white" role="dialog" aria-modal="true" aria-label="Câu chuyện mở đầu">
      <style>{storyStyles}</style>
      <div aria-hidden="true" className="story-landscape absolute inset-0 overflow-hidden pointer-events-none">
        {/* Keep the path mounted while the second painting downloads. These two
            layers and drifting petals require no WebGL or JS frame loop. */}
        <img src={scenes[0].image} alt="" className="story-painting" />
        <img src={scenes[1].image} alt="" className="story-painting story-ink"
          style={{ opacity: index === 1 ? 1 : 0 }} />
        <div className="story-haze absolute inset-0" />
        {Array.from({ length: 14 }, (_, i) => (
          <i key={i} className="story-petal" style={{
            left: (i * 17 % 108 - 10) + '%',
            animationDelay: (-i * 2.17) + 's',
            animationDuration: (i % 3 === 0 ? 10 : 16) + 's',
            opacity: index === 1 ? .25 : .74,
          }} />
        ))}
      </div>
      <button onClick={onFinish} className="absolute right-4 top-4 z-10 flex min-h-11 items-center gap-1 rounded-full bg-black/55 px-4 text-sm text-white backdrop-blur-md"
        style={{ top: 'max(1rem, env(safe-area-inset-top))', right: 'max(1rem, env(safe-area-inset-right))' }}>
        Bỏ qua <X size={15} />
      </button>
      <div className="story-text absolute bottom-0 left-0 right-0 mx-auto flex w-full max-w-3xl flex-col items-start gap-4 px-6 sm:px-10">
        <div className="flex gap-1.5" aria-label={`Cảnh ${index + 1} trên ${scenes.length}`}>
          {scenes.map((_, i) => <span key={i} className={`h-1 rounded-full motion-safe:transition-all ${i === index ? 'w-8 bg-amber-300' : 'w-3 bg-white/40'}`} />)}
        </div>
        <p className="text-xs font-semibold uppercase tracking-[.18em] text-amber-200">{scene.eyebrow}</p>
        <h2 aria-live="polite" aria-atomic="true" className="max-w-2xl break-words text-2xl font-semibold leading-snug drop-shadow-lg sm:text-4xl">
          {index === 2 ? `${playerName}, ${scene.line.charAt(0).toLowerCase()}${scene.line.slice(1)}` : scene.line}
        </h2>
        <button onClick={next} className="mt-1 flex min-h-12 shrink-0 items-center gap-3 rounded-full bg-amber-300 px-6 font-bold text-stone-950 active:scale-95">
          {index === scenes.length - 1 ? 'Bắt đầu chơi' : 'Tiếp'} <ArrowRight size={18} />
        </button>
      </div>
    </div>
  );
};

const storyStyles = `
.story-landscape { perspective:720px; }
.story-painting { position:absolute; inset:0; width:100%; height:100%; object-fit:cover; }
.story-haze { background:linear-gradient(0deg,#041412 0%,#051917de 18%,#04141222 62%,#020f152a 100%); }
.story-text { max-height:calc(100% - 76px - env(safe-area-inset-top)); overflow:auto; padding-bottom:max(2rem,env(safe-area-inset-bottom)); }
.story-text h2 { overflow-wrap:anywhere; text-shadow:0 2px 8px #00110e; }
@media (max-height:520px) {
  .story-haze { background:linear-gradient(0deg,#041412 0%,#041412cc 46%,#04141220 100%); }
  .story-text { gap:8px; padding-bottom:max(14px,env(safe-area-inset-bottom)); }
  .story-text h2 { font-size:clamp(17px,5.5vh,24px); line-height:1.32; }
}
@media (prefers-reduced-motion:no-preference) {
  .story-painting { animation:story-pan 24s ease-in-out infinite alternate; }
  .story-ink { animation-direction:alternate-reverse; transition:opacity .55s; }
  .story-petal {
    position:absolute; top:-4%; height:13px; width:7px; border-radius:95% 5% 70% 20%;
    background:linear-gradient(#ffd576,#fff1c6); animation:story-drift linear infinite;
    transition:opacity .45s;
  }
  .story-petal:nth-child(3n) { height:9px; width:5px; }
}
@keyframes story-pan {
  from { transform:scale(1.03) translate(-1%,.7%); }
  to { transform:scale(1.13) translate(2.3%,-2.2%); }
}
@keyframes story-drift {
  0% { transform:translate3d(-6vw,-10vh,-75px) rotateZ(-35deg); }
  38% { transform:translate3d(7vw,37vh,30px) rotateZ(195deg) rotateY(220deg); }
  68% { transform:translate3d(5vw,59vh,75px) rotateZ(310deg) rotateY(345deg); }
  100% { transform:translate3d(18vw,113vh,115px) rotateZ(535deg) rotateY(580deg); }
}
`;
