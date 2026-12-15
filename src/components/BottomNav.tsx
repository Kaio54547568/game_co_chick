import React from 'react';
import { BookOpen, Backpack, ListTodo, Settings2, Hand, Repeat2, Castle } from 'lucide-react';
import { soundService } from '../services/sound';
import { eventBus } from '../game/EventBus';

export interface InteractiveCandidateItem {
  id: string;
  name: string;
  type: string;
  icon: string;
  prompt: string;
  isSelected: boolean;
}

interface BottomNavProps {
  onOpenQuests: () => void;
  onOpenVocabulary: () => void;
  onOpenTower: () => void;
  towerDue: number;
  onOpenInventory: () => void;
  onOpenSettings: () => void;
  isNearZone: boolean;
  nearZonePrompt?: string;
  candidates?: InteractiveCandidateItem[];
  selectedIndex?: number;
}

export const BottomNav: React.FC<BottomNavProps> = ({ onOpenQuests, onOpenVocabulary, onOpenTower, towerDue, onOpenInventory, onOpenSettings, isNearZone, nearZonePrompt, candidates = [] }) => {
  const action = () => { soundService.playClick(); eventBus.emit('interactAction'); };
  const buttons = [
    { label: 'Việc cần làm', icon: ListTodo, onClick: onOpenQuests },
    { label: 'Học từ', icon: BookOpen, onClick: onOpenVocabulary },
    { label: 'Đồ của bạn', icon: Backpack, onClick: onOpenInventory },
    { label: 'Cài đặt', icon: Settings2, onClick: onOpenSettings },
  ];
  return (
    <div className="game-controls pointer-events-none absolute bottom-0 right-0 z-40 flex flex-col items-end gap-2 p-3 sm:p-5">
      {isNearZone && <div className="world-action pointer-events-auto flex max-w-[min(55vw,22rem)] flex-col items-end gap-2">
        {candidates.length > 1 && <div className="flex max-w-full items-center gap-1 overflow-x-auto rounded-full border border-white/15 bg-stone-950/85 p-1 backdrop-blur-md">
          {candidates.map(c => <button key={c.id} aria-pressed={c.isSelected} onClick={() => eventBus.emit('selectInteractiveZone', c.id)} className={`min-h-9 shrink-0 rounded-full px-3 text-xs ${c.isSelected ? 'bg-amber-300 font-bold text-stone-950' : 'text-white'}`}>{c.name}</button>)}
          <button aria-label="Đổi chỗ chọn" onClick={() => eventBus.emit('cycleInteractiveZone')} className="min-h-9 shrink-0 px-2 text-white"><Repeat2 size={16} /></button>
        </div>}
        <button onClick={action} data-action="interact" aria-keyshortcuts="E"
          className="flex min-h-12 max-w-full items-center gap-2 rounded-3xl bg-amber-300 px-4 py-2 text-left text-sm font-bold leading-tight text-stone-950 shadow-xl active:scale-95">
          <Hand size={18} className="shrink-0" />
          <span className="line-clamp-2">{nearZonePrompt || 'Nói chuyện'}</span>
        </button>
      </div>}
      <nav aria-label="Công cụ" className="pointer-events-auto grid grid-cols-4 min-[430px]:grid-cols-5 gap-1 rounded-2xl border border-white/15 bg-stone-950/78 p-1.5 shadow-xl backdrop-blur-md">
        <button onClick={() => { soundService.playClick(); onOpenTower(); }}
          title="Tháp Văn Xương · Luyện tiếng Anh lớp 10–12" aria-label="Tháp Văn Xương"
          className="relative col-span-4 flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-xl bg-amber-200 text-stone-950 hover:bg-amber-100 min-[430px]:col-span-1 min-[430px]:flex-col sm:min-w-16">
          <Castle size={20} />
          <b className="text-xs min-[430px]:text-[10px]">Luyện tháp</b>
          {towerDue > 0 && <b className="absolute -right-1 -top-1 rounded-full bg-rose-700 px-1.5 text-[11px] text-white">{towerDue}</b>}
        </button>
        {buttons.map(({ label, icon: Icon, onClick }) => <button key={label} onClick={() => { soundService.playClick(); onClick(); }} title={label} aria-label={label} className="flex min-h-11 min-w-11 flex-col items-center justify-center rounded-xl text-stone-100 hover:bg-white/10 active:scale-95 sm:min-w-16"><Icon size={20} /><span className="hidden text-[10px] sm:block">{label}</span></button>)}
      </nav>
    </div>
  );
};
