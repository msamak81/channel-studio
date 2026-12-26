import { CONFIG } from './config.js';
import { h, put, bytes, dur, ymd, hm, at, fmtDT, toast, defaults } from './util.js';
import { ensure } from './auth.js';
import * as api from './api.js';
import { freeSlots, validate, buildMeta, tagList, tagLength, findPublished, findPlaylist } from './logic.js';
import { parseSheet, isSheet, roleOf, wanted, bestFile, baseName, CATEGORIES } from './sheet.js';

export const queue = [], sheets = [];
let running = false, seq = 0, root = null, ctx = null;
export const busy = () => queue.some((i) => i.state === 'uploading' || i.state === 'finishing');
addEventListener('beforeunload', (e) => { if (busy()) e.preventDefault(); });

const taken = (items = queue) => [
  ...ctx.state.videos.filter((v) => v.scheduledAt).map((v) => ({ kind: v.kind, when: v.scheduledAt })),
  ...items.filter((i) => i.visibility === 'schedule' && i.day && i.time).map((i) => ({ kind: i.kind, when: at(i.day, i.time) })),
];
const probe = (file) => new Promise((ok) => {
  const v = document.createElement('video'), url = URL.createObjectURL(file);
  const end = (r) => { clearTimeout(t); URL.revokeObjectURL(url); ok(r); }, t = setTimeout(() => end({}), 8000);
  v.preload = 'metadata'; v.onloadedmetadata = () => end({ seconds: v.duration, w: v.videoWidth, h: v.videoHeight }); v.onerror = () => end({}); v.src = url;
});
// يقرأ ما في المجلد أو الملفات المختارة: ورقة النشر أولًا، ثم الفيديوهات التي تسمّيها، ثم الصور.
export async function addFiles(list, fromFolder = false, force = false) {
  const files = [...list], isVideo = (f) => /^video\//.test(f.type) || /\.(mp4|mov|m4v|webm|mkv)$/i.test(f.name), mds = files.filter((f) => /\.md$/i.test(f.name));
  const named = mds.filter((f) => isSheet(f.name)), live = named.filter((f) => !/(^|\/)(_old_work|build|raw)\//.test(f.path || f.webkitRelativePath || '')), use = fromFolder ? live.slice(0, 1) : mds;
  if (fromFolder && live.length > 1) { toast(`في هذا المجلد ${live.length} ملفات youtube_upload. اختر مجلد حلقة واحدة.`, 'bad'); return; }
  if (fromFolder && !use.length) { toast('لا يوجد ملف youtube_upload.md في هذا المجلد. اختر مجلد حلقة واحدة، أو أضف الفيديوهات منفردة.', 'bad'); return; }
  for (const f of use) {
    let sh; try { sh = parseSheet(await f.text()); } catch { toast(`تعذّرت قراءة «${f.name}». إن كان على Google Drive فتأكد أنه منزَّل على جهازك.`, 'bad'); continue; }
    if (!sh.main.file && !sh.shorts.length) { toast(`«${f.name}» لا يتبع قالب youtube_upload.md.`, 'bad'); continue; }
    sh.images = []; sh.live = [];
    const old = sheets.findIndex((x) => x.main.file === sh.main.file);
    if (old >= 0) { queue.forEach((q) => { if (q.sheet === sheets[old]) q.sheet = q.state === 'draft' ? null : sh; }); sh.images = sheets[old].images; sh.live = sheets[old].live; sheets[old] = sh; } else sheets.push(sh);
  }
  const imgs = files.filter((f) => /\.(jpe?g|png)$/i.test(f.name));
  for (const sh of sheets) for (const t of sh.main.thumbs) { const f = bestFile(imgs, t); if (f) sh.images = [...sh.images.filter((x) => baseName(x.name) !== t), f]; }
  // من المجلد نأخذ الملفات المذكورة في الورقة وحدها، لا المسودات ولا اللقطات الخام
  let vids = files.filter(isVideo);
  if (sheets.length) { const names = new Set(vids.map((f) => baseName(f.name).toLowerCase())); vids = [...names].map((n) => bestFile(vids, n)); }
  if (fromFolder) vids = vids.filter((f) => sheets.some((s) => roleOf(s, f.name)));
  const rank = (f) => { for (const [k, s] of sheets.entries()) { const m = roleOf(s, f.name); if (m) return k * 100 + m.order; } return 1e6; };
  for (const file of vids.sort((a, b) => rank(a) - rank(b))) {
    if (queue.some((q) => q.file.name === file.name && q.file.size === file.size && q.state !== 'done')) continue;
    const m = await probe(file), sh = sheets.find((s) => roleOf(s, file.name)), hit = sh && roleOf(sh, file.name);
    // ما هو على القناة أصلًا لا يُضاف ثانية، فيمكن رفع بقية مقاطع حلقة منشورة من مجلدها
    const pub = hit && findPublished(ctx.state.videos, hit.role === 'main' ? [hit.meta.title, ...sh.alts] : [hit.meta.title], m.seconds);
    if (hit) sh.live = sh.live.filter((x) => x.file.name !== file.name);
    if (pub && !force) { sh.live.push({ file, role: hit.role, id: pub.id, title: pub.title }); continue; }
    const kind = m.seconds && m.seconds <= 180 && m.h >= m.w ? 'short' : 'long', d = defaults();
    queue.push({ key: ++seq, file, ...m, kind, title: file.name.replace(/\.[^.]+$/, '').replace(/_/g, ' ').slice(0, 100), description: d.footer, tags: d.tags,
      categoryId: d.categoryId, language: d.language, synthetic: d.synthetic, notify: kind === 'long' && d.notify, playlist: '', thumb: null,
      visibility: 'schedule', day: '', time: '', state: 'draft', sent: 0, ctl: {}, note: '', open: false });
  }
  if (!fromFolder && !use.length && !vids.length && !imgs.length) toast('لم أجد ملف فيديو ولا ملف youtube_upload.md فيما اخترته.', 'bad');
  for (const it of [...queue].sort((a, b) => rank(a.file) - rank(b.file))) if (it.state === 'draft' && !it.sheet) applySheet(it);
  for (const it of queue) if (it.state === 'draft' && it.role === 'main' && !it.thumb) it.thumb = bestFile(it.sheet.images, it.sheet.main.thumb);
  if (!queue.some((i) => i.sheet) && queue.length) queue[0].open = queue[0].state === 'draft';
  render();
}
function place(it, from) { // أول موعد فارغ، ومقاطع الحلقة بعد الحلقة وبترتيبها
  const others = queue.filter((q) => q !== it), slot = freeSlots(it.kind, taken(others), 1, from && from > new Date() ? from : new Date())[0];
  if (slot) { it.day = ymd(slot); it.time = hm(slot); } else { it.visibility = 'private'; it.time = CONFIG.slots[it.kind].time; }
}
const whenOf = (it) => (it?.visibility === 'schedule' && it.day && it.time ? at(it.day, it.time) : null);
function applySheet(it) {
  const sh = sheets.find((s) => roleOf(s, it.file.name)), hit = sh && roleOf(sh, it.file.name);
  if (!hit) { if (!it.day) place(it); return; }
  const m = hit.meta, main = sh.main;
  Object.assign(it, { sheet: sh, role: hit.role, order: hit.order, kind: hit.role === 'main' ? 'long' : 'short', title: m.title || it.title, description: m.description, visibility: 'schedule', day: '', time: '',
    tags: main.tags, categoryId: main.categoryId || it.categoryId, language: main.language || it.language, synthetic: main.synthetic ?? it.synthetic, notify: hit.role === 'main' && (main.notify ?? it.notify), alts: hit.role === 'main' ? [m.title, ...sh.alts] : null, late: '' });
  if (hit.role === 'main') {
    if (main.playlist) it.playlist = findPlaylist(ctx.state.playlists, main.playlist, CONFIG.channelName)?.id || 'new:' + main.playlist;
    if (main.when) { const w = at(main.when.day, main.when.time || CONFIG.slots.long.time); if (w - Date.now() > 15 * 6e4) { it.day = ymd(w); it.time = hm(w); } else it.late = 'الموعد المكتوب في الملف مضى، فاقتُرح أول موعد فارغ.'; }
    if (!it.day) place(it);
  } else {
    const prev = queue.filter((q) => q !== it && q.sheet === sh && (q.role === 'main' || q.order < it.order)).map(whenOf).filter(Boolean).sort((a, b) => b - a)[0];
    place(it, prev);
  }
}
// مجلد مسحوب: نمشي فيه ونجمع الملفات المفيدة فقط
async function fromDrop(dt) {
  const roots = [...dt.items].map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
  if (!roots.some((r) => r.isDirectory)) return addFiles(dt.files);
  const out = [], walk = async (e, depth) => {
    if (e.isFile) { if (/\.(md|mp4|mov|m4v|webm|mkv|jpe?g|png)$/i.test(e.name)) await new Promise((ok) => e.file((f) => { f.path = e.fullPath; out.push(f); ok(); }, ok)); return; }
    if (depth > 4 || /^(\.|raw$|build$|_old_work$)/.test(e.name)) return;
    const rd = e.createReader(); for (;;) { const l = await new Promise((ok) => rd.readEntries(ok, () => ok([]))); if (!l.length) break; for (const x of l) await walk(x, depth + 1); }
  };
  for (const r of roots) await walk(r, 0);
  return addFiles(out, true);
}

async function runOne(it) {
  it.error = ''; it.note = '';
  try {
    if (!api.mode.demo) await ensure();
    if (!it.videoId) {
      it.state = 'uploading'; it.ctl.cancelled = false; render();
      it.session ||= await api.startSession(buildMeta(it), it.file, it.notify);
      const r = await api.sendFile(it.session, it.file, (n) => { it.sent = n; paint(it); }, it.ctl);
      it.videoId = r.id; it.sent = it.file.size;
    }
    it.state = 'finishing'; render();
    if (!api.mode.demo) await ensure().catch(() => {}); // قد تنتهي الساعة أثناء الرفع
    const left = []; // خطوة تتعثر لا توقف ما بعدها
    if (it.thumb && !it.thumbDone) {
      try {
        if (it.kind === 'short') await processed(it); // يوتيوب يتجاهل صورة الـ Short قبل اكتمال المعالجة
        await api.setThumbnail(it.videoId, it.thumb); it.thumbDone = true;
      } catch (e) { left.push('الصورة المصغّرة: ' + e.message); }
    }
    if (it.playlist && !it.playlistDone) {
      try {
        if (it.playlist.startsWith('new:')) it.playlist = await api.ensurePlaylist(it.playlist.slice(4));
        await api.addToPlaylist(it.playlist, it.videoId); it.playlistDone = true;
      } catch (e) { left.push('قائمة التشغيل: ' + e.message); }
    }
    if (left.length) throw new Error(`رُفع الفيديو إلى قناتك، وبقي: ${left.join(' ')} اضغط «استئناف» لإكمال الباقي فقط، ولا تعد الرفع.`);
    await verify(it); it.state = 'done';
  } catch (e) {
    it.state = 'error'; it.error = e.message;
    if (e.code === 404 || e.code === 410) { it.session = null; it.ctl = {}; it.dead = !it.videoId; }
  }
  render();
}
async function processed(it) {
  for (let i = 0; i < 40; i++) {
    const v = await api.getVideo(it.videoId, 'processingDetails,status');
    if (api.mode.demo || v?.processingDetails?.processingStatus === 'succeeded') return;
    it.note = 'ننتظر معالجة يوتيوب قبل إضافة الصورة المصغّرة'; paint(it);
    await new Promise((r) => setTimeout(r, 15000));
  }
  throw new Error('رُفع الفيديو، لكن المعالجة طالت فلم تُضف الصورة. اضغط «استئناف» لاحقًا.');
}
async function verify(it) {
  if (api.mode.demo) return;
  const st = (await api.getVideo(it.videoId, 'status'))?.status, want = buildMeta(it).status;
  if (!st) { it.note = 'رُفع الفيديو، ولم نستطع قراءة حالته. راجعه في YouTube Studio.'; return; }
  if (st.privacyStatus !== want.privacyStatus || (want.publishAt && Math.abs(Date.parse(st.publishAt) - Date.parse(want.publishAt)) > 6e4))
    it.note = 'انتبه: حالة الفيديو على يوتيوب تختلف عمّا طلبته. راجع موعده في YouTube Studio.';
}
const problems = (it) => {
  const e = validate(it);
  if (it.visibility === 'schedule' && !e.when) {
    const w = +at(it.day, it.time);
    if (taken().filter((t) => +new Date(t.when) === w).length > 1) e.when = 'يوجد فيديو آخر في الموعد نفسه.';
  }
  return e;
};
async function start() {
  if (running) return;
  const list = queue.filter((i) => i.state === 'draft'), bad = list.filter((i) => Object.keys(problems(i)).length);
  if (bad.length) { bad.forEach((i) => { i.open = true; i.show = true; }); render(); toast('أكمل الحقول المعلّمة قبل الرفع.', 'bad'); root.querySelector('[aria-invalid=true]')?.focus(); return; }
  const pub = list.filter((i) => i.visibility === 'public'), dup = list.filter((i) => ctx.state.videos.some((v) => v.title.trim() === i.title.trim()));
  if (pub.length || dup.length) {
    const ok = await ctx.confirm(pub.length ? 'النشر فورًا؟' : 'رفع عنوان مكرر؟', [
      pub.length && `سيظهر للجمهور فور انتهاء الرفع: ${pub.map((i) => `«${i.title}»`).join('، ')}.`,
      dup.length && `يوجد على القناة فيديو بالعنوان نفسه: ${dup.map((i) => `«${i.title}»`).join('، ')}.`], pub.length ? 'ارفع وانشر الآن' : 'ارفع مع ذلك');
    if (!ok) return;
  }
  running = true; list.forEach((i) => { i.state = 'queued'; i.open = false; }); render();
  let it; while ((it = queue.find((i) => i.state === 'queued'))) await runOne(it);
  running = false; render(); ctx.reload();
}
async function resume(it) { if (running) return; running = true; render(); await runOne(it); running = false; if (queue.some((i) => i.state === 'queued')) { let n; running = true; while ((n = queue.find((i) => i.state === 'queued'))) await runOne(n); running = false; } render(); ctx.reload(); }

const LABEL = { draft: 'مسودة', queued: 'في الانتظار', uploading: 'يُرفع', finishing: 'اللمسات الأخيرة', done: 'اكتمل', error: 'توقّف' };
function paint(it) {
  const c = root?.querySelector(`[data-key="${it.key}"]`); if (!c) return;
  const p = Math.round(it.sent / it.file.size * 100), b = c.querySelector('progress');
  if (b) { b.value = p; c.querySelector('.pp').textContent = it.state === 'finishing' ? it.note : `${p}% من ${bytes(it.file.size)}`; }
}
function field(label, err, control, hint) {
  const id = 'f' + Math.random().toString(36).slice(2); control.id = id; if (err) { control.setAttribute('aria-invalid', 'true'); control.setAttribute('aria-describedby', id + 'e'); }
  return h('div', { class: 'field' }, h('label', { for: id }, label), control, err ? h('p', { class: 'err', id: id + 'e' }, err) : hint && h('p', { class: 'hint' }, hint));
}
function alerts(it) {
  const a = [], w = whenOf(it), main = it.role === 'short' && queue.find((q) => q.sheet === it.sheet && q.role === 'main'), mw = whenOf(main);
  if (it.late) a.push(it.late);
  if (findPublished(ctx.state.videos, [it.title], it.seconds)) a.push('على القناة فيديو يشبه هذا. تأكد أنه لم يُنشر من قبل.');
  if (w && mw && w <= mw) a.push('موعد هذا المقطع قبل موعد الحلقة.');
  if (it.role === 'main' && it.sheet.main.thumb && !it.thumb) a.push(`الصورة المصغّرة «${it.sheet.main.thumb}» غير موجودة بين الملفات.`);
  if (/\(رابط|\[رابط|ضع رابط/.test(it.description)) a.push('في الوصف مكان رابط لم يُملأ.');
  return a;
}
const copyBtn = (label, text) => h('button', { class: 'ghost', onclick: async () => { try { await navigator.clipboard.writeText(text()); toast('نُسخ النص.', 'good'); } catch { toast('منع المتصفح النسخ.', 'bad'); } } }, label);
// ما لا تتيحه واجهة يوتيوب للأدوات الخارجية
function todo(it) {
  const sh = it.sheet; if (!sh) return null;
  const main = queue.find((q) => q.sheet === sh && q.role === 'main' && q.videoId), vid = main?.videoId || sh.live.find((x) => x.role === 'main')?.id, url = vid ? 'https://youtu.be/' + vid : '';
  const pin = it.role === 'main' ? sh.pinned : sh.shortPinned, rows = [];
  if (pin) rows.push(h('li', {}, 'انشر التعليق المثبّت بعد أن يصير الفيديو علنيًا، ثم ثبّته. ', copyBtn('انسخ التعليق', () => pin.replace(/\(رابط الحلقة\)/, url || '(رابط الحلقة)'))));
  if (it.role === 'short') rows.push(h('li', {}, 'اختر الحلقة الكاملة في خانة «الفيديو ذو الصلة».'));
  else { rows.push(...sh.manual.map((t) => h('li', {}, t))); if (sh.main.thumbs.length > 1) rows.push(h('li', {}, `أضف «${sh.main.thumbs.find((t) => t !== sh.main.thumb)}» في «Test & Compare».`)); }
  return h('details', { class: 'todo', open: it.role === 'main' }, h('summary', {}, 'يبقى لك في YouTube Studio'), h('ul', {}, rows));
}
function sheetPanel(sh) {
  const have = (n) => queue.some((q) => q.sheet === sh && baseName(q.file.name).toLowerCase() === n.toLowerCase()), isLive = (n) => sh.live.some((x) => baseName(x.file.name).toLowerCase() === n.toLowerCase()), miss = wanted(sh).filter((n) => !have(n) && !isLive(n));
  return h('section', { class: 'card sheet' }, h('h2', {}, sh.name || sh.main.title),
    h('p', {}, miss.length ? `وُجد ${wanted(sh).length - miss.length} من ${wanted(sh).length} ملفات. ينقص: ` : `كل الملفات موجودة (${wanted(sh).length})، والحقول معبّأة من الملف.`, miss.map((n, i) => [i ? '، ' : '', h('bdi', { dir: 'ltr' }, n)])),
    sh.live.map((x) => h('p', {}, 'على القناة أصلًا، فلم يُضف: ', h('a', { href: 'https://youtu.be/' + x.id, target: '_blank', rel: 'noopener' }, x.title), ' ', h('button', { class: 'ghost', onclick: () => addFiles([x.file], false, true) }, 'أضفه رغم ذلك'))),
    h('p', { class: 'warn' }, 'لا ترى الأداة ما جدولته في Metricool. إن كانت هذه الحلقة أو مقاطعها مجدولة هناك فاحذفها منه أولًا، وإلا نُشرت مرتين.'),
    sh.notes.map((t) => h('p', { class: 'warn' }, 'من الملف: ' + t)), sh.warnings.map((w) => h('p', { class: 'warn' }, w)));
}
function card(it) {
  const locked = it.state !== 'draft', e = it.show ? problems(it) : {}, set = (k) => (ev) => { it[k] = ev.target.value; };
  const count = h('span', { class: 'count' }, `${it.title.length}/100`);
  const body = !locked && it.open && h('div', { class: 'form' },
    it.alts?.length > 1 && field('العنوان من الملف', null, h('select', { onchange: (ev) => { it.title = ev.target.value; render(); } }, !it.alts.includes(it.title) && h('option', { value: it.title, selected: true }, 'معدّل يدويًا'), it.alts.map((t, n) => h('option', { value: t, selected: t === it.title }, (n ? 'بديل: ' : 'الموصى به: ') + t)))),
    field('العنوان', e.title, h('input', { value: it.title, dir: 'rtl', oninput: (ev) => { it.title = ev.target.value; count.textContent = `${it.title.length}/100`; } }), count),
    field('الوصف', e.description, h('textarea', { rows: 5, dir: 'rtl', value: it.description, oninput: set('description') }), 'اذكر المصدر وأن العمل بالذكاء الاصطناعي. الوصف الثابت يُضبط في الإعدادات.'),
    field('الوسوم', e.tags, h('input', { value: it.tags, oninput: set('tags') }), 'افصل بينها بفاصلة.'),
    h('div', { class: 'row' },
      field('النشر', null, h('select', { onchange: (ev) => { it.visibility = ev.target.value; render(); } }, [['schedule', 'في موعد محدّد'], ['private', 'خاص، بلا موعد'], ['public', 'علني فور الرفع']].map(([v, t]) => h('option', { value: v, selected: it.visibility === v }, t)))),
      it.visibility === 'schedule' && field('اليوم', e.when, h('input', { type: 'date', value: it.day, min: ymd(), onchange: (ev) => { it.day = ev.target.value; render(); } })),
      it.visibility === 'schedule' && field('الساعة', null, h('input', { type: 'time', value: it.time, onchange: (ev) => { it.time = ev.target.value; render(); } }), CONFIG.tz.label)),
    h('div', { class: 'row' },
      field('الصورة المصغّرة', e.thumb, h('input', { type: 'file', accept: 'image/png,image/jpeg', onchange: (ev) => { it.thumb = ev.target.files[0] || null; render(); } }), it.thumb ? `المختارة: ${it.thumb.name}` : 'اختيارية. JPG أو PNG.'),
      field('قائمة التشغيل', null, h('select', { onchange: set('playlist') }, h('option', { value: '' }, 'بلا قائمة'), it.playlist.startsWith('new:') && h('option', { value: it.playlist, selected: true }, `أنشئ قائمة علنية: ${it.playlist.slice(4)}`), ctx.state.playlists.map((p) => h('option', { value: p.id, selected: it.playlist === p.id }, p.title)))),
      field('الفئة', null, h('select', { onchange: set('categoryId') }, Object.entries(CATEGORIES).map(([k, t]) => h('option', { value: k, selected: k === it.categoryId }, t))))),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: it.synthetic, onchange: (ev) => { it.synthetic = ev.target.checked; } }), h('span', {}, 'فيه محتوى معدّل أو مصطنع يبدو واقعيًا', h('small', {}, 'الرسوم الكرتونية لا تحتاج هذا الإفصاح. ذكر الذكاء الاصطناعي في الوصف يبقى مطلوبًا.'))),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: it.notify, onchange: (ev) => { it.notify = ev.target.checked; } }), h('span', {}, 'إشعار المشتركين')),
    h('p', { class: 'fixed' }, 'يُرفع دائمًا بضبط «غير مخصّص للأطفال».'));
  return h('li', { class: 'upcard ' + it.state, 'data-key': it.key },
    h('div', { class: 'uphead' }, h('span', { class: 'kind ' + it.kind }, it.kind === 'short' ? 'Short' : 'حلقة'),
      h('div', { class: 'uptitle' }, h('b', {}, it.title || it.file.name), h('small', { class: 'meta' }, [bytes(it.file.size), it.seconds && dur(it.seconds), it.visibility === 'schedule' && it.day && it.time ? fmtDT(at(it.day, it.time)) : it.visibility === 'public' ? 'علني فورًا' : 'خاص'].filter(Boolean).map((t) => h('bdi', {}, t)))),
      h('span', { class: 'state' }, LABEL[it.state]),
      !locked && h('button', { class: 'ghost', onclick: () => { it.open = !it.open; render(); }, 'aria-expanded': String(it.open) }, it.open ? 'طيّ' : 'تعديل'),
      (it.state === 'draft' || it.state === 'done' || (it.state === 'error' && (it.dead || !it.sent))) && h('button', { class: 'ghost', onclick: () => { queue.splice(queue.indexOf(it), 1); render(); } }, 'إزالة'),
      it.state === 'uploading' && h('button', { class: 'ghost', onclick: () => { it.ctl.cancelled = true; it.ctl.abort?.(); } }, 'إيقاف'),
      it.state === 'error' && !it.dead && h('button', { onclick: () => resume(it), disabled: running }, 'استئناف'),
      it.state === 'done' && !api.mode.demo && h('a', { class: 'btn ghost', href: `https://studio.youtube.com/video/${it.videoId}/edit`, target: '_blank', rel: 'noopener' }, 'فتح في Studio')),
    ['uploading', 'finishing'].includes(it.state) && h('div', { class: 'prog' }, h('progress', { max: 100, value: Math.round(it.sent / it.file.size * 100), 'aria-label': 'تقدّم الرفع' }), h('span', { class: 'pp' }, it.note || `${Math.round(it.sent / it.file.size * 100)}% من ${bytes(it.file.size)}`)),
    it.error && h('p', { class: 'err', role: 'alert' }, it.error), it.state === 'done' && it.note && h('p', { class: 'warn' }, it.note), !locked && alerts(it).map((t) => h('p', { class: 'warn' }, t)), it.state === 'done' && todo(it), body);
}
export function render() {
  if (!root?.isConnected) return;
  const pick = h('input', { type: 'file', accept: 'video/*,.md,image/png,image/jpeg', multiple: true, class: 'sr', id: 'pick', onchange: (e) => addFiles(e.target.files) });
  const dir = h('input', { type: 'file', webkitdirectory: true, class: 'sr', id: 'pickdir', tabindex: -1, 'aria-hidden': 'true', onchange: (e) => addFiles(e.target.files, true) });
  const drop = h('div', { class: 'drop', ondragover: (e) => { e.preventDefault(); drop.classList.add('over'); }, ondragleave: () => drop.classList.remove('over'), ondrop: (e) => { e.preventDefault(); drop.classList.remove('over'); fromDrop(e.dataTransfer); } },
    h('b', {}, 'اسحب مجلد الحلقة إلى هنا'), h('span', {}, 'تُقرأ العناوين والأوصاف والإعدادات من youtube_upload.md، وتُضاف الحلقة ومقاطعها المذكورة فيه.'),
    h('div', { class: 'bar center' }, h('button', { class: 'primary', onclick: () => dir.click() }, 'اختر مجلد الحلقة'), h('button', { class: 'ghost', onclick: () => pick.click() }, 'اختر ملفات')),
    h('a', { href: 'templates/youtube_upload.template.md', download: 'youtube_upload.md' }, 'نزّل قالب الملف'));
  pick.tabIndex = -1; pick.setAttribute('aria-hidden', 'true');
  const n = queue.filter((i) => i.state === 'draft').length, live = sheets.filter((s) => !queue.some((q) => q.sheet === s) || queue.some((q) => q.sheet === s && q.state !== 'done'));
  put(root, pick, dir, drop, live.map(sheetPanel), queue.length > 0 && h('ul', { class: 'uplist' }, queue.map(card)),
    n > 0 && h('div', { class: 'bar' }, h('button', { class: 'primary', onclick: start, disabled: running }, running ? 'الرفع جارٍ' : n === 1 ? 'ارفع الفيديو' : `ارفع ${n} فيديوهات`), h('span', {}, 'راجع المواعيد أولًا. أبقِ هذا التبويب مفتوحًا حتى ينتهي الرفع، ثم يتولى يوتيوب النشر في الموعد.')));
}
export function mount(el, c) { root = el; ctx = c; render(); }
export { tagList, tagLength };
