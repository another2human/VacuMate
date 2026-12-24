// One delegated tooltip surface also covers controls created by editor redraws.
const HELP = {
  'speed': 'Set a constant motor speed and take speed control from the script. Valve playback continues independently.',
  'hold-minus-open': 'Press and hold to open only Valve −. Release to restore its preceding manual or current script state.',
  'hold-plus-open': 'Press and hold to open only Valve +. Release to restore its preceding manual or current script state.',
  'transport-hold-minus-open': 'Hold to open Valve − in any workspace. Release to restore its control. Assign Hold − open in Settings → Input bindings.',
  'transport-hold-plus-open': 'Hold to open Valve + in any workspace. Release to restore its control. Assign Hold + open in Settings → Input bindings.',
  'record': 'Start or finish a separate take of requested motor speed and valve values, including manual adjustments.',
  'open-take': 'Open the recorded take in the editor so you can review and save it.',
  'play-builtin': 'Play the selected script stored in the device. Both valves close first; manual speed exits built-in playback.',
  'toggle-library': 'Expand or collapse scripts saved in this browser on this computer.',
  'import-library': 'Import scripts from an exported JSON library file.',
  'export-library': 'Download a backup of your saved script library. Connection codes are excluded.',
  'save-pattern': 'Save the current draft in the local library. Export your library for a transferable backup.',
  'pattern-name': 'Name this script before saving it in your local library.',
  'generate-toggle': 'Open the generator to create a new variation and preview it before replacing your editor draft.',
  'generator-open': 'Transfer the generated preview into the editor for adjustment and saving.',
  'generate': 'Generate a preview using these settings. A fresh seed is used each time unless Lock seed is enabled.',
  'gen-profile': 'Load a complete named generator recipe, then adjust its settings.',
  'gen-mode': 'Choose broad flowing waves, continuous motion, or structured bursts and recovery.',
  'gen-type': 'Choose the curve shape for active cycles. Shape mixing can introduce other shapes.',
  'gen-wave-duration': 'Average time for a complete rise and fall. Whole waves are fitted to the requested script length.',
  'gen-asymmetry': 'Share of each wave spent rising. Lower values rise faster and fall more slowly.',
  'gen-peak-breadth': 'Broaden the rounded tops of flowing waves without changing the speed bounds.',
  'gen-slow-envelope': 'Gradually build and recede intensity across several waves.',
  'gen-envelope-strength': 'Amount of the slow build and recede, kept within the selected speed bounds.',
  'gen-envelope-period': 'Seconds for one full slow build and recede.',
  'gen-duration': 'Total generated script length in seconds, including any final cooldown.',
  'gen-low': 'Lower speed bound for active motion. Pause and cooldown ranges are independent.',
  'gen-high': 'Upper speed bound for active motion.',
  'gen-smoothness': 'Round transitions, up to 400%. Stronger smoothing can soften short peaks.',
  'gen-general-variance': 'Set speed, timing, duration, and shape variation together. Advanced variation allows individual adjustments.',
  'gen-smooth-loop': 'Join the generated start and end smoothly for looping playback.',
  'gen-primary': 'Requested long active burst duration. Short bursts grow to fit a complete cycle.',
  'gen-secondary': 'Requested short active burst duration. It grows when a complete cycle needs more time.',
  'gen-count': 'Number of bursts or long/short pairs before a cooldown.',
  'gen-short-intensity': 'Scale the intensity of short bursts relative to the active speed range.',
  'gen-pause': 'Recovery time between bursts, using the separate pause speed range.',
  'gen-cooldown': 'Recovery time between groups, using the separate cooldown speed range.',
  'gen-pause-mode': 'Hold a seeded random speed in the pause range, or vary smoothly within that range.',
  'gen-cooldown-mode': 'Hold a seeded random speed in the cooldown range, or vary smoothly within that range.',
  'gen-finish-cooldown': 'Reserve a cooldown at the end of the requested script length.',
  'gen-period': 'Requested duration of one active cycle. Cycles grow to fit transition and peak hold times.',
  'gen-transition-time': 'Minimum seconds for each rise and fall, including recovery transitions. Variation only adds time.',
  'gen-peak-hold': 'Minimum seconds near the peak. Longer holds extend the cycle.',
  'gen-peak-variation': 'Vary peak heights independently in flowing waves.',
  'gen-valley-variation': 'Vary valley heights independently in flowing waves.',
  'gen-duration-variation': 'Vary the duration of individual waves.',
  'gen-rise-fall-variation': 'Vary rise and fall proportions and curve shapes between waves.',
  'gen-timing-variation': 'Add variation to cycle and section timing.',
  'gen-speed-variation': 'Vary the intensity of successive active cycles.',
  'gen-shape-mix': 'Chance of using another shape for an active cycle. Zero keeps the selected shape.',
  'gen-seed': 'The same seed and settings reproduce the same generated script when Lock seed is enabled.',
  'gen-lock-seed': 'Reuse the displayed seed for repeatable generation. Off uses a fresh seed on every Generate.',
  'gen-new-seed': 'Choose a new random seed for another reproducible variation.',
  'gen-generate-valves': 'Generate valve timing with the rhythm. Off retains the current valve timings within the new duration.',
  'gen-valves': 'Underlying valve rhythm. Extra valve activity can temporarily override it.',
  'gen-rest-valves': 'Valve state during pauses and cooldowns.',
  'gen-extra-valves': 'Add temporary valve actions between speed keyframes, then return to the underlying rhythm.',
  'gen-extra-timing': 'Use regular gaps or independently randomized gap lengths after valve actions.',
  'gen-extra-duration-mode': 'Use one fixed action duration or a seeded random duration within a range.',
  'gen-extra-placement': 'Allow extra valve actions throughout the script or only active sections. All flowing waves are active.',
  'enable-midi': 'Request browser access to connected MIDI input devices. MIDI output and SysEx are not required.',
  'midi-device': 'Listen to all connected MIDI inputs or restrict learning and control to one device.',
  'gamepad-device': 'Listen to all detected gamepads or restrict learning and control to one device.',
  'pattern-duration': 'Change total script length. Use Resize to keep current times or scale keyframes.',
  'duration-mode': 'Keep keyframe times, or scale all keyframes to fit the new script length.',
  'reset-level-offset': 'Reset the playback-only level offset to zero without changing saved keyframes.',
  'show-tooltips': 'Show help on hover or keyboard focus. Your preference is remembered on this computer.',
  'submit-connection': 'Connect using the entered or saved code. Connecting reads device state; use Play or live controls to start movement.',
  'saved-connection-codes': 'Select a code remembered after a successful connection. Selection fills the code without connecting.',
  'device-token': 'Enter your device connection code. Select Remember to save the code in this browser after connecting.',
  'level-offset': 'Shift automated motor speed by −50 to +50 percentage points. Exact 0% sections stay stopped. The offset resets when another script is loaded.',
  'quick-set-2': 'Pause playback at Quick set 2 speed. Switching presets keeps clocks paused and valves held; press the active preset again to resume.',
  'quick-set': 'Pause script time and hold current valves while using the selected speed. Press again to resume the script; the main speed slider cancels Quick set.',
  'loop': 'Repeat the current script when it reaches the end.',
  'rate': 'Change playback speed without changing saved keyframe times.',
  'play': 'Start the loaded script. The simulator lets you preview playback without a physical device.',
  'stop': 'Stop the motor and script playback while keeping the current valve state.',
  'release': 'Stop playback and request that both valves open.',
  'learn': 'Capture one input without running its mapped action. Escape or Cancel leaves bindings unchanged. Release the gesture to finish.',
  'mapping-mode': 'Toggle changes the valve on each press. Hold opens it while pressed, then restores preceding manual or current script control.',
  'mapping-invert': 'Reverse the mapped input direction.',
  'mapping-deadzone': 'Ignore small gamepad-axis movements around the neutral position.',
  'mapping-min': 'Lowest motor speed produced by this analog binding.',
  'mapping-max': 'Highest motor speed produced by this analog binding.',
  'cursor': 'Move only the editing position. Enter seconds precisely; playback stays at its current time.',
  'command-interval': 'Minimum spacing between ordinary API requests. Rapid updates are coalesced; Stop takes priority.',
};
export function installTooltips({ enabled = true, onChange = () => {} } = {}) {
  const popup = document.createElement('div'); popup.id = 'feature-tooltip'; popup.className = 'feature-tooltip'; popup.setAttribute('role', 'tooltip'); popup.hidden = true; document.body.append(popup);
  let current = null, owner = null, timer, pinned = false, serial = 0;
  const nameOf = el => {
    const label = (['INPUT','SELECT','TEXTAREA'].includes(el.tagName) ? el.labels?.[0] : null) || el.closest?.('label');
    if (label) { const copy = label.cloneNode(true); copy.querySelectorAll('button,input,select,textarea,output').forEach(n => n.remove()); return copy.textContent.trim(); }
    return el.getAttribute('aria-label') || el.textContent.trim() || el.id?.replaceAll('-', ' ') || 'Setting';
  };
  function unlink(el) { if (!el) return; const ids = (el.getAttribute('aria-describedby') || '').split(' ').filter(id => id && id !== popup.id); if (ids.length) el.setAttribute('aria-describedby', ids.join(' ')); else el.removeAttribute('aria-describedby'); }
  function hide() { clearTimeout(timer); unlink(current); unlink(owner); current?.removeAttribute('aria-expanded'); current = owner = null; pinned = false; popup.hidden = true; }
  function show(el, pin = false) {
    if (pinned && !pin) return;
    hide(); if (!enabled || !el?.dataset.tooltip || el.closest('[hidden]')) return;
    current = el; owner = el.dataset.helpControl ? document.getElementById(el.dataset.helpControl) : el;
    const label = el.dataset.helpName || nameOf(owner || el);
    const extra = (el.dataset.helpRefs || '').split(' ').map(id => document.getElementById(id)?.textContent.trim()).filter(Boolean);
    popup.textContent = `${label}: ${[owner?.dataset.tooltip || el.dataset.tooltip, ...extra].filter(Boolean).join(' ')}`;
    pinned = pin; popup.hidden = false;
    for (const target of new Set([el, owner].filter(Boolean))) { const ids = new Set((target.getAttribute('aria-describedby') || '').split(' ').filter(Boolean)); ids.add(popup.id); target.setAttribute('aria-describedby', [...ids].join(' ')); }
    if (el.classList.contains('feature-help')) el.setAttribute('aria-expanded', String(pin));
    const rect = el.getBoundingClientRect(), box = popup.getBoundingClientRect();
    popup.style.left = `${Math.max(8, Math.min(innerWidth - box.width - 8, rect.left))}px`;
    popup.style.top = `${rect.bottom + box.height + 12 < innerHeight ? rect.bottom + 8 : Math.max(8, rect.top - box.height - 8)}px`;
  }
  function help(target, label, control) {
    let button = [...target.children].find(n => n.classList.contains('feature-help'));
    if (!button) { button = document.createElement('button'); button.type = 'button'; button.className = 'text-button feature-help'; button.textContent = 'ⓘ'; target.append(button); }
    button.setAttribute('aria-label', `Help for ${label}`); button.dataset.helpName = label; button.dataset.tooltip = control?.dataset.tooltip || label;
    if (control) { if (!control.id) control.id = `help-control-${++serial}`; button.dataset.helpControl = control.id; }
    return button;
  }
  function annotate(scope) {
    const elements = scope.matches?.('button,input,select,textarea,summary,[title],[role="img"]') ? [scope] : [];
    elements.push(...scope.querySelectorAll('button,input,select,textarea,summary,[title],[role="img"]'));
    for (const el of elements) {
      if (el.type === 'hidden' || el === popup || el.classList.contains('feature-help')) continue;
      if (el.hasAttribute('title')) { el.dataset.tooltip = el.getAttribute('title'); el.removeAttribute('title'); }
      if (HELP[el.id] || HELP[el.dataset.field]) el.dataset.tooltip = HELP[el.id] || HELP[el.dataset.field];
      if (!el.dataset.tooltip) { const name = nameOf(el); if (name) el.dataset.tooltip = `${name.slice(0,170)}${el.type === 'range' || el.type === 'number' ? ` (${el.min || '0'} to ${el.max || 'maximum'}${el.step && el.step !== 'any' ? `; step ${el.step}` : ''}).` : ''}`; }
      if (!['INPUT','SELECT','TEXTAREA'].includes(el.tagName)) continue;
      const label = el.labels?.[0] || el.closest('label');
      if (label && !label.classList.contains('sr-only') && !el.closest('.quick-connect,.transport') && el.dataset.tooltip) { const name = nameOf(el); if (!el.hasAttribute('aria-label')) el.setAttribute('aria-label', name); help(label, name, el); }
    }
  }
  annotate(document);
  const explicit = { 'gen-preset-description': 'gen-profile', 'gen-smoothing-help': 'gen-smoothness', 'gen-shape-mix-help': 'gen-shape-mix', 'gen-valves-help': 'gen-generate-valves' };
  for (const p of document.querySelectorAll('p.optional-help,p.generator-note,.settings-card > p:not([id]):not([role]),#inspector-general > p.small')) {
    if (p.hasAttribute('role') || !p.textContent.trim() || /Stop takes priority|Device timing|not guaranteed/.test(p.textContent)) continue;
    const control = explicit[p.id] ? document.getElementById(explicit[p.id]) : null;
    const panel = p.closest('.panel-shell'), section = p.closest('article,fieldset,section');
    const anchor = (control?.labels?.[0] || control?.closest('label')) || panel?.querySelector('.panel-topbar') || section?.querySelector('h2,h3,summary');
    if (!anchor) continue;
    const label = control ? nameOf(control) : panel?.getAttribute('aria-label') || anchor.textContent.trim();
    const button = help(anchor, label, control); if (!p.id) p.id = `help-copy-${++serial}`;
    button.dataset.helpRefs = [...new Set([...(button.dataset.helpRefs || '').split(' ').filter(Boolean), p.id])].join(' ');
    p.classList.add('context-help-copy');
  }
  const observer = new MutationObserver(records => {
    for (const record of records) { if (record.type === 'attributes') annotate(record.target); else for (const node of record.addedNodes) if (node.nodeType === 1 && node !== popup) annotate(node); }
    if (current && !current.isConnected) hide();
  });
  observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['title'] });
  const target = e => e.target.closest?.('[data-tooltip]');
  document.addEventListener('pointerover', e => { const el = target(e); if (!pinned && el && !el.contains(e.relatedTarget)) { clearTimeout(timer); timer = setTimeout(() => show(el), 400); } });
  document.addEventListener('pointerout', e => { const el = target(e); if (!pinned && el && !el.contains(e.relatedTarget)) hide(); });
  document.addEventListener('focusin', e => show(target(e)));
  document.addEventListener('focusout', () => { if (!pinned) hide(); });
  document.addEventListener('click', e => { const el = target(e); if (el?.classList.contains('feature-help')) { e.preventDefault(); if (current === el && pinned) hide(); else show(el, true); } else if (!popup.contains(e.target)) hide(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') hide(); });
  window.addEventListener('scroll', hide, true); window.addEventListener('resize', hide);
  function apply(value) { enabled = !!value; document.body.classList.toggle('tooltips-disabled', !enabled); const toggle = document.getElementById('show-tooltips'); toggle.checked = enabled; hide(); }
  document.getElementById('show-tooltips').addEventListener('change', e => { const previous = enabled; try { onChange(e.target.checked); apply(e.target.checked); } catch { apply(previous); } });
  apply(enabled); return { setEnabled: apply };
}
