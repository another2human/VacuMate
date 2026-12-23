export function valveIndicator(engine, track) {
  const symbol = track === 'plus' ? '+' : '−';
  const reported = engine.confirmed?.[track === 'plus' ? 'strokePlusValve' : 'strokeMinusValve'];
  const state = !engine.connected || typeof reported !== 'boolean' ? 'unknown' : reported ? 'open' : 'closed';
  const request = engine.connected ? engine.pendingValve(track) : null;
  const label = `Valve ${symbol}: ${state === 'unknown' ? 'state unknown' : `reported ${state}`}${request ? `; pending ${request.value ? 'open' : 'closed'}` : ''}`;
  return { state, pending: !!request, label };
}

export function renderValveIndicators(engine, root = document) {
  for (const track of ['plus', 'minus']) {
    const element = root.getElementById(`transport-hold-${track}-open`);
    const { state, pending, label } = valveIndicator(engine, track);
    element.dataset.state = state;
    element.classList.toggle('pending', pending);
    const symbol = track === 'plus' ? '+' : '−';
    element.setAttribute('aria-label', `Hold Valve ${symbol} open. ${label}. Release to restore control.`);
    root.getElementById(`valve-status-${track}`).textContent = `${state === 'unknown' ? 'Unknown' : state === 'open' ? 'Open' : 'Closed'}${pending ? ' (pending)' : ''}`;
    element.dataset.tooltip = `Hold to open Valve ${symbol}; release to restore control. ${label}. Device report, not a physical sensor reading. Input bindings are available in Settings.`;
  }
}
