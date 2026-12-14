/**
 * A tap and timeout can arrive in one React batch. Claim the turn immediately,
 * then withhold navigation/outcomes until a real contact frame has been drawn.
 * Scoring is synchronous; WebGL is never required for a lesson to progress.
 */
export class CombatTurnGate {
  private locked = false;
  private timer?: ReturnType<typeof setTimeout>;
  private contact?: (id: number) => void;

  claim() {
    if (this.locked) return false;
    this.locked = true;
    return true;
  }

  afterImpact(seq: number, complete: () => void) {
    const started = performance.now();
    // A missing stage, hidden tab or lost context must not strand the lesson.
    this.delay(2200, complete);
    this.contact = id => {
      if (id !== seq) return;
      // Keep at least the original 600 ms beat, plus a readable impact even
      // when a slow frame arrives after the nominal end of the turn.
      this.delay(Math.max(160, 600 - (performance.now() - started)), complete);
    };
  }

  readonly presented = (seq: number) => this.contact?.(seq);

  delay(ms: number, complete: () => void) {
    clearTimeout(this.timer);
    this.contact = undefined;
    this.timer = setTimeout(() => {
      this.contact = undefined;
      complete();
    }, ms);
  }

  reset() {
    clearTimeout(this.timer);
    this.contact = undefined;
    this.locked = false;
  }
}
