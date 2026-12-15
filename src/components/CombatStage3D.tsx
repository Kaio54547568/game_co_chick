import React, { useEffect, useRef, useState } from 'react';
import { eventBus } from '../game/EventBus';
import type { DuelAction } from '../game3d/combat/CombatChoreographer3D';
import { CombatStageEngine3D, type CombatStageOptions } from '../game3d/combat/CombatStageEngine3D';

export type CombatStageAction = DuelAction & { seq: number };
export interface CombatStage3DProps extends CombatStageOptions {
  actionEvent: CombatStageAction | null;
  onContactFrame?: (seq: number) => void;
  isPhaseTransitioning: boolean;
  className?: string;
}

function PaintedDuel({ enemy, playerGender }: CombatStageOptions) {
  const fallback = '/assets/game/characters/bosses/loan_ngu_kiem_ma.png';
  return (
    <div className="absolute inset-0 flex justify-around items-end bg-cover bg-center pb-2"
      style={{ backgroundImage: 'linear-gradient(#12172a33,#1d132355),url(/assets/game/combat/courtyard_arena.jpg)' }}>
      <img src={'/assets/game/characters/player/' + playerGender + '_idle.png'} alt=""
        className="w-1/3 h-3/4 object-contain object-bottom drop-shadow-2xl" />
      <img src={enemy.spriteKey || fallback} alt="" className="w-1/3 h-5/6 object-contain object-bottom drop-shadow-2xl"
        onError={e => { if (e.currentTarget.getAttribute('src') !== fallback) e.currentTarget.src = fallback; }} />
    </div>
  );
}

/**
 * Place in a positioned parent with a nonzero height. React keeps the HP bars,
 * feedback, quote banner and all input above the pointer-transparent stage.
 * Start with actionEvent=null (auto intro). Increment seq once per resolved
 * attack or outcome. A simultaneous dialogue buff belongs on the attack event
 * as buff: 'shield'|'weaken'|'atk_boost'; do not race two React state writes.
 * The existing isPhaseTransitioning banner initiates the 2s storm automatically.
 */
export function CombatStage3D(props: CombatStage3DProps) {
  const host = useRef<HTMLDivElement>(null);
  const engine = useRef<CombatStageEngine3D | null>(null);
  const sequence = useRef(-Infinity);
  const [fallback, setFallback] = useState(false);
  const { unitId, enemy, encounterId, playerEquipment, playerGender, quality, paused,
    bossPhase, isPhaseTransitioning, actionEvent } = props;

  useEffect(() => {
    if (!host.current) return;
    eventBus.emit('combatStageActive', true);
    sequence.current = -Infinity;
    const lost = () => setFallback(true);
    const restored = () => setFallback(false);
    try {
      const stage = engine.current = new CombatStageEngine3D(host.current, props);
      stage.canvas.addEventListener('webglcontextlost', lost);
      stage.canvas.addEventListener('webglcontextrestored', restored);
      setFallback(false);
    } catch (error) {
      console.warn('Lôi đài 3D: dùng tranh dự phòng.', error);
      // Losing the canvas must never strand an in-progress lesson.
      setFallback(true);
    }
    return () => {
      const stage = engine.current;
      engine.current = null;
      stage?.canvas.removeEventListener('webglcontextlost', lost);
      stage?.canvas.removeEventListener('webglcontextrestored', restored);
      try { stage?.dispose(); }
      finally { eventBus.emit('combatStageActive', false); }
    };
  }, [unitId, enemy.id, encounterId]);

  useEffect(() => {
    const stage = engine.current;
    if (!stage) return;
    stage.setAvatar(playerGender, playerEquipment);
    stage.setQuality(quality);
    if (paused) stage.pause();
    else stage.resume();
    if (actionEvent && actionEvent.seq > sequence.current) {
      stage.play(actionEvent, () => props.onContactFrame?.(actionEvent.seq));
      sequence.current = actionEvent.seq;
    }
    if (isPhaseTransitioning) stage.choreography.queuePhase2();
    else if (bossPhase !== stage.choreography.phase) stage.choreography.setPhase(bossPhase);
  }, [unitId, enemy.id, encounterId, actionEvent, bossPhase, isPhaseTransitioning, paused, playerGender, playerEquipment, quality]);

  useEffect(() => {
    // The painted fallback uses the visible DOM hit indicator, not a GL frame.
    if (fallback && actionEvent) props.onContactFrame?.(actionEvent.seq);
  }, [fallback, actionEvent, props.onContactFrame]);

  return (
    <div aria-hidden="true" data-combat-stage={fallback ? 'painted' : '3d'}
      className={'absolute inset-0 pointer-events-none overflow-hidden ' + (props.className ?? '')}>
      <div ref={host} className="absolute inset-0" />
      {fallback && <PaintedDuel {...props} />}
      <div className="absolute inset-0"
        style={{ background: 'radial-gradient(ellipse at 50% 49%,transparent 49%,rgba(12,10,20,.38) 100%)' }} />
    </div>
  );
}
