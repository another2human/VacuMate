import { FastTurns } from './fast-turns.js';
import { knobDirection, knobSpeed, sameInput } from './inputs.js';

export function installKnobPreview({ $, bind, inputs, engine, requireIdle, getMapping, saveSignals }) {
  const dialog = $('knob-preview');
  const feedback = $('knob-feedback');
  let mapping, current, lastPulse, learning, saved;

  function showPhase() {
    const phase = learning?.phase;
    const capturing = phase === 0 || phase === 1;
    const { fastUp = [], fastDown = [] } = mapping.encoder;
    const count = fastUp.length + fastDown.length;
    $('fast-next').textContent = ['Next direction', 'Try signals', 'Save signals'][phase] || 'Learn fast turns';
    $('fast-next').disabled = !inputs.midi;
    $('fast-cancel').hidden = !learning;
    $('fast-clear').hidden = !!learning || !count;
    $('knob-up').disabled = $('knob-down').disabled = $('knob-reset').disabled = capturing;
    $('fast-guide').textContent = capturing
      ? `Turn ${phase === 0 ? 'clockwise' : 'counterclockwise'} only. Start slowly, then make several fast turns. Stop before continuing.`
      : phase === 2 ? `Try both directions. Saving replaces only the extra signals. Clockwise: ${fastUp.join(', ') || 'none'}. Counterclockwise: ${fastDown.join(', ') || 'none'}.`
      : count ? `${count} extra MIDI signals saved. Each moves one step.`
      : 'If fast turns are ignored, teach the app their MIDI values.';
  }

  function resetLearning() {
    mapping.encoder = saved;
    learning = null;
    showPhase();
    display(0, 'Turn clockwise to start the preview.');
  }

  function persist(encoder) {
    saveSignals(encoder);
    saved = encoder;
    resetLearning();
    feedback.textContent = 'Knob signals saved. Preview is still active.';
  }

  $('fast-next').onclick = () => {
    try {
      if (!learning) learning = new FastTurns(saved);
      else if (learning.phase === 2) return persist(mapping.encoder);
      else {
        const candidate = learning.advance();
        if (candidate) mapping.encoder = candidate;
      }
      showPhase();
      display(0, learning.phase === 2 ? 'Previewing new signals. Finish without saving to discard.' : 'Waiting for the selected knob…');
    } catch (error) { feedback.textContent = error.message; }
  };
  $('fast-cancel').onclick = resetLearning;
  $('fast-clear').onclick = () => {
    try { persist({ up: saved.up, down: saved.down }); }
    catch (error) { feedback.textContent = error.message; }
  };

  function display(speed, message) {
    current = speed;
    $('knob-value').textContent = speed + '%';
    $('knob-meter').value = speed;
    feedback.textContent = message;
  }

  function turn(direction, prefix = '') {
    const next = knobSpeed(mapping, current, direction);
    const speed = Math.min(next ?? current, engine.speedLimit);
    const limit = Math.min(engine.speedLimit, mapping.max);
    const note = speed === 0 ? 'Stopped' : speed === limit ? 'Maximum reached'
      : speed === mapping.min ? 'Minimum reached' : (speed > current ? '+' : '') + (speed - current) + ' points';
    display(speed, prefix + (direction > 0 ? 'Clockwise' : 'Counterclockwise') + ' · ' + note);
  }

  function preview(event) {
    if (event.type !== 'midi' || !event.control.startsWith('cc:')) return;
    const raw = Math.round(event.value * 127);
    const prefix = 'MIDI ' + raw + ' · ';
    if (!mapping.device || !sameInput(mapping, event)) {
      feedback.textContent = prefix + (mapping.device ? 'Different control' : 'Learn this knob first to test hardware.');
      return;
    }
    lastPulse = performance.now();
    if (learning && learning.phase < 2) {
      learning.record(raw);
      feedback.textContent = prefix + learning.samples[learning.phase].size + ' distinct values received';
      return;
    }
    const direction = knobDirection(mapping.encoder, raw);
    if (!direction) feedback.textContent = prefix + 'Unrecognized value. Try a slower turn.';
    else turn(direction, prefix);
  }

  bind('test-knob', 'click', () => {
    requireIdle();
    mapping = getMapping();
    if (!mapping.encoder) return;
    if (mapping.encoder.up === undefined) mapping.device = null;
    lastPulse = -Infinity;
    $('knob-instructions').textContent = 'Preview only. Controller actions are paused. ' +
      (mapping.device && inputs.midi ? 'Turn ' + mapping.label + ' or use the buttons.' :
        'Use the buttons to simulate clicks. Enable MIDI and learn a knob to test it here.');
    $('knob-limits').textContent = `${mapping.step} points per click · Range ${mapping.min}–${mapping.max}% · App limit ${engine.speedLimit}%`;
    saved = mapping.encoder;
    $('fast-turns').hidden = !mapping.device || (!inputs.midi && !saved.fastUp?.length && !saved.fastDown?.length);
    resetLearning();
    dialog.showModal();
    inputs.releaseHeld();
    inputs.previewInput = preview;
    engine.knobSetup = true;
  });
  $('knob-down').onclick = () => turn(-1);
  $('knob-up').onclick = () => turn(1);
  $('knob-reset').onclick = () => display(0, 'Stopped. Turn clockwise to start again.');
  function finish() {
    // Do not hand the tail of a test gesture to live bindings.
    if (performance.now() - lastPulse < 500) {
      feedback.textContent = 'Stop turning for half a second, then finish the test.';
      return;
    }
    dialog.close();
    inputs.releaseHeld();
    inputs.previewInput = null;
    engine.knobSetup = false;
  }
  $('knob-finish').onclick = finish;
  dialog.oncancel = event => { event.preventDefault(); finish(); };
}
