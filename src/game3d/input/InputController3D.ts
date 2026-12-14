import type { CameraController3D } from '../camera/CameraController3D';
import type { Vec2Logical } from '../core/CoordinateMapper';
import type { CameraMode, Disposable } from '../types';

export interface InputActions3D {
  onTap(clientX: number, clientY: number, dragDistance: number): void;
  onInteract(): void;
  onCycle(): void;
  onCameraMode(mode: CameraMode): void;
  onDebug(): void;
}

interface Gesture {
  id: number;
  x: number;
  y: number;
  lastX: number;
  lastY: number;
  distance: number;
  orbit: boolean;
  tap: boolean;
}

const CYCLE: Record<CameraMode, CameraMode> = {
  isometric3d: 'thirdPerson', thirdPerson: 'tactical', tactical: 'isometric3d',
};
const MOVEMENT_KEYS = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight', 'ShiftLeft', 'ShiftRight',
]);
const ACTION_KEYS = new Set(['KeyE', 'Tab', 'KeyQ', 'KeyC', 'KeyR', 'F2']);
const TAP_DISTANCE = 8;

function keyCode(event: KeyboardEvent): string {
  if (event.code && event.code !== 'Unidentified') return event.code;
  if (event.key.length === 1) return 'Key' + event.key.toUpperCase();
  return event.key === 'Shift' ? 'ShiftLeft' : event.key;
}

/** The canvas is the keyboard/pointer surface. React owns all HUD controls,
 * including the other thumb's joystick; never listen to window keydown. */
export class InputController3D implements Disposable {
  private readonly abort = new AbortController();
  private readonly keys = new Set<string>();
  private readonly stick = { x: 0, y: 0 };
  private gesture: Gesture | null = null;
  private locked = false;
  private lastCycle = -Infinity;
  private readonly originalTabIndex: string | null;
  private readonly originalTouchAction: string;
  private readonly addLabel: boolean;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly camera: CameraController3D,
    private readonly actions: InputActions3D,
  ) {
    this.originalTabIndex = canvas.getAttribute('tabindex');
    this.originalTouchAction = canvas.style.touchAction;
    this.addLabel = !canvas.hasAttribute('aria-label');
    if (this.addLabel) canvas.setAttribute('aria-label',
      'Thế giới 3D. Di chuyển bằng WASD hoặc phím mũi tên. E để tương tác, Tab đổi mục tiêu, Shift + Tab rời bản đồ.');
    canvas.tabIndex = 0;
    canvas.style.touchAction = 'none';
    const opts = { signal: this.abort.signal };
    canvas.addEventListener('keydown', this.keyDown, opts);
    canvas.addEventListener('keyup', this.keyUp, opts);
    canvas.addEventListener('pointerdown', this.pointerDown, opts);
    canvas.addEventListener('pointermove', this.pointerMove, opts);
    canvas.addEventListener('pointerup', this.pointerUp, opts);
    canvas.addEventListener('pointercancel', this.cancel, opts);
    canvas.addEventListener('lostpointercapture', this.cancel, opts);
    canvas.addEventListener('contextmenu', this.preventMenu, opts);
    canvas.addEventListener('auxclick', this.preventMenu, opts);
    canvas.addEventListener('wheel', this.wheel, { ...opts, passive: false });
    canvas.addEventListener('blur', this.reset, opts);
    canvas.addEventListener('webglcontextlost', this.reset, opts);
    canvas.ownerDocument.addEventListener('visibilitychange', this.reset, opts);
    canvas.ownerDocument.defaultView?.addEventListener('blur', this.reset, opts);
  }

  private get enabled(): boolean {
    return !this.locked && !this.abort.signal.aborted && !this.canvas.ownerDocument.hidden;
  }

  private get active(): boolean {
    return this.enabled && this.canvas.ownerDocument.activeElement === this.canvas;
  }

  /** On game start / modal exit, never steal focus from React controls. */
  focus(): void {
    const doc = this.canvas.ownerDocument;
    if (this.enabled && (!doc.activeElement || doc.activeElement === doc.body)) {
      this.canvas.focus({ preventScroll: true });
    }
  }

  setLocked(locked: boolean): void {
    if (this.abort.signal.aborted) return;
    this.locked = locked;
    if (locked) this.reset();
    this.canvas.tabIndex = locked ? -1 : 0;
  }

  /** Existing VirtualJoystickUI emits CSS axes, +Y down. Its first touch may
   * be outside the canvas and the orbiting thumb can be non-primary. */
  setJoystick(value: Vec2Logical): void {
    const current = this.canvas.ownerDocument.activeElement;
    if (!this.enabled || current?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])') ||
      !Number.isFinite(value.x) || !Number.isFinite(value.y)) {
      this.stick.x = this.stick.y = 0;
      return;
    }
    this.stick.x = Math.max(-1, Math.min(1, value.x));
    this.stick.y = Math.max(-1, Math.min(1, value.y));
  }

  /** Logical +Y is south (+Z). Preserve analog strength; diagonals never
   * exceed unit speed. Use the displayed yaw, not the orbit spring's goal. */
  readMovement(): Vec2Logical & { sprinting: boolean } {
    const keys = this.keys;
    const analog = Math.hypot(this.stick.x, this.stick.y) >= 0.15;
    const right = analog ? this.stick.x :
      Number(keys.has('KeyD') || keys.has('ArrowRight')) - Number(keys.has('KeyA') || keys.has('ArrowLeft'));
    const forward = analog ? -this.stick.y :
      Number(keys.has('KeyW') || keys.has('ArrowUp')) - Number(keys.has('KeyS') || keys.has('ArrowDown'));
    const length = Math.hypot(right, forward);
    if (!this.enabled || !length) return { x: 0, y: 0, sprinting: false };
    const sin = Math.sin(this.camera.yaw), cos = Math.cos(this.camera.yaw);
    const scale = 1 / Math.max(1, length);
    return {
      x: (right * cos - forward * sin) * scale,
      y: (-right * sin - forward * cos) * scale,
      sprinting: keys.has('ShiftLeft') || keys.has('ShiftRight'),
    };
  }

  private readonly keyDown = (event: KeyboardEvent): void => {
    if (!this.active || event.target !== this.canvas || event.defaultPrevented ||
      event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
    const code = keyCode(event);
    // Shift+Tab is the accessible exit from the game; M belongs to Minimap.
    if ((event.shiftKey && code === 'Tab') || !(MOVEMENT_KEYS.has(code) || ACTION_KEYS.has(code))) return;
    event.preventDefault();
    if (event.repeat) return;
    if (MOVEMENT_KEYS.has(code)) {
      this.keys.add(code);
      return;
    }
    switch (code) {
      case 'KeyE': this.actions.onInteract(); break;
      case 'KeyQ':
      case 'Tab': this.actions.onCycle(); break;
      case 'F2': this.actions.onDebug(); break;
      case 'KeyR': this.camera.setYaw(0); break;
      case 'KeyC':
        if (event.timeStamp - this.lastCycle < 320) {
          this.camera.setYaw(0);
          this.lastCycle = -Infinity;
        } else {
          this.lastCycle = event.timeStamp;
          this.actions.onCameraMode(CYCLE[this.camera.mode]);
        }
        break;
    }
  };

  private readonly keyUp = (event: KeyboardEvent): void => {
    this.keys.delete(keyCode(event));
  };

  private readonly pointerDown = (event: PointerEvent): void => {
    if (!this.enabled || event.target !== this.canvas || event.defaultPrevented || this.gesture) return;
    const orbitButton = event.button === 1 || event.button === 2;
    if (!orbitButton && event.button !== 0) return;
    this.canvas.focus({ preventScroll: true });
    if (!this.active) return;
    if (orbitButton) event.preventDefault();
    this.gesture = {
      id: event.pointerId, x: event.clientX, y: event.clientY,
      lastX: event.clientX, lastY: event.clientY, distance: 0,
      orbit: orbitButton || event.pointerType === 'touch', tap: event.button === 0,
    };
    // Capture just this pointer. The joystick and BottomNav keep their own.
    try { this.canvas.setPointerCapture(event.pointerId); }
    catch { /* A synthetic event or released pointer may not support capture. */ }
  };

  private readonly pointerMove = (event: PointerEvent): void => {
    const gesture = this.gesture;
    if (!this.active || !gesture || gesture.id !== event.pointerId) return;
    const { clientX: x, clientY: y } = event;
    // Use maximum displacement so a drag returning to its origin is not a tap.
    gesture.distance = Math.max(gesture.distance, Math.hypot(x - gesture.x, y - gesture.y));
    if (gesture.orbit && (!gesture.tap || gesture.distance >= TAP_DISTANCE)) {
      this.camera.orbit(x - gesture.lastX, y - gesture.lastY);
      gesture.lastX = x;
      gesture.lastY = y;
    }
  };

  private readonly pointerUp = (event: PointerEvent): void => {
    const gesture = this.gesture;
    if (!gesture || gesture.id !== event.pointerId) return;
    this.pointerMove(event);
    this.releaseGesture();
    if (!this.active || !gesture.tap || gesture.distance >= TAP_DISTANCE) return;
    const hit = this.canvas.ownerDocument.elementFromPoint(event.clientX, event.clientY);
    if (hit === this.canvas) this.actions.onTap(event.clientX, event.clientY, gesture.distance);
  };

  private readonly cancel = (event: PointerEvent): void => {
    if (this.gesture?.id === event.pointerId) this.reset();
  };

  private releaseGesture(): void {
    const pointer = this.gesture;
    this.gesture = null;
    if (pointer && this.canvas.hasPointerCapture(pointer.id)) this.canvas.releasePointerCapture(pointer.id);
  }

  private readonly preventMenu = (event: MouseEvent): void => {
    if (this.active && event.target === this.canvas && event.button !== 0) event.preventDefault();
  };

  private readonly wheel = (event: WheelEvent): void => {
    if (!this.active || event.target !== this.canvas || event.ctrlKey || event.metaKey || event.defaultPrevented) return;
    const line = event.deltaMode === WheelEvent.DOM_DELTA_LINE;
    const page = event.deltaMode === WheelEvent.DOM_DELTA_PAGE;
    event.preventDefault();
    this.camera.zoom(event.deltaY * (page ? this.canvas.clientHeight : line ? 16 : 1));
  };

  readonly reset = (): void => {
    this.keys.clear();
    this.stick.x = this.stick.y = 0;
    this.lastCycle = -Infinity;
    this.releaseGesture();
  };

  dispose(): void {
    if (this.abort.signal.aborted) return;
    this.abort.abort();
    this.reset();
    if (this.originalTabIndex === null) this.canvas.removeAttribute('tabindex');
    else this.canvas.setAttribute('tabindex', this.originalTabIndex);
    if (this.addLabel) this.canvas.removeAttribute('aria-label');
    this.canvas.style.touchAction = this.originalTouchAction;
  }
}
