import test from 'node:test';
import assert from 'node:assert/strict';
import { InputManager } from '../src/inputs.js';
import { installKnobPreview } from '../src/knob-preview.js';

function setup(saveSignals) {
  const elements = new Map();
  function $(id) {
    if (!elements.has(id)) elements.set(id, {
      showModal() { this.open = true; },
      close() { this.open = false; }
    });
    return elements.get(id);
  }
  const saved = {type:'midi', action:'speed', control:'cc:1:10', device:'knob',
    label:'Knob', min:0, max:100, step:2, encoder:{up:1,down:127}};
  const events = [];
  const inputs = Object.assign(Object.create(InputManager.prototype), {
    mappings:[saved], last:new Map(), midi:{}, getValue:()=>0, onAction:(...args)=>events.push(args)
  });
  const engine = {speedLimit:35};
  const options = {...saved, step:8, min:10};
  installKnobPreview({ $, saveSignals, bind:(id,event,fn)=>{ $(id).onclick=fn; }, inputs, engine,
    requireIdle:()=>{ if (engine.playing) throw Error('Stop first'); }, getMapping:()=>({...options}) });
  const turn = (raw, device='knob') => inputs.receive({...saved,device,value:raw/127});
  return { $, inputs, engine, events, options, turn };
}

test('preview buttons honor unsaved settings and leave saved behavior intact', () => {
  const { $, engine, events, turn } = setup();
  $('test-knob').onclick();
  assert.equal(engine.knobSetup,true);
  $('knob-down').onclick();
  assert.equal($('knob-value').textContent,'0%');
  $('knob-up').onclick();
  assert.equal($('knob-value').textContent,'10%');
  $('knob-up').onclick();
  assert.equal($('knob-value').textContent,'18%');
  $('knob-reset').onclick();
  assert.equal($('knob-value').textContent,'0%');
  assert.deepEqual(events,[]);
  turn(1, 'other'); // Background MIDI traffic must not trap the user in the dialog.
  $('knob-finish').onclick();
  assert.equal(engine.knobSetup,false);
  turn(1);
  assert.deepEqual(events,[['speed',2]]);
});

test('preview consumes MIDI without dispatch and guards the end of the gesture', () => {
  const { $, turn, inputs, events } = setup();
  $('test-knob').onclick();
  turn(1,'other'); turn(55);
  assert.equal($('knob-value').textContent,'0%');
  assert.match($('knob-feedback').textContent,/Unrecognized/);
  for (let i=0;i<5;i++) turn(1);
  assert.equal($('knob-value').textContent,'35%');
  $('knob-preview').oncancel({preventDefault(){}});
  assert.equal($('knob-preview').open,true);
  inputs.cancelLearn(true);
  turn(127);
  assert.equal($('knob-value').textContent,'27%');
  assert.deepEqual(events,[]);
});

test('preview requires idle playback and can simulate a new knob without hardware', () => {
  const { $, engine, options, inputs } = setup();
  engine.playing = true;
  assert.throws(()=>$('test-knob').onclick(),/Stop first/);
  assert.equal(inputs.previewInput,undefined);
  engine.playing = false;
  options.encoder = {};
  options.min = 0;
  options.max = 12;
  $('test-knob').onclick();
  $('knob-up').onclick();
  assert.equal($('knob-value').textContent,'8%');
  $('knob-up').onclick();
  assert.equal($('knob-value').textContent,'12%');
});

test('fast-turn training stays isolated until saved and extras can be removed separately', () => {
  const saved = [];
  const { $, turn, events, options } = setup(encoder => saved.push(encoder));
  $('test-knob').onclick();
  function train() {
    $('fast-next').onclick();
    for (const raw of [1,2,2]) turn(raw);
    $('fast-next').onclick();
    for (const raw of [127,126,126]) turn(raw);
    $('fast-next').onclick();
    turn(2);
    assert.equal($('knob-value').textContent,'10%');
  }
  train();
  $('fast-cancel').onclick();
  turn(2);
  assert.equal($('knob-value').textContent,'0%');
  assert.deepEqual(saved,[]);
  train();
  $('fast-next').onclick();
  assert.deepEqual(saved,[{up:1,down:127,fastUp:[2],fastDown:[126]}]);
  $('fast-clear').onclick();
  assert.deepEqual(saved[1],options.encoder);
  turn(2);
  assert.equal($('knob-value').textContent,'0%');
  turn(1);
  assert.equal($('knob-value').textContent,'10%');
  assert.deepEqual(events,[]);
});
