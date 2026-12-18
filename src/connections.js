// Separate from settings and libraries so connection codes never enter exports.
export const CONNECTIONS_KEY = 'vacumate.connection-codes.v1';
const MAX_CODES = 20;
const validCode = value => typeof value === 'string' && value.length > 0 && value.length <= 2048 && /^[\x21-\x7e]+$/.test(value) && !/["']/.test(value);
export function readConnectionCodes(storage = localStorage) {
  const raw = storage.getItem(CONNECTIONS_KEY);
  if (!raw) return [];
  const codes = JSON.parse(raw);
  if (!Array.isArray(codes) || codes.length > MAX_CODES || codes.some(code => !validCode(code))) throw Error('Saved connection codes could not be read. Existing storage was left unchanged.');
  return [...new Set(codes)];
}
export function rememberConnectionCode(value, storage = localStorage) {
  const code = value.trim();
  if (!validCode(code)) throw Error('Cannot remember this connection code.');
  const codes = [code, ...readConnectionCodes(storage).filter(item => item !== code)].slice(0, MAX_CODES);
  storage.setItem(CONNECTIONS_KEY, JSON.stringify(codes));
  return codes;
}
export function forgetConnectionCode(code, storage = localStorage) {
  const codes = readConnectionCodes(storage).filter(item => item !== code);
  if (codes.length) storage.setItem(CONNECTIONS_KEY, JSON.stringify(codes));
  else storage.removeItem(CONNECTIONS_KEY);
  return codes;
}
export function connectionCodeLabel(code, index) {
  // Keep the full code out of the visible option label, including short codes.
  return `Code ${index + 1} · …${code.length > 8 ? code.slice(-4) : '••••'}`;
}
