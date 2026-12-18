// Capture on a stable parent: the displayed keys and lanes are rebuilt on every edit.
export class EditGesture {
  constructor(root, { onStart = () => {}, onEnd = () => {}, onError = () => {} } = {}) {
    Object.assign(this, { root, onStart, onEnd, onError });
    root.addEventListener('pointermove', event => {
      if (!this.active || event.pointerId !== this.active.id) return;
      if (!(event.buttons & 1)) { this.finish(); return; }
      event.preventDefault();
      try { this.active.move(event); } catch (error) { this.onError(error); this.finish(); }
    });
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) root.addEventListener(name, event => {
      if (this.active?.id === event.pointerId) this.finish();
    });
    window.addEventListener('blur', () => this.finish());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.finish(); });
  }
  begin(event, move) {
    if (this.active) this.finish();
    event.preventDefault(); event.stopPropagation();
    this.active = { id: event.pointerId, move };
    this.root.setPointerCapture(event.pointerId); this.onStart();
  }
  finish() {
    if (!this.active) return;
    const { id } = this.active; this.active = null;
    if (this.root.hasPointerCapture(id)) this.root.releasePointerCapture(id);
    this.onEnd();
  }
}
