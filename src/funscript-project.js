export const IMPORT_LIMIT = 100000;
export const IMPORT_DEFAULTS = { mode: 'blend', blend: 50, strength: 100, maxSpeed: 60, smoothing: 1000, valves: false, plus: 'rise', minus: 'fall', plusDelay: 0, minusDelay: 0, valveInterval: 1000 };
const number = (n, min, max, label) => { if (!Number.isFinite(n) || n < min || n > max) throw Error(`${label} must be between ${min} and ${max}.`); return n; };
export function importSettings(input = {}, partial = false) {
  const s = partial ? {} : { ...IMPORT_DEFAULTS };
  for (const [key, value] of Object.entries(input)) {
    if (!Object.hasOwn(IMPORT_DEFAULTS, key)) throw Error('Unknown import setting.');
    if (['mode', 'plus', 'minus'].includes(key)) { if (!(key === 'mode' ? ['rhythm','movement','blend'] : ['rise','fall','high','low','open','closed']).includes(value)) throw Error('Unknown interpretation or valve rule.'); }
    else if (key === 'valves') { if (typeof value !== 'boolean') throw Error('Invalid valve setting.'); }
    else number(value, ['plusDelay','minusDelay'].includes(key) ? -60000 : 0, ({ blend:100, strength:200, maxSpeed:100, smoothing:30000, valveInterval:60000 })[key] ?? 60000, key);
    s[key] = value;
  }
  if (s.valveInterval !== undefined && s.valveInterval < 100) throw Error('Valve interval must be at least 0.1 seconds.');
  return s;
}
export function sourceActions(actions) {
  if (!Array.isArray(actions) || actions.length < 3 || actions.length > IMPORT_LIMIT) throw Error('Choose a funscript with 3–100,000 actions.');
  let previous = -1;
  return actions.map(p => {
    const at = Array.isArray(p) ? p[0] : p?.at, pos = Array.isArray(p) ? p[1] : p?.pos;
    if (!Number.isSafeInteger(at) || at < 0 || at <= previous || !Number.isFinite(pos) || pos < 0 || pos > 100) throw Error('Source actions need unique increasing integer times and positions from 0 to 100.');
    previous = at; return [at, pos];
  });
}
export function parseImportSource(text, name = 'Imported funscript') {
  if (new TextEncoder().encode(text).length > 20000000) throw Error('Funscript import limit: 20 MB.');
  let data;try{data=JSON.parse(text.replace(/^\uFEFF/,''));}catch{throw Error('Choose a valid JSON funscript file.');}
  const actions = sourceActions(data?.actions), duration = actions.at(-1)[0];
  if (duration < 250 || duration > Number.MAX_SAFE_INTEGER) throw Error('Import a source lasting at least 0.25 seconds within representable time.');
  return { name: String(name).replace(/\.funscript$/i,'').trim().slice(0,100) || 'Imported funscript', duration, actions };
}
export function createImport(source) { return validateImportProject({ version:1, source, settings:{...IMPORT_DEFAULTS}, range:{ start:0,end:source.duration }, passages:[], video:{ name:'', offset:0, linked:false }, pacing:500, autoReason:'' }); }
export function validateImportProject(p) {
  if (!p || p.version !== 1 || typeof p.source?.name !== 'string' || !p.source.name.trim() || p.source.name.length > 100) throw Error('Invalid funscript import project.');
  const actions = sourceActions(p.source.actions), duration = actions.at(-1)[0];
  number(duration,250,Number.MAX_SAFE_INTEGER,'Source duration'); if (p.source.duration !== duration) throw Error('Source duration does not match its timestamps.');
  const range = p.range; number(range?.start,0,duration-250,'Range start'); number(range?.end,range.start+250,duration,'Range end');
  if (!Array.isArray(p.passages) || p.passages.length > 100) throw Error('Use up to 100 passage overrides.');
  let previous = -1;
  const passages = p.passages.map(o => {
    number(o.start,0,duration-250,'Passage start'); number(o.end,o.start+250,duration,'Passage end');
    if (o.start < previous) throw Error('Passages must be sorted and must not overlap.'); previous=o.end;
    return { start:o.start,end:o.end,fade:number(o.fade??500,0,(o.end-o.start)/2,'Passage fade'),settings:importSettings(o.settings,true) };
  });
  const video=p.video || {}; if (typeof video.name !== 'string' || video.name.length>300 || typeof video.linked !== 'boolean') throw Error('Invalid video reference.');
  return { version:1,pacing:number(p.pacing??500,100,2000,'Conversion pacing'),source:{name:p.source.name,duration,actions},settings:importSettings(p.settings),range:{start:range.start,end:range.end},passages,video:{name:video.name,offset:number(video.offset??0,-3600000,3600000,'Video offset'),linked:video.linked},autoReason:String(p.autoReason||'').slice(0,500) };
}

// Translate source-time selection into video time without changing source events.
export function importVideoWindow(project, videoDuration) {
  if (!Number.isFinite(videoDuration)) throw Error('Select the local video and wait for its duration to load.');
  const start = Math.max(0,(project.range.start-project.video.offset)/1000);
  const end = (project.range.end-project.video.offset)/1000;
  if (end<=start || end>videoDuration+.05) throw Error('The linked range is outside this video. Adjust the import range or video offset.');
  return {start,end:Math.min(end,videoDuration),offset:project.video.offset+start*1000-project.range.start};
}
