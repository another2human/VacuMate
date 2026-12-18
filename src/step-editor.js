import { createValveControl } from './valve-control.js';
import { readSteps, stepCountOf } from './sequencer.js';

export class StepEditor {
  constructor({ root, onEdit, onConvert }) {
    this.root = root; this.onEdit = onEdit; this.onConvert = onConvert;
    this.cells = []; this.values = []; this.count = 8; this.active = -1; this.locked = false; this.gestureId = 0;
    this.countInput = root.querySelector('#step-count');
    this.convert = root.querySelector('#apply-step-count');
    this.countInput.addEventListener('change', () => this.render(this.pattern, Number(this.countInput.value)));
    this.convert.addEventListener('click', () => this.onConvert(this.count));
  }
  build(count) {
    const grid = this.root.querySelector('#step-grid'); grid.replaceChildren(); this.cells = []; this.active = -1;
    grid.style.setProperty('--step-columns', Math.min(8, count));
    for (let index = 0; index < count; index++) {
      const card = document.createElement('article'); card.className = 'step-cell'; card.setAttribute('aria-label', `Step ${index + 1}`);
      const header = document.createElement('div'); header.className = 'step-heading'; header.textContent = `Step ${index + 1}`;
      const time = document.createElement('div'); time.className = 'step-time';
      const slider = document.createElement('input'); slider.type = 'range'; slider.min = '0'; slider.max = '100'; slider.step = '1'; slider.className = 'step-speed'; slider.setAttribute('aria-label', `Step ${index + 1} motor speed`);
      const speed = document.createElement('input'); speed.type = 'number'; speed.min = '0'; speed.max = '100'; speed.step = '1'; speed.className = 'step-speed-number'; speed.setAttribute('aria-label', `Step ${index + 1} speed percent`);
      const speedRow = document.createElement('div'); speedRow.className = 'step-speed-value'; const percent = document.createElement('span'); percent.textContent = '%'; speedRow.append(speed, percent);
      slider.addEventListener('pointerdown', () => { this.dragging = index; this.gestureId++; });
      for (const event of ['pointerup', 'pointercancel', 'blur']) slider.addEventListener(event, () => { this.dragging = null; });
      const edit = changes => this.onEdit(index, changes, this.dragging === index ? this.gestureId : null);
      slider.addEventListener('input', () => edit({ speed: Number(slider.value) }));
      speed.addEventListener('change', () => edit({ speed: Number(speed.value) }));
      const valves = createValveControl({ label: `Step ${index + 1} valves`, compact: true, onChange: edit });
      card.append(header, time, slider, speedRow, valves.root);
      this.cells.push({ card, time, slider, speed, valves }); grid.append(card);
    }
  }
  render(pattern, requestedCount) {
    this.pattern = pattern;
    const canonical = stepCountOf(pattern);
    this.count = requestedCount ?? canonical ?? this.count;
    this.values = readSteps(pattern, this.count);
    this.editable = canonical === this.count;
    if (this.cells.length !== this.count) this.build(this.count);
    if (![...this.countInput.options].some(option => option.value === String(this.count))) this.countInput.append(new Option(String(this.count), String(this.count)));
    this.countInput.value = String(this.count);
    const perStep = pattern.duration / this.count / 1000;
    this.root.querySelector('#step-summary').textContent = `${this.count} steps · ${+perStep.toFixed(3)} seconds per step`;
    const message = this.root.querySelector('#step-conversion-note');
    message.hidden = this.editable;
    message.textContent = canonical ? 'Changing the step count resamples motor speed; valve timing stays unchanged. Apply to edit the new grid; Undo restores the previous count.' : 'This is a read-only speed preview. Convert speed to steps to edit it, or use Advanced curves to retain its timing. Valve timing is preserved.';
    this.convert.textContent = canonical ? 'Apply step count' : `Convert to ${this.count} steps`;
    this.cells.forEach((cell, index) => {
      const value = this.values[index]; cell.time.textContent = `${+(index * perStep).toFixed(2)}–${+((index + 1) * perStep).toFixed(2)}s`;
      cell.slider.value = String(value.speed);
      if (cell.speed !== document.activeElement) cell.speed.value = String(value.speed);
      cell.valves.render(value, this.locked || !this.editable);
    });
    this.applyLock();
  }
  setLocked(locked) { if (this.locked !== locked) { this.locked = locked; this.applyLock(); } }
  applyLock() {
    this.countInput.disabled = this.locked; this.convert.disabled = this.locked || this.editable;
    for (const cell of this.cells) {
      cell.slider.disabled = cell.speed.disabled = this.locked || !this.editable;
      cell.valves.render(this.values[this.cells.indexOf(cell)], this.locked || !this.editable);
    }
  }
  playback(position, duration, playing) {
    const index = playing ? Math.min(this.cells.length - 1, Math.floor(position / duration * this.cells.length)) : -1;
    if (this.active === index) return;
    if (this.cells[this.active]) { this.cells[this.active].card.classList.remove('playing-step'); this.cells[this.active].card.removeAttribute('aria-current'); }
    this.active = index;
    if (this.cells[index]) { this.cells[index].card.classList.add('playing-step'); this.cells[index].card.setAttribute('aria-current', 'step'); }
    this.root.querySelector('#step-playing').textContent = index >= 0 ? `Playing step ${index + 1} of ${this.cells.length}` : 'Ready';
  }
}
