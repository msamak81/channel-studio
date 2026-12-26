import { CONFIG } from './config.js';
import { h, put, bytes, dur, ymd, hm, at, fmtDT, toast, defaults } from './util.js';
import * as api from './api.js';
import { freeSlots, validate, buildMeta, tagList, tagLength } from './logic.js';

export const queue = [];
let running = false, seq = 0, root = null, ctx = null;
export const busy = () => queue.some((i) => i.state === 'uploading' || i.state === 'finishing');
addEventListener('beforeunload', (e) => { if (busy()) e.preventDefault(); });

const taken = () => [
  ...ctx.state.videos.filter((v) => v.scheduledAt).map((v) => ({ kind: v.kind, when: v.scheduledAt })),
  ...queue.filter((i) => i.visibility === 'schedule' && i.day && i.time).map((i) => ({ kind: i.kind, when: at(i.day, i.time) })),
];
const probe = (file) => new Promise((ok) => {
  const v = document.createElement('video'), url = URL.createObjectURL(file);
  const end = (r) => { clearTimeout(t); URL.revokeObjectURL(url); ok(r); }, t = setTimeout(() => end({}), 8000);
  v.preload = 'metadata'; v.onloadedmetadata = () => end({ seconds: v.duration, w: v.videoWidth, h: v.videoHeight }); v.onerror = () => end({}); v.src = url;
});
export async function addFiles(files) {
  for (const file of files) {
    if (!/^video\//.test(file.type) && !/\.(mp4|mov|m4v|webm|mkv)$/i.test(file.name)) { toast(`«${file.name}» ليس ملف فيديو.`, 'bad'); continue; }
    if (queue.some((q) => q.file.name === file.name && q.file.size === file.size && q.state !== 'done')) { toast(`«${file.name}» موجود في القائمة.`); continue; }
    const m = await probe(file), kind = m.seconds && m.seconds <= 180 && m.h >= m.w ? 'short' : 'long', d = defaults();
    const slot = freeSlots(kind, taken())[0];
    queue.push({ key: ++seq, file, ...m, kind, title: file.name.replace(/\.[^.]+$/, '').replace(/_/g, ' ').slice(0, 100), description: d.footer, tags: d.tags,
      categoryId: d.categoryId, language: d.language, synthetic: d.synthetic, notify: kind === 'long' && d.notify, playlist: '', thumb: null,
      visibility: slot ? 'schedule' : 'private', day: slot ? ymd(slot) : '', time: slot ? hm(slot) : CONFIG.slots[kind].time, state: 'draft', sent: 0, ctl: {}, note: '', open: !queue.some((i) => i.state === 'draft') });
  }
  render();
}

async function runOne(it) {
  it.error = ''; it.note = '';
  try {
    if (!it.videoId) {
      it.state = 'uploading'; it.ctl.cancelled = false; render();
      it.session ||= await api.startSession(buildMeta(it), it.file, it.notify);
      const r = await api.sendFile(it.session, it.file, (n) => { it.sent = n; paint(it); }, it.ctl);
      it.videoId = r.id; it.sent = it.file.size;
    }
    it.state = 'finishing'; render();
    if (it.playlist && !it.playlistDone) { await api.addToPlaylist(it.playlist, it.videoId); it.playlistDone = true; }
    if (it.thumb && !it.thumbDone) {
      if (it.kind === 'short') await processed(it); // يوتيوب يتجاهل صورة الـ Short قبل اكتمال المعالجة
      await api.setThumbnail(it.videoId, it.thumb); it.thumbDone = true;
    }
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
function card(it) {
  const locked = it.state !== 'draft', e = it.show ? problems(it) : {}, set = (k) => (ev) => { it[k] = ev.target.value; };
  const count = h('span', { class: 'count' }, `${it.title.length}/100`);
  const body = !locked && it.open && h('div', { class: 'form' },
    field('العنوان', e.title, h('input', { value: it.title, dir: 'rtl', oninput: (ev) => { it.title = ev.target.value; count.textContent = `${it.title.length}/100`; } }), count),
    field('الوصف', e.description, h('textarea', { rows: 5, dir: 'rtl', value: it.description, oninput: set('description') }), 'اذكر المصدر وأن العمل بالذكاء الاصطناعي. الوصف الثابت يُضبط في الإعدادات.'),
    field('الوسوم', e.tags, h('input', { value: it.tags, oninput: set('tags') }), 'افصل بينها بفاصلة.'),
    h('div', { class: 'row' },
      field('النشر', null, h('select', { onchange: (ev) => { it.visibility = ev.target.value; render(); } }, [['schedule', 'في موعد محدّد'], ['private', 'خاص، بلا موعد'], ['public', 'علني فور الرفع']].map(([v, t]) => h('option', { value: v, selected: it.visibility === v }, t)))),
      it.visibility === 'schedule' && field('اليوم', e.when, h('input', { type: 'date', value: it.day, min: ymd(), onchange: (ev) => { it.day = ev.target.value; render(); } })),
      it.visibility === 'schedule' && field('الساعة', null, h('input', { type: 'time', value: it.time, onchange: (ev) => { it.time = ev.target.value; render(); } }), CONFIG.tz.label)),
    h('div', { class: 'row' },
      field('الصورة المصغّرة', e.thumb, h('input', { type: 'file', accept: 'image/png,image/jpeg', onchange: (ev) => { it.thumb = ev.target.files[0] || null; render(); } }), it.thumb ? `المختارة: ${it.thumb.name}` : 'اختيارية. JPG أو PNG.'),
      field('قائمة التشغيل', null, h('select', { onchange: set('playlist') }, h('option', { value: '' }, 'بلا قائمة'), ctx.state.playlists.map((p) => h('option', { value: p.id, selected: it.playlist === p.id }, p.title))))),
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
    it.error && h('p', { class: 'err', role: 'alert' }, it.error), it.state === 'done' && it.note && h('p', { class: 'warn' }, it.note), body);
}
export function render() {
  if (!root?.isConnected) return;
  const pick = h('input', { type: 'file', accept: 'video/*', multiple: true, class: 'sr', id: 'pick', onchange: (e) => addFiles([...e.target.files]) });
  const drop = h('label', { class: 'drop', for: 'pick', ondragover: (e) => { e.preventDefault(); drop.classList.add('over'); }, ondragleave: () => drop.classList.remove('over'), ondrop: (e) => { e.preventDefault(); drop.classList.remove('over'); addFiles([...e.dataTransfer.files]); } },
    h('b', {}, 'اسحب الحلقة ومقاطعها الأربعة إلى هنا'), h('span', {}, 'أو اضغط لاختيار الملفات. يُقترح لكل ملف أول موعد فارغ حسب جدول القناة.'));
  const n = queue.filter((i) => i.state === 'draft').length;
  put(root, pick, drop, queue.length > 0 && h('ul', { class: 'uplist' }, queue.map(card)),
    n > 0 && h('div', { class: 'bar' }, h('button', { class: 'primary', onclick: start, disabled: running }, running ? 'الرفع جارٍ' : n === 1 ? 'ارفع الفيديو' : `ارفع ${n} فيديوهات`), h('span', {}, 'أبقِ هذا التبويب مفتوحًا حتى ينتهي الرفع. بعدها يتولى يوتيوب النشر في الموعد.')));
}
export function mount(el, c) { root = el; ctx = c; render(); }
export { tagList, tagLength };
