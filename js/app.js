import { CONFIG } from './config.js';
import { h, put, num, dec, pct, dur, fmtDate, fmtDay, fmtTime, fmtDT, ymd, addDays, at, hm, dow, toast, settings, defaults, DAY } from './util.js';
import * as auth from './auth.js';
import * as api from './api.js';
import * as up from './upload.js';
import { lineChart, dataTable, bars } from './charts.js';
import { goalStatus, joinVideos, lastDataDay, byFormat, insights, retentionFacts, freeSlots, trafficName, deviceName, countryName, validate, MIN_VIEWS } from './logic.js';

const app = document.getElementById('app');
const state = { channel: null, videos: [], playlists: [], analytics: null, days: 28, loading: false, error: null, sort: 'date', kind: 'all', open: null };
const VIEWS = { overview: ['نظرة عامة', overview], videos: ['الفيديوهات', videosView], audience: ['الجمهور', audience], schedule: ['الجدول', schedule], upload: ['الرفع', uploadView], settings: ['الإعدادات', settingsView] };
const view = () => { const v = location.hash.slice(2).split('/')[0]; return VIEWS[v] ? v : 'overview'; };

/* ---------- تحميل ---------- */
let run = 0;
async function load() {
  const me = ++run; state.loading = true; state.error = null; render();
  try {
    const ch = await api.getChannel();
    if (!api.mode.demo && CONFIG.channelId && ch.id !== CONFIG.channelId) throw Object.assign(new Error(`دخلت بقناة «${ch.title}»، وهذه الأداة مضبوطة على «${CONFIG.channelName}». أعد الدخول واختر القناة الصحيحة.`), { wrong: true });
    const end = ymd(), days = state.days || Math.max(1, Math.ceil((Date.now() - Date.parse(ch.publishedAt)) / DAY));
    const [videos, analytics, goalDaily, playlists] = await Promise.all([
      api.getVideos(ch.uploads),
      api.getAnalytics(addDays(end, -(days - 1)), end, days).catch((e) => ({ failed: e, totals: {}, daily: [], videos: [], traffic: [], search: [], countries: [], devices: [], ages: [], errors: [] })),
      // وتيرة الهدف ثابتة على ٢٨ يومًا مكتملًا مهما كانت الفترة المعروضة (بيانات يوتيوب تتأخر نحو يومين).
      api.report({ startDate: [addDays(end, -30), ymd(ch.publishedAt)].sort()[1], endDate: addDays(end, -3), dimensions: 'day', sort: 'day', metrics: 'subscribersGained,subscribersLost' }).catch(() => []),
      api.getPlaylists().catch(() => []),
    ]);
    if (me !== run) return;
    Object.assign(state, { channel: ch, videos, analytics, goalDaily, playlists, loadedAt: new Date(), loadedDays: days });
  } catch (e) { if (me !== run) return; state.error = e; if (e.wrong) { state.channel = null; auth.forget(); } }
  state.loading = false; render();
}
async function login() {
  try { await auth.signIn(); api.mode.demo = false; await load(); } catch (e) { toast(e.message, 'bad'); render(); }
}
/* يبقى الدخول قائمًا: يُجدَّد قبل انتهاء الساعة، وحده إن سُمح بالنوافذ المنبثقة، وإلا مع أول نقرة. */
let pause = 0, blocked = false;
async function renew(auto) {
  if (api.mode.demo || !auth.remembered() || !auth.clientId() || auth.minutesLeft() > 10 || Date.now() < pause) return;
  const had = !!auth.token();
  try {
    await auth.signIn(); if (auto) blocked = false;
    if (!state.channel) return load();
    app.querySelector('.expired')?.remove();
    if (!had && !['upload', 'settings'].includes(view()) && !document.querySelector('dialog[open]')) load();
  } catch (e) {
    if (e.blocked && auto) blocked = true; else pause = Date.now() + 6e5; // أغلق النافذة: لا نكررها عشر دقائق
    if (!auth.token() && !state.loading && !(state.channel && view() === 'settings')) render();
  }
}
addEventListener('click', (e) => { if (!e.target.closest?.('[data-noauth],input,label,select,textarea,dialog') && !(view() === 'upload' && e.target.closest?.('main'))) renew(false); }, true);
setInterval(() => { if (!blocked && (up.busy() || document.visibilityState === 'visible')) renew(true); }, 6e4);
function demo() { api.mode.demo = true; load(); }

/* ---------- الهيكل ---------- */
function render() {
  if (!state.channel) return put(app, welcome());
  const cur = view(), expired = !api.mode.demo && !auth.token(), main = h('main', { id: 'main', class: state.loading ? 'loading' : '', 'aria-busy': String(state.loading) });
  put(app, h('a', { class: 'skip', href: '#main', onclick: (e) => { e.preventDefault(); main.tabIndex = -1; main.focus(); } }, 'تخطَّ إلى المحتوى'),
    h('header', { class: 'top' }, h('div', { class: 'brand' }, h('img', { src: state.channel.thumb || 'icon.svg', alt: '', referrerpolicy: 'no-referrer' }), h('strong', {}, state.channel.title)),
      h('nav', { 'aria-label': 'أقسام الأداة' }, Object.entries(VIEWS).map(([k, [t]]) => h('a', { href: '#/' + k, 'aria-current': k === cur ? 'page' : null }, t, k === 'upload' && up.queue.some((i) => i.state !== 'done') && h('i', { class: 'badge' }, up.queue.filter((i) => i.state !== 'done').length)))),
      h('div', { class: 'acts' }, h('button', { class: 'ghost', 'data-noauth': '', onclick: () => (api.mode.demo || auth.token() ? load() : login()), disabled: state.loading }, state.loading ? 'يحدّث' : 'حدّث'),
        api.mode.demo ? h('button', { class: 'ghost', onclick: () => { api.mode.demo = false; state.channel = null; render(); } }, 'خروج') : h('button', { class: 'ghost', 'data-noauth': '', onclick: async () => { if (up.busy()) return toast('انتظر انتهاء الرفع أولًا.', 'bad'); await auth.signOut(); state.channel = null; render(); } }, 'خروج'))),
    api.mode.demo && h('p', { class: 'strip' }, 'بيانات مصطنعة للتجربة، وليست أرقام قناتك. لا يُرفع شيء إلى يوتيوب.'),
    expired && h('p', { class: 'strip warnstrip expired' }, 'انتهت جلسة Google (مدتها ساعة). ', h('button', { 'data-noauth': '', onclick: login }, 'جدّد الدخول')),
    state.error && h('p', { class: 'strip badstrip', role: 'alert' }, state.error.message), main);
  VIEWS[cur][1](main);
  const nav = app.querySelector('nav'), on = nav.querySelector('[aria-current]');
  if (nav.scrollWidth > nav.clientWidth) nav.scrollLeft += on.getBoundingClientRect().left - nav.getBoundingClientRect().left - 20;
}
function welcome() {
  const has = !!auth.clientId();
  return h('main', { class: 'welcome' }, h('img', { src: 'icon.svg', alt: '', width: 72, height: 72 }), h('h1', {}, 'ديوان القناة'),
    h('p', {}, `متابعة «${CONFIG.channelName}» ورفع حلقاتها وجدولتها، من متصفحك إلى يوتيوب مباشرة.`),
    state.loading ? h('p', { role: 'status' }, 'يقرأ بيانات القناة') : h('div', { class: 'bar center' }, has ? h('button', { class: 'primary', 'data-noauth': '', onclick: login }, 'ادخل بحساب القناة') : null, h('button', { class: has ? 'ghost' : 'primary', 'data-noauth': '', onclick: demo }, 'جرّب ببيانات مصطنعة')),
    state.error && h('p', { class: 'err', role: 'alert' }, state.error.message),
    has && blocked && auth.remembered() && h('p', { class: 'hint' }, 'ليتجدد الدخول وحده، اسمح بالنوافذ المنبثقة لهذا الموقع من أيقونة شريط العنوان في Chrome.'),
    !has && h('section', { class: 'card' }, h('h2', {}, 'الربط بحساب Google'), h('p', {}, 'ألصق معرّف عميل OAuth بعد إنشائه من Google Cloud. الخطوات في ملف README بالمستودع.'), clientForm()),
    h('p', { class: 'hint' }, 'لا خادم لهذه الأداة. رمز الدخول يبقى في هذا المتصفح حتى تضغط «خروج»، وبيانات قناتك لا تُحفظ على GitHub. ', h('a', { href: 'privacy.html' }, 'سياسة الخصوصية')));
}
function clientForm() {
  const i = h('input', { value: settings.get().clientId || '', dir: 'ltr', id: 'cid', placeholder: '…apps.googleusercontent.com', autocomplete: 'off', spellcheck: 'false' });
  return h('form', { class: 'field', onsubmit: (e) => { e.preventDefault(); const v = i.value.trim(); if (v && !/^[\w-]+\.apps\.googleusercontent\.com$/.test(v)) return toast('المعرّف يجب أن ينتهي بـ apps.googleusercontent.com', 'bad'); settings.set({ clientId: v }); toast(v ? 'حُفظ المعرّف في هذا المتصفح.' : 'أُزيل المعرّف المحفوظ.'); render(); } },
    h('label', { for: 'cid' }, 'معرّف العميل (Client ID)'), h('div', { class: 'inline' }, i, h('button', {}, 'احفظ المعرّف')));
}
const card = (title, ...kids) => h('section', { class: 'card' }, h('h2', {}, title), ...kids);
function rangeBar() {
  return h('div', { class: 'seg', role: 'group', 'aria-label': 'الفترة' }, [[7, '٧ أيام'], [28, '٢٨ يومًا'], [90, '٩٠ يومًا'], [0, 'منذ البداية']].map(([d, t]) => h('button', { 'aria-pressed': String(state.days === d), onclick: () => { state.days = d; load(); } }, t)));
}
function analyticsFail() {
  const a = state.analytics; if (a.failed) return h('p', { class: 'strip badstrip' }, 'تعذّرت قراءة التحليلات: ' + a.failed.message);
  return a.errors.length ? h('p', { class: 'strip warnstrip' }, `تعذّر تحميل ${a.errors.length} من تقارير التحليلات: ${a.errors[0].message}`) : null;
}

/* ---------- نظرة عامة ---------- */
function delta(now, before) {
  if (before == null || !state.days) return null;
  if (!before) return h('small', { class: 'delta' }, 'لا مقارنة: الفترة السابقة صفر');
  const p = (now - before) / before * 100; return h('small', { class: 'delta ' + (p >= 0 ? 'up' : 'down') }, `${p >= 0 ? '▲' : '▼'} ${pct(Math.abs(p))} عن الفترة السابقة`);
}
const stat = (t, v, extra) => h('div', { class: 'stat' }, h('span', {}, t), h('b', {}, v), extra);
function overview(el) {
  const a = state.analytics, t = a.totals, p = a.prev || {}, joined = joinVideos(state.videos, a.videos), g = goalStatus(state.channel.subs, state.goalDaily || []);
  const net = (o) => (o.subscribersGained == null ? null : o.subscribersGained - o.subscribersLost);
  const L = byFormat(joined, 'long'), S = byFormat(joined, 'short');
  put(el, h('section', { class: 'goal' }, h('div', {}, h('span', {}, 'المشتركون'), h('b', { class: 'hero' }, num(state.channel.subs)), h('span', {}, `من ${num(CONFIG.goal.subscribers)}`)),
      h('div', { class: 'gbar' }, h('div', { class: 'track', role: 'progressbar', 'aria-label': 'التقدّم نحو الهدف', 'aria-valuenow': Math.round(g.share * 100), 'aria-valuemin': 0, 'aria-valuemax': 100 }, h('i', { style: `width:${g.share * 100}%` })),
        h('p', {}, g.done ? 'تحقق الهدف.' : g.daysLeft ? `بقي ${num(g.left)} مشترك و${num(g.daysLeft)} يومًا. المطلوب ${dec(g.need)} يوميًا، والوتيرة الحالية ${dec(g.pace)}.` : `انتهت المدة، وبقي ${num(g.left)} مشترك.`))),
    h('div', { class: 'head' }, h('h1', {}, 'نظرة عامة'), rangeBar()), analyticsFail(),
    h('div', { class: 'stats' }, stat('المشاهدات', num(t.views), delta(t.views, p.views)), stat('صافي المشتركين', num(net(t)), delta(net(t), net(p))), stat('ساعات المشاهدة', dec(t.estimatedMinutesWatched / 60), delta(t.estimatedMinutesWatched, p.estimatedMinutesWatched)), stat('متوسط ما يُشاهَد', pct(t.averageViewPercentage), h('small', {}, `متوسط المدة ${dur(t.averageViewDuration)}`))),
    h('div', { class: 'two' }, card('ماذا تقول الأرقام', h('ul', { class: 'ins' }, insights({ channel: state.channel, joined, analytics: a, goal: g }).map((i) => h('li', { class: i.level }, h('b', {}, i.title), h('p', {}, i.text))))),
      card('الحلقات مقابل الـ Shorts', h('div', { class: 'scroll' }, h('table', { class: 'cmp' }, h('thead', {}, h('tr', {}, ['', 'حلقات', 'Shorts'].map((x) => h('th', { scope: 'col' }, x)))), h('tbody', {}, [['فيديوهات شوهدت', num(L.count), num(S.count)], ['مشاهدات', num(L.views), num(S.views)], ['ساعات مشاهدة', dec(L.minutes / 60), dec(S.minutes / 60)], ['مشتركون جدد', num(L.subs), num(S.subs)], ['مشترك لكل ١٠٠٠ مشاهدة', dec(L.rate), dec(S.rate)], ['متوسط ما يُشاهَد', pct(L.pct), pct(S.pct)]].map((r) => h('tr', {}, h('th', { scope: 'row' }, r[0]), h('td', {}, r[1]), h('td', {}, r[2]))))), (L.views < MIN_VIEWS || S.views < MIN_VIEWS) && h('p', { class: 'hint' }, 'العيّنة صغيرة، فلا تبنِ قرارًا على هذه الفروق.')))),
    chartCard('المشاهدات يوميًا', 'views'), chartCard('المشتركون الجدد يوميًا', 'subscribersGained'),
    h('p', { class: 'hint' }, `آخر تحديث ${fmtTime(state.loadedAt)}. مشاهدات القناة على العدّاد المباشر: ${num(state.channel.views)}. أما أرقام هذه الصفحة فمن تحليلات يوتيوب، ${lagNote()} ويقرّب يوتيوب عدد المشتركين فوق الألف.`));
}
function lagNote() {
  const d = lastDataDay(state.analytics.daily);
  return `وهي تتأخر يومين إلى ثلاثة${d ? `، وآخر بيانات وصلت ليوم ${fmtDate(d)}` : ''}.`;
}
function chartCard(title, key) {
  const all = state.analytics.daily, first = all.findIndex((r) => r.views > 0), d = first > 1 ? all.slice(first - 1) : all; return card(title, lineChart({ label: title, points: d.map((r) => ({ x: fmtDate(r.day), y: r[key] || 0 })) }), d.length > 1 && dataTable(['اليوم', title], d.map((r) => [fmtDate(r.day), num(r[key])]).reverse()));
}

/* ---------- الفيديوهات ---------- */
const SORT = { date: ['الأحدث', (v) => Date.parse(v.publishedAt)], views: ['المشاهدات', (v) => v.views], subs: ['المشتركون', (v) => v.a.subs], rate: ['التحويل', (v) => v.a.rate ?? -1], pct: ['الاحتفاظ', (v) => v.a.pct ?? -1] };
const badge = (v) => v.scheduledAt ? h('span', { class: 'pill sched' }, `مجدول ${fmtDate(v.scheduledAt)}`) : v.privacy !== 'public' ? h('span', { class: 'pill' }, v.privacy === 'unlisted' ? 'غير مدرج' : 'خاص') : null;
function videosView(el) {
  const list = joinVideos(state.videos, state.analytics.videos).filter((v) => state.kind === 'all' || v.kind === state.kind).sort((a, b) => SORT[state.sort][1](b) - SORT[state.sort][1](a));
  put(el, h('div', { class: 'head' }, h('h1', {}, 'الفيديوهات'), rangeBar()), analyticsFail(),
    h('div', { class: 'filters' }, h('div', { class: 'seg', role: 'group', 'aria-label': 'النوع' }, [['all', 'الكل'], ['long', 'حلقات'], ['short', 'Shorts']].map(([k, t]) => h('button', { 'aria-pressed': String(state.kind === k), onclick: () => { state.kind = k; videosView(el); } }, t))),
      h('label', { class: 'inline' }, 'الترتيب', h('select', { onchange: (e) => { state.sort = e.target.value; videosView(el); } }, Object.entries(SORT).map(([k, [t]]) => h('option', { value: k, selected: state.sort === k }, t))))),
    list.length ? h('div', { class: 'scroll card flush' }, h('table', { class: 'vids' }, h('thead', {}, h('tr', {}, ['الفيديو', 'مشاهدات', 'مشتركون', 'لكل ١٠٠٠', 'يُشاهَد', 'إعجاب', ''].map((t) => h('th', { scope: 'col' }, t)))),
      h('tbody', {}, list.map((v) => h('tr', {}, h('td', {}, h('button', { class: 'vt', onclick: () => detail(v) }, h('img', { src: v.thumb, alt: '', loading: 'lazy' }), h('span', {}, h('b', {}, v.title), h('small', { class: 'meta' }, h('span', { class: 'kind ' + v.kind }, v.kind === 'short' ? 'Short' : 'حلقة'), h('bdi', {}, v.processing ? 'قيد المعالجة' : dur(v.seconds)), h('bdi', {}, fmtDate(v.publishedAt)), badge(v))))),
        h('td', {}, num(v.views), state.days && !v.pending && v.views !== v.a.views ? h('small', { class: 'meta' }, `${num(v.a.views)} في الفترة`) : null), v.pending ? [h('td', {}, h('span', { class: 'dim' }, 'لم تصل بعد')), h('td', {}, '—'), h('td', {}, '—')] : [h('td', {}, num(v.a.subs)), h('td', {}, v.a.views < MIN_VIEWS ? h('span', { class: 'dim', title: 'أقل من ١٠٠ مشاهدة' }, 'عيّنة صغيرة') : dec(v.a.rate)), h('td', {}, pct(v.a.pct))], h('td', {}, num(v.likes)),
        h('td', {}, h('button', { class: 'ghost', onclick: () => edit(v), 'aria-label': `تعديل ${v.title}` }, 'تعديل')))))))
      : h('p', { class: 'empty card' }, 'لا فيديوهات من هذا النوع بعد. ', h('a', { href: '#/upload' }, 'ارفع أول فيديو')),
    h('p', { class: 'hint' }, `المشاهدات والإعجابات من العدّاد المباشر منذ النشر. بقية الأعمدة للفترة المختارة من تحليلات يوتيوب، ${lagNote()} لا يتيح يوتيوب نسبة النقر على الصورة المصغّرة للأدوات الخارجية، فتابعها في YouTube Studio.`));
}
function dialog(title, ...kids) {
  const back = document.activeElement, d = h('dialog', { 'aria-label': title }, h('div', { class: 'dh' }, h('h2', {}, title), h('button', { class: 'ghost', onclick: () => d.close(), 'aria-label': 'إغلاق' }, '✕')), ...kids);
  d.addEventListener('close', () => { d.remove(); back?.focus?.(); }); document.body.append(d); d.showModal(); return d;
}
const confirmBox = (title, lines, yes) => new Promise((ok) => {
  let r = false; const d = dialog(title, lines.filter(Boolean).map((l) => h('p', {}, l)), h('div', { class: 'bar' }, h('button', { class: 'primary', onclick: () => { r = true; d.close(); } }, yes), h('button', { class: 'ghost', onclick: () => d.close() }, 'تراجع')));
  d.addEventListener('close', () => ok(r));
});
async function detail(v) {
  const box = h('div', { 'aria-live': 'polite' }, h('p', { class: 'empty' }, 'يقرأ بيانات الفيديو'));
  dialog(v.title, h('div', { class: 'bar' }, h('a', { class: 'btn ghost', href: 'https://www.youtube.com/watch?v=' + v.id, target: '_blank', rel: 'noopener' }, 'شاهده على يوتيوب'), h('a', { class: 'btn ghost', href: `https://studio.youtube.com/video/${v.id}/analytics`, target: '_blank', rel: 'noopener' }, 'افتح تحليلاته في Studio')), box);
  try {
    const r = await api.getVideoAnalytics(v), f = retentionFacts(r.retention, v.seconds), t = r.totals;
    put(box, r.error && h('p', { class: 'err' }, r.error.message),
      h('div', { class: 'stats' }, stat('مشاهدات منذ النشر', num(v.views)), stat('مشتركون', t.views ? num(t.subscribersGained ?? 0) : 'لم تصل بعد'), stat('متوسط ما يُشاهَد', pct(t.averageViewPercentage))),
      h('h3', {}, 'منحنى الاحتفاظ بالجمهور'),
      f ? [lineChart({ label: 'نسبة من يشاهدون كل لحظة', points: f.pts.map((p) => ({ x: dur(p.t), y: p.v, tip: 'عند ' + dur(p.t) })), fmt: (n) => Math.round(n) + '%', marks: f.drop ? [{ i: f.pts.findIndex((p) => p.t === f.drop.t) }] : [] }),
        h('p', {}, `عند ${dur(f.mark)} يبقى ${pct(f.atMark)}. `, f.drop && `أكبر هبوط بعدها عند ${dur(f.drop.t)} (الخط المتقطّع): ${pct(f.drop.d)} دفعة واحدة. راجع ما يحدث في تلك اللحظة.`), t.views < MIN_VIEWS && h('p', { class: 'warn' }, 'أقل من ١٠٠ مشاهدة، فالمنحنى متقلّب ولا يصلح للحكم.'),
        dataTable(['اللحظة', 'يشاهدون'], f.pts.map((p) => [dur(p.t), pct(p.v)]))] : h('p', { class: 'empty' }, 'لا منحنى لهذا الفيديو بعد. يظهر بعد يومين إلى ثلاثة من النشر وبعدد كافٍ من المشاهدات.'),
      h('h3', {}, 'من أين وصلوا'), bars(r.traffic.map((x) => ({ name: trafficName(x.insightTrafficSourceType), value: x.views }))));
  } catch (e) { put(box, h('p', { class: 'err' }, e.message)); }
}
async function edit(v) {
  if (!api.mode.demo && !auth.token()) { try { await auth.signIn(); } catch (e) { return toast(e.message, 'bad'); } }
  let cur; try { cur = await api.getVideo(v.id, 'snippet,status'); } catch (e) { return toast(e.message, 'bad'); }
  if (!cur) return toast('لم يعد هذا الفيديو موجودًا على القناة.', 'bad');
  const st = cur.status, was = st.publishAt && st.privacyStatus === 'private' ? 'schedule' : st.privacyStatus, live = st.privacyStatus !== 'private';
  const slot = freeSlots(v.kind, state.videos.filter((x) => x.scheduledAt).map((x) => ({ kind: x.kind, when: x.scheduledAt })))[0];
  const it = { title: cur.snippet.title, description: cur.snippet.description || '', tags: (cur.snippet.tags || []).join('، '), visibility: was, day: was === 'schedule' ? ymd(st.publishAt) : slot ? ymd(slot) : ymd(), time: was === 'schedule' ? hm(st.publishAt) : slot ? hm(slot) : '19:00' };
  const form = h('form', {}), fld = (l, c, e) => { c.id = 'e' + l; return h('div', { class: 'field' }, h('label', { for: c.id }, l), c, e && h('p', { class: 'err' }, e)); };
  const draw = (e = {}) => put(form, fld('العنوان', h('input', { value: it.title, oninput: (x) => { it.title = x.target.value; } }), e.title), fld('الوصف', h('textarea', { rows: 8, value: it.description, oninput: (x) => { it.description = x.target.value; } }), e.description), fld('الوسوم', h('input', { value: it.tags, oninput: (x) => { it.tags = x.target.value; } }), e.tags),
    h('div', { class: 'row' }, fld('الحالة', h('select', { onchange: (x) => { it.visibility = x.target.value; draw(); } }, [!live && ['schedule', 'مجدول'], ['private', 'خاص'], ['unlisted', 'غير مدرج'], ['public', 'علني']].filter(Boolean).map(([k, t]) => h('option', { value: k, selected: it.visibility === k }, t)))),
      it.visibility === 'schedule' && fld('اليوم', h('input', { type: 'date', value: it.day, onchange: (x) => { it.day = x.target.value; } }), e.when), it.visibility === 'schedule' && fld('الساعة بتوقيت الرياض', h('input', { type: 'time', value: it.time, onchange: (x) => { it.time = x.target.value; } }))),
    h('div', { class: 'bar' }, h('button', { class: 'primary' }, 'احفظ على يوتيوب')));
  draw(); const d = dialog('تعديل الفيديو', form);
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault(); const e = validate(it); if (Object.keys(e).length) return draw(e);
    if (it.visibility !== was && it.visibility !== 'schedule' && !(await confirmBox('تغيير حالة الفيديو؟', [it.visibility === 'public' ? 'سيظهر الفيديو للجمهور فور الحفظ.' : was === 'schedule' ? 'سيُلغى موعد النشر المجدول.' : 'لن يظهر الفيديو للجمهور في القناة بعد الحفظ.'], 'غيّر الحالة'))) return;
    const b = form.querySelector('.primary'); b.disabled = true; b.textContent = 'يحفظ';
    try {
      const { tagList } = up; const sched = it.visibility === 'schedule';
      await api.updateVideo(v.id, { title: it.title.trim(), description: it.description, tags: tagList(it.tags), privacy: sched ? 'private' : it.visibility, publishAt: sched ? at(it.day, it.time).toISOString() : null });
      toast('حُفظ التعديل على يوتيوب.', 'good'); d.close(); load();
    } catch (x) { toast(x.message, 'bad'); b.disabled = false; b.textContent = 'احفظ على يوتيوب'; }
  });
}

/* ---------- الجمهور ---------- */
function audience(el) {
  const a = state.analytics, b = (r, k, f) => r.map((x) => ({ name: f(x[k]), value: x.views }));
  put(el, h('div', { class: 'head' }, h('h1', {}, 'الجمهور'), rangeBar()), analyticsFail(), h('div', { class: 'two' },
    card('كيف يصلون إليك', bars(b(a.traffic, 'insightTrafficSourceType', trafficName))), card('ماذا يكتبون في البحث', bars(b(a.search, 'insightTrafficSourceDetail', String).slice(0, 12))),
    card('البلدان', bars(b(a.countries, 'country', countryName).slice(0, 10))), card('الأجهزة', bars(b(a.devices, 'deviceType', deviceName))),
    card('الأعمار', bars(a.ages.map((x) => ({ name: x.ageGroup.replace('age', '').replace('65-', '٦٥ فأكثر'), value: x.viewerPercentage })), pct))));
}

/* ---------- الجدول ---------- */
function schedule(el) {
  const now = new Date(), up2 = state.videos.filter((v) => v.scheduledAt).sort((a, b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt)), today = ymd(), last = up2.length ? ymd(up2.at(-1).scheduledAt) : today;
  const n = Math.max(14, Math.min(60, Math.round((Date.parse(last) - Date.parse(today)) / DAY) + 1));
  const rows = Array.from({ length: n }, (_, i) => { const day = addDays(today, i), items = up2.filter((v) => ymd(v.scheduledAt) === day), kind = CONFIG.slots.long.days.includes(dow(day)) ? 'long' : CONFIG.slots.short.days.includes(dow(day)) ? 'short' : null, t = kind && CONFIG.slots[kind].time;
    return h('li', {}, h('h3', {}, i === 0 ? 'اليوم، ' : i === 1 ? 'غدًا، ' : '', fmtDay(at(day, '12:00'))), h('div', {}, items.map((v) => h('button', { class: 'ev ' + v.kind, onclick: () => edit(v) }, h('time', {}, fmtTime(v.scheduledAt)), h('span', { class: 'kind ' + v.kind }, v.kind === 'short' ? 'Short' : 'حلقة'), h('b', {}, v.title))),
      kind && !items.some((v) => v.kind === kind) && at(day, t) > now && h('a', { class: 'free', href: '#/upload' }, `${kind === 'long' ? 'موعد حلقة فارغ' : 'موعد Short فارغ'}، ${fmtTime(at(day, t))}`))); });
  put(el, h('div', { class: 'head' }, h('h1', {}, 'الجدول'), h('span', { class: 'hint' }, `المواعيد ${CONFIG.tz.label}`)),
    h('p', { class: 'strip warnstrip' }, 'يظهر هنا ما رُفع إلى يوتيوب وحُدّد موعده فقط. ما جدولته في Metricool قد لا يظهر، فلا ترفعه من هنا قبل حذفه من هناك وإلا نُشر مرتين.'), h('ol', { class: 'agenda card' }, rows));
}
/* ---------- الرفع والإعدادات ---------- */
function uploadView(el) { const box = h('div', {}); put(el, h('div', { class: 'head' }, h('h1', {}, 'رفع وجدولة')), box); up.mount(box, { state, confirm: confirmBox, reload: load }); }
function settingsView(el) {
  const d = defaults(), foot = h('textarea', { id: 'sf', rows: 6, value: d.footer }), tags = h('input', { id: 'st', value: d.tags }), syn = h('input', { type: 'checkbox', checked: d.synthetic });
  put(el, h('div', { class: 'head' }, h('h1', {}, 'الإعدادات')),
    card('قيم الرفع الافتراضية', h('form', { onsubmit: (e) => { e.preventDefault(); settings.set({ upload: { footer: foot.value, tags: tags.value, synthetic: syn.checked } }); toast('حُفظت القيم في هذا المتصفح.', 'good'); } },
      h('div', { class: 'field' }, h('label', { for: 'sf' }, 'نص ثابت في كل وصف'), foot, h('p', { class: 'hint' }, 'مثل سطر الإفصاح عن الذكاء الاصطناعي وروابط القناة.')), h('div', { class: 'field' }, h('label', { for: 'st' }, 'وسوم ثابتة'), tags),
      h('label', { class: 'check' }, syn, h('span', {}, 'فعّل إفصاح «محتوى معدّل أو مصطنع» تلقائيًا')), h('div', { class: 'bar' }, h('button', { class: 'primary' }, 'احفظ القيم')))),
    card('الربط بحساب Google', clientForm(), !api.mode.demo && h('p', { class: 'hint' }, `تبقى من الجلسة ${num(auth.minutesLeft())} دقيقة، ثم تُجدَّد وحدها. إن لم تتجدد، فاسمح بالنوافذ المنبثقة لهذا الموقع في Chrome.`)),
    card('جدول القناة والهدف', h('p', {}, `الحلقات: الاثنين والخميس ${CONFIG.slots.long.time}. الـ Shorts: بقية الأيام ${CONFIG.slots.short.time}. ${CONFIG.tz.label}.`), h('p', {}, `الهدف ${num(CONFIG.goal.subscribers)} مشترك حتى ${fmtDate(CONFIG.goal.deadline)}. تُعدَّل هذه القيم من الملف js/config.js.`)));
}
addEventListener('hashchange', () => { render(); scrollTo(0, 0); });
if (auth.token()) load(); else { render(); if (auth.clientId()) auth.loadGis().then(() => renew(true)).catch(() => {}); }
