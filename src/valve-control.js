const STATES = [
  { value: 'closed', label: 'Both closed', plus: false, minus: false },
  { value: 'plus', label: '+ open', plus: true, minus: false },
  { value: 'minus', label: '− open', plus: false, minus: true },
  { value: 'both', label: 'Both open', plus: true, minus: true },
];
let nextId = 0;

// Native radio inputs provide arrow-key navigation and one unambiguous selection.
export function createValveControl({ label, onChange, compact = false }) {
  const root = document.createElement('fieldset'); root.className = `valve-choice${compact ? ' compact' : ''}`;
  const legend = document.createElement('legend'); legend.textContent = compact ? 'Valves' : label; root.setAttribute('aria-label', label); root.append(legend);
  const name = `valves-${++nextId}`, inputs = [];
  for (const state of STATES) {
    const option = document.createElement('label'); option.className = 'valve-option';
    const input = document.createElement('input'); input.type = 'radio'; input.name = name; input.value = state.value;
    const text = document.createElement('span'); text.textContent = state.label;
    input.addEventListener('change', () => { if (input.checked) onChange({ plus: state.plus, minus: state.minus }); });
    option.append(input, text); root.append(option); inputs.push({ input, state });
  }
  return {
    root,
    render({ plus, minus }, disabled = false) {
      for (const { input, state } of inputs) { input.checked = state.plus === plus && state.minus === minus; input.disabled = disabled; }
    },
  };
}
