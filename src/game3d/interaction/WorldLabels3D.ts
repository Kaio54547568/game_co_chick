import { Group, Vector3, type Camera } from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { logicalToWorldXZ, type Vec2Logical } from '../core/CoordinateMapper';
import type { ResourceTracker } from '../core/ResourceTracker';
import { getWalkHeight } from '../physics/TerrainHeight';
import type { Disposable, InteractiveZone3D as Zone } from '../types';
import type { InteractionSystem3D, NearInteractiveZone3D } from './InteractionSystem3D';

interface Badge {
  object: CSS2DObject;
  button: HTMLButtonElement;
  title: HTMLSpanElement;
}

interface Nameplate extends Badge {
  zone: Zone;
  portrait?: HTMLImageElement;
  color: string;
  selected: boolean;
  hovered: boolean;
}

const PALETTE = {
  npc: '#fbe285', mob: '#ffaaaa', training: '#ffc95a', landmark: '#a9e5ff',
  climax_gate: '#fbb3ff', prop: '#a7f3d0',
};

export function labelOpacity(zone: Zone, selected: Zone | null, cameraDistance: number): number {
  if (selected?.id === zone.id) return 1;
  if (cameraDistance >= 48) return 0;
  const fade = Math.min(1, (48 - cameraDistance) / 8);
  const crowded = selected && Math.hypot(zone.x - selected.x, zone.y - selected.y) < 200;
  return fade * fade * (3 - 2 * fade) * (crowded ? 0.35 : 1);
}

export function desktopPrompt(selection: NearInteractiveZone3D, width: number, coarse: boolean): string {
  const { candidates, selectedIndex, zone } = selection;
  if (coarse || width < 700 || !zone || selectedIndex < 0) return '';
  const text = zone.prompt.startsWith('[E]') ? zone.prompt : '[E] ' + zone.prompt;
  return candidates.length > 1 ? text + ' (' + (selectedIndex + 1) + '/' + candidates.length + ' • [Tab] Đổi)' : text;
}

/** CSS2DRenderer owns positioning and z-index on the outer node. All scaling
 * belongs on a nested button so it cannot overwrite the camera transform. */
function badge(action: () => void, signal: AbortSignal): Badge {
  const node = document.createElement('div');
  const object = new CSS2DObject(node);
  object.center.set(0.5, 1);
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'pointer-events-auto cursor-pointer';
  button.style.cssText = [
    'pointer-events:auto', 'cursor:pointer', 'touch-action:manipulation',
    'background:linear-gradient(160deg,rgba(35,27,29,.94),rgba(14,17,26,.94))',
    'color:#fbe285', 'border:1px solid #c29b6080', 'border-radius:14px 5px',
    'box-shadow:0 2px 6px #0b081957', 'text-shadow:0 1px 2px #000',
    'font:600 clamp(11px,1vw,13px)/1.38 "Be Vietnam Pro",-apple-system,sans-serif',
    'text-align:center', 'display:flex', 'align-items:center', 'justify-content:center',
    'width:max-content', 'max-width:min(49vw,264px)', 'min-height:28px',
    'padding:4px 9px', 'gap:6px', 'transform-origin:bottom center',
    'transition:transform .14s,box-shadow .14s,opacity .15s',
  ].join(';');
  const title = document.createElement('span');
  button.appendChild(title);
  node.appendChild(button);
  let startX = 0, startY = 0, dragged = false;
  button.addEventListener('pointerdown', event => {
    startX = event.clientX;
    startY = event.clientY;
    dragged = false;
    event.stopPropagation();
  }, { signal });
  button.addEventListener('pointermove', event => {
    if (event.buttons && Math.hypot(event.clientX - startX, event.clientY - startY) >= 8) dragged = true;
  }, { signal });
  button.addEventListener('click', event => {
    event.stopPropagation();
    if (event.detail === 0 || !dragged) action();
  }, { signal });
  return { object, button, title };
}

function setPosition(object: CSS2DObject, pos: Vec2Logical, offset: number): void {
  const { x, z } = logicalToWorldXZ(pos.x, pos.y);
  object.position.set(x, getWalkHeight(x, z) + offset, z);
}

/** Build once per unit after loadLevel. Add root at the scene origin. */
export class WorldLabels3D implements Disposable {
  readonly root = new Group();
  private readonly abort = new AbortController();
  private readonly plates: Nameplate[] = [];
  private readonly prompt: Badge;
  private readonly cameraPosition = new Vector3();
  private readonly coarse = window.matchMedia('(pointer: coarse)');

  constructor(tracker: ResourceTracker, private readonly interaction: InteractionSystem3D) {
    this.root.name = 'WorldLabels3D';
    this.prompt = badge(() => interaction.triggerCurrentInteraction(), this.abort.signal);
    this.prompt.object.name = 'Interaction prompt';
    this.prompt.object.visible = false;
    this.prompt.object.renderOrder = 3;
    Object.assign(this.prompt.button.style, {
      borderColor: '#ffdb80', borderRadius: '18px', padding: '6px 13px',
      maxWidth: 'min(52vw,440px)', background: 'linear-gradient(#4c3218f5,#251913f5)',
    });
    this.root.add(this.prompt.object);
    for (const zone of interaction.zones) this.addNameplate(zone);
    tracker.track(this.root);
    tracker.track(this);
  }

  private addNameplate(zone: Zone): void {
    const npc = zone.type === 'npc' ? this.interaction.level?.npcs.find(n => n.id === zone.id) : undefined;
    const signal = this.abort.signal;
    const plate: Nameplate = {
      ...badge(() => this.interaction.handleEntityPointerClick(zone.id), signal),
      zone, color: npc?.elementColor || PALETTE[zone.type], selected: false, hovered: false,
    };
    plate.object.name = 'Nameplate:' + zone.id;
    plate.button.dataset.zoneId = zone.id;
    if (npc?.portraitPath) {
      const portrait = document.createElement('img');
      portrait.alt = '';
      portrait.decoding = 'async';
      portrait.style.cssText = 'display:none;width:26px;height:26px;flex:none;object-fit:cover;object-position:50% 20%;border:1px solid #fde29c;border-radius:50%';
      // Defer loading the full portrait until the first hover/selection.
      portrait.dataset.src = npc.portraitPath;
      plate.button.prepend(portrait);
      plate.portrait = portrait;
      plate.button.addEventListener('pointerenter', () => { plate.hovered = true; }, { signal });
      plate.button.addEventListener('pointerleave', () => { plate.hovered = false; }, { signal });
    }
    this.root.add(plate.object);
    this.plates.push(plate);
  }

  private caption(zone: Zone): string {
    const ix = this.interaction;
    if (ix.isDefeated(zone)) return ix.promptFor(zone);
    if (zone.type === 'climax_gate' && ix.level) {
      const climax = ix.level.climax;
      return ix.unitProgress >= 70
        ? climax.unlockedPrompt || '⚡ Cổng Cấm Địa đã mở!'
        : '🔒 ' + zone.name + ' · ' + Math.floor(ix.unitProgress) + '% / 70%';
    }
    return zone.icon ? zone.icon + ' ' + zone.name : zone.name;
  }

  update(camera: Camera, player: Vec2Logical, width = window.innerWidth): void {
    const ix = this.interaction;
    const selected = ix.locked ? null : ix.currentNearZone;
    camera.getWorldPosition(this.cameraPosition);
    for (const plate of this.plates) {
      const { zone, object, button, title, portrait } = plate;
      const chosen = zone.id === selected?.id;
      const y = zone.type === 'climax_gate' ? 5.4 : chosen ? 3.95 : 2.9;
      setPosition(object, zone, y);
      const opacity = labelOpacity(zone, selected, object.position.distanceTo(this.cameraPosition));
      object.visible = opacity > 0;
      if (!object.visible) continue;
      const text = this.caption(zone);
      if (title.textContent !== text) title.textContent = text;
      object.renderOrder = chosen ? 2 : 0;
      if (chosen !== plate.selected) {
        plate.selected = chosen;
        button.style.transform = chosen ? 'scale(1.06)' : '';
        button.style.borderColor = chosen ? '#ffde80' : '#c29b6080';
        button.style.boxShadow = chosen ? '0 0 14px #ffb22b94,0 2px 5px #18090980' : '0 2px 6px #0b081957';
      }
      if (portrait) {
        const show = chosen || plate.hovered;
        if (show && !portrait.hasAttribute('src')) portrait.src = portrait.dataset.src!;
        portrait.style.display = show ? 'block' : 'none';
      }
      button.disabled = ix.locked;
      button.style.pointerEvents = ix.locked || opacity < 0.08 ? 'none' : 'auto';
      button.style.opacity = opacity.toFixed(2);
      button.style.color = ix.isDefeated(zone) ? '#aaa' : zone.type === 'climax_gate' && ix.unitProgress >= 70
        ? '#8df6be' : plate.color;
    }
    const prompt = ix.locked ? '' : desktopPrompt(ix.selection, width, this.coarse.matches);
    this.prompt.object.visible = Boolean(prompt);
    if (prompt) {
      if (this.prompt.title.textContent !== prompt) this.prompt.title.textContent = prompt;
      setPosition(this.prompt.object, player, 2.55);
    }
  }

  dispose(): void {
    this.abort.abort();
    for (const plate of this.plates) plate.object.removeFromParent();
    this.plates.length = 0;
    this.prompt.object.removeFromParent();
    this.root.removeFromParent();
  }
}
