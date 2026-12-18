export function installWorkspacePanels(layout, $) {
  const group = (...nodes) => { const div = document.createElement('div'); div.className = 'layout-group'; for (const n of nodes.flat()) if (n) div.append(n); return div; };
  const def = (id, title, node, height, span = 1) => ({ id, title, node, height, span });
  const live = document.querySelector('#view-live .control-grid');
  if (live) layout.register('live', live, [def('speed', 'Motor speed', live.querySelector('.speed-card'), 430), def('valves', 'Valves', live.querySelector('.valve-card'), 300), def('device-scripts', 'Device scripts', live.querySelector('.builtin-card'), 220), def('activity', 'Session activity', document.querySelector('#view-live .activity-card'), 180)]);
  const script = $('editor-split');
  layout.register('scripts', script, [def('animation', 'Animation editor', script.querySelector('.timeline-workspace'), 440, 2), def('inspector', 'Selection and script settings', script.querySelector('.selection-panel'), 440), def('library', 'Script library', $('view-library'), 350)]);
  const originalFields = $('generator-fields'), fields = document.createElement('div');
  fields.id = originalFields.id; fields.className = originalFields.className; fields.setAttribute('role','group'); fields.setAttribute('aria-label','Generation settings');
  while (originalFields.firstChild) fields.append(originalFields.firstChild); originalFields.replaceWith(fields);
  const basics = fields.querySelector('.generator-basics'), details = [...fields.children].filter(n => n.tagName === 'DETAILS');
  const recipe = group(), speed = group(), wave = group(), variation = group();
  const move = (target, id, label = true) => { const el = $(id); if (el) target.append(label ? el.closest('label') || el : el); };
  move(recipe, 'gen-profile'); move(recipe, 'gen-preset-description', false); move(recipe, 'gen-mode');
  move(speed, 'gen-duration'); speed.append($('gen-low').closest('.generator-pair')); move(speed, 'gen-smoothness'); move(speed, 'gen-smoothing-help', false); move(speed, 'gen-smooth-loop');
  move(wave, 'gen-type'); wave.append($('gen-flow-fields')); move(wave, 'gen-period'); wave.append($('gen-transition-time').closest('.generator-pair'));
  const timingNote = details[1]?.querySelector('p[data-interval-setting]'); if (timingNote) wave.append(timingNote);
  move(variation, 'gen-general-variance');
  for (const note of basics.querySelectorAll('p')) variation.append(note);
  details[1].open = false; variation.append(details[1]);
  basics.remove();
  const result = document.querySelector('.generator-result');
  const controls = node => { const fieldset = document.createElement('fieldset'); fieldset.className = 'generator-control-fields'; if (node) fieldset.append(node); return fieldset; };
  layout.register('generator', fields, [def('recipe', 'Recipe', controls(recipe), 164), def('speed-length', 'Speed and length', controls(speed), 280), def('wave-shape', 'Wave shape', controls(wave), 280), def('valve-timing', 'Valve timing', controls(details[2]), 260), def('variation-seed', 'Variation and seed', controls(variation), 250), def('preview', 'Generated preview', controls(result), 210), def('bursts-recovery', 'Bursts and recovery', controls(details[0]), 350)]);
  const seq = $('sequence-studio'), children = [...seq.children], library = seq.querySelector('.seq-library'), inspector = seq.querySelector('.seq-inspector');
  const index = children.indexOf(inspector), inspectNodes = children.slice(index), arrangement = children.slice(2, index);
  // Keep the name/save header outside the movable panels.
  const seqHost = document.createElement('div'); seqHost.className = 'sequence-panels'; seq.append(seqHost);
  layout.register('sequencer', seqHost, [def('arrangement', 'Sequence arrangement', group(arrangement), 390, 2), def('clip-options', 'Clip and transition', group(inspectNodes), 390), def('sequence-library', 'Sequence library', library, 190)]);
}
export function installExperimentalPanels(layout, root) {
  const grid = root.querySelector('.experimental-workspace-grid'); if (!grid) return;
  const nav = grid.querySelector('.experimental-tool-nav'), content = grid.querySelector('.experimental-tool-content'), tool = content.querySelector('[data-workspace=panels]');
  const output = document.createElement('div'); output.className = 'layout-group';
  for (const child of [...content.children]) if (child !== tool) output.append(child);
  content.remove();
  layout.register('experimental', grid, [{ id: 'tool-navigator', title: 'Experimental tools', node: nav, height: 360, span: 1 }, { id: 'selected-tool', title: 'Selected experiment', node: tool, height: 440, span: 1 }, { id: 'experiment-output', title: 'Preview and output', node: output, height: 440, span: 1 }]);
}
