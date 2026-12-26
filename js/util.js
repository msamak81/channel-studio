import { CONFIG } from './config.js';

// بناء DOM بالنص فقط: لا innerHTML، فعناوين يوتيوب بيانات غير موثوقة.
export function h(tag, props, ...kids) {
  const svg = ['svg', 'path', 'line', 'circle', 'rect', 'text', 'g', 'polyline'].includes(tag);
  const el = svg ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.setAttribute('class', v);
    else if (k === 'style') el.style.cssText = v;
    else if (['value', 'checked', 'disabled', 'selected'].includes(k)) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  add(el, kids);
  return el;
}
function add(el, kids) {
  for (const c of kids.flat(Infinity)) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(String(c)));
}
export const put = (el, ...kids) => { el.replaceChildren(); add(el, kids); return el; };

const L = 'ar-u-nu-latn';
const nf = new Intl.NumberFormat(L), nf1 = new Intl.NumberFormat(L, { maximumFractionDigits: 1 });
const cf = new Intl.NumberFormat(L, { notation: 'compact', maximumFractionDigits: 1 });
export const num = (n) => (n == null || !isFinite(n) ? '—' : Math.abs(n) >= 100000 ? cf.format(n) : nf.format(Math.round(n)));
export const dec = (n) => (n == null || !isFinite(n) ? '—' : nf1.format(n));
export const pct = (n) => (n == null || !isFinite(n) ? '—' : nf1.format(n) + '%');
export const dur = (s) => {
  if (s == null || !isFinite(s)) return '—';
  s = Math.round(s); const H = Math.floor(s / 3600), M = Math.floor((s % 3600) / 60), S = String(s % 60).padStart(2, '0');
  return H ? `${H}:${String(M).padStart(2, '0')}:${S}` : `${M}:${S}`;
};
export const isoDur = (d) => {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(d || '');
  return m ? (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0) : 0;
};
const tz = CONFIG.tz.name;
const f = (o) => new Intl.DateTimeFormat(L, { timeZone: tz, ...o });
const fd = f({ day: 'numeric', month: 'short' }), fw = f({ weekday: 'long', day: 'numeric', month: 'long' }), ft = f({ hour: 'numeric', minute: '2-digit' });
export const fmtDate = (d) => fd.format(new Date(d));
export const fmtDay = (d) => fw.format(new Date(d));
export const fmtTime = (d) => ft.format(new Date(d));
export const fmtDT = (d) => `${fmtDay(d)}، ${fmtTime(d)}`;

export const DAY = 864e5;
// تاريخ الرياض YYYY-MM-DD
export const ymd = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(d));
export const at = (day, time) => new Date(`${day}T${time}:00${CONFIG.tz.offset}`);
export const addDays = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);
export const dow = (day) => new Date(day + 'T00:00:00Z').getUTCDay();
export const hm = (d) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit' }).format(new Date(d));
export const bytes = (n) => (n > 1e9 ? dec(n / 1e9) + ' GB' : dec(n / 1e6) + ' MB');

export function toast(msg, kind = '') {
  const t = h('div', { class: 'toast ' + kind }, msg);
  document.getElementById('toasts').append(t);
  setTimeout(() => t.remove(), kind === 'bad' ? 9000 : 5000);
}
export const settings = {
  get() { try { return JSON.parse(localStorage.getItem('studio.settings')) || {}; } catch { return {}; } },
  set(o) { localStorage.setItem('studio.settings', JSON.stringify({ ...settings.get(), ...o })); },
};
export const defaults = () => ({ ...CONFIG.uploadDefaults, ...(settings.get().upload || {}) });
