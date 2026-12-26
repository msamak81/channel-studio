import { h, num } from './util.js';

// خط أو مساحة لسلسلة واحدة، مع مؤشر يتبع الفأرة ولوحة المفاتيح. الزمن من اليسار إلى اليمين.
export function lineChart({ points, label, fmt = num, area = true, yMax, marks = [], xTicks, height = 220 }) {
  if (points.length < 2) return h('p', { class: 'empty' }, 'لا توجد بيانات كافية للرسم بعد.');
  const small = innerWidth < 820, W = small ? 380 : 720, H = small ? 190 : height, m = { t: 14, r: 12, b: 26, l: 46 };
  const lo = Math.min(0, ...points.map((p) => p.y)), top = yMax ?? nice(Math.max(1, ...points.map((p) => p.y)));
  const X = (i) => m.l + i / (points.length - 1) * (W - m.l - m.r), Y = (v) => m.t + (1 - (v - lo) / (top - lo)) * (H - m.t - m.b);
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(p.y).toFixed(1)}`).join('');
  const cross = h('line', { class: 'cross', y1: m.t, y2: H - m.b, visibility: 'hidden' }), dot = h('circle', { class: 'dot', r: 5, visibility: 'hidden' });
  const tip = h('div', { class: 'tip', hidden: true });
  const step = Math.max(1, Math.round((points.length - 1) / (small ? 3 : 5)));
  const ticks = xTicks || points.map((p, i) => ({ i, t: p.x })).filter((t) => t.i % step === 0 && points.length - 1 - t.i >= step * .6 || t.i === points.length - 1);
  const svg = h('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': label, tabindex: 0 },
    [0, .5, 1].map((k) => { const v = lo + (top - lo) * k; return [h('line', { class: 'grid', x1: m.l, x2: W - m.r, y1: Y(v), y2: Y(v) }), h('text', { class: 'tick', x: m.l - 8, y: Y(v) + 4, 'text-anchor': 'end' }, fmt(v))]; }),
    ticks.map((t) => h('text', { class: 'tick', x: X(t.i), y: H - 6, 'text-anchor': t.i === points.length - 1 ? 'end' : t.i ? 'middle' : 'start' }, t.t)),
    area && h('path', { class: 'area', d: `${d}L${X(points.length - 1)} ${Y(lo)}L${X(0)} ${Y(lo)}Z` }), h('path', { class: 'line', d }),
    marks.map((k) => h('line', { class: 'mark', x1: X(k.i), x2: X(k.i), y1: m.t, y2: H - m.b })), cross, dot);
  let cur = points.length - 1;
  const show = (i) => {
    cur = Math.max(0, Math.min(points.length - 1, i)); const p = points[cur], x = X(cur);
    cross.setAttribute('x1', x); cross.setAttribute('x2', x); dot.setAttribute('cx', x); dot.setAttribute('cy', Y(p.y));
    cross.setAttribute('visibility', 'visible'); dot.setAttribute('visibility', 'visible');
    tip.hidden = false; tip.replaceChildren(h('b', {}, fmt(p.y)), h('span', {}, p.tip || p.x));
    tip.style.left = Math.min(88, Math.max(12, x / W * 100)) + '%';
  };
  const hide = () => { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); dot.setAttribute('visibility', 'hidden'); };
  svg.addEventListener('pointermove', (e) => { const b = svg.getBoundingClientRect(); show(Math.round(((e.clientX - b.left) / b.width * W - m.l) / (W - m.l - m.r) * (points.length - 1))); });
  svg.addEventListener('pointerleave', hide); svg.addEventListener('focus', () => show(cur)); svg.addEventListener('blur', hide);
  svg.addEventListener('keydown', (e) => { if (e.key === 'ArrowRight') show(cur + 1); else if (e.key === 'ArrowLeft') show(cur - 1); else return; e.preventDefault(); });
  return h('div', { class: 'chart', dir: 'ltr' }, svg, tip);
}
export const dataTable = (cols, rows) => h('details', { class: 'data' }, h('summary', {}, 'عرض الأرقام في جدول'),
  h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, cols.map((c) => h('th', { scope: 'col' }, c)))), h('tbody', {}, rows.map((r) => h('tr', {}, r.map((c) => h('td', {}, c))))))));

export function bars(rows, fmt = num) {
  if (!rows.length) return h('p', { class: 'empty' }, 'لا توجد بيانات في هذه الفترة. يخفي يوتيوب بعض التقارير حين يكون عدد المشاهدين قليلًا.');
  const max = Math.max(...rows.map((r) => r.value)), sum = rows.reduce((a, r) => a + r.value, 0);
  return h('ul', { class: 'bars' }, rows.map((r) => h('li', { title: `${r.name}: ${fmt(r.value)}` },
    h('span', { class: 'bn' }, r.name), h('span', { class: 'bt' }, h('i', { style: `width:${Math.max(1, r.value / max * 100)}%` })), h('span', { class: 'bv' }, fmt(r.value), fmt === num && h('small', {}, ` ${Math.round(r.value / sum * 100)}%`)))));
}
function nice(v) { const p = 10 ** Math.floor(Math.log10(v)); return [1, 2, 2.5, 5, 10].map((k) => k * p).find((k) => k >= v); }
