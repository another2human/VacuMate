const fields = { speed: 'targetSpeed', plus: 'strokePlusValve', minus: 'strokeMinusValve' };
const labels = { speed: 'Motor', plus: 'Valve +', minus: 'Valve −' };
const ms = n => n == null ? '—' : Math.round(n) + ' ms';
const display = (track, value) => value == null ? '—' : track === 'speed' ? value + '%' : value ? 'Open' : 'Closed';

// Keep only the values relevant to timing. Never retain the device response or error.
export class CommandHistory {
  entries = [];
  revision = 0;
  clear() {
    this.entries = [];
    this.revision++;
  }
  request(track, value, source, position, intended) {
    const row = { track, value, source, position, requestedAt: Date.now(), status: 'Queued' };
    this.entries.push(row);
    if (this.entries.length > 200) this.entries.shift();
    this.revision++;
    const update = patch => { Object.assign(row, patch); this.revision++; };
    return {
      sent: dispatch => update({ status: 'Sent', queueMs: dispatch - intended }),
      skipped: () => update({ status: 'Skipped' }),
      failed: () => update({ status: 'Failed' }),
      reply: (state, responseMs) => {
        const reported = state?.[fields[track]];
        const valid = track === 'speed' ? Number.isFinite(reported) && reported >= 0 && reported <= 100 : typeof reported === 'boolean';
        update({ responseMs, reported: valid ? reported : null,
          status: !valid ? 'Unknown' : reported === value ? 'Matched' : 'Different' });
      }
    };
  }
}

export function installHistory(history, $) {
  let revision = -1, entries = history.entries;
  const headings = [...document.querySelectorAll('.history-scroll th')].map(th => th.textContent);
  const filter = $('history-filter');
  const body = $('history-rows');
  function render() {
    if (entries !== history.entries) {
      entries = history.entries;
      pause.checked = filter.disabled = false;
    }
    if (revision === history.revision || $('history-pause').checked) return;
    revision = history.revision;
    const rows = history.entries.filter(row => !filter.value || row.track === filter.value);
    const sent = rows.filter(row => row.queueMs != null);
    const skipped = rows.filter(row => row.status === 'Skipped').length;
    const longest = sent.length ? ms(Math.max(...sent.map(row => row.queueMs))) : '—';
    $('history-summary').textContent = rows.length
      ? `${rows.length} requests · ${sent.length} sent · ${skipped} skipped · Longest queue wait ${longest}`
      : 'No requests to show. Try adjusting the speed in Live.';
    const fragment = document.createDocumentFragment();
    for (const row of rows.slice(-12).reverse()) {
      const tr = document.createElement('tr');
      tr.dataset.status = row.status;
      const time = new Date(row.requestedAt);
      const when = time.toTimeString().slice(0, 8) + '.' + String(time.getMilliseconds()).padStart(3, '0');
      const source = row.position == null ? row.source : row.source + ' · ' + (row.position / 1000).toFixed(2) + ' s';
      for (const value of [when, source, labels[row.track], display(row.track, row.value),
        display(row.track, row.reported), ms(row.queueMs), ms(row.responseMs), row.status]) {
        const cell = document.createElement('td');
        cell.dataset.label = headings[tr.cells.length];
        cell.textContent = value;
        tr.append(cell);
      }
      fragment.append(tr);
    }
    body.replaceChildren(fragment);
  }
  const pause = $('history-pause');
  pause.onchange = () => { filter.disabled = pause.checked; render(); };
  filter.onchange = () => { revision = -1; render(); };
  $('history-clear').onclick = () => {
    history.clear();
    render();
  };
  return render;
}
