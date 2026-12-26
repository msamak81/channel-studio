#!/usr/bin/env node
// فحص ملف youtube_upload.md قبل التسليم: node tools/check-sheet.mjs <الملف> [مجلد الحلقة]
import fs from 'node:fs';
import path from 'node:path';
import { parseSheet, wanted } from '../js/sheet.js';
import { validate, tagList } from '../js/logic.js';

export function check(md, names = null) {
  const s = parseSheet(md), bad = [...s.warnings], note = [];
  for (const [who, x] of [['الحلقة', s.main], ...s.shorts.map((x) => [`Short ${x.n}`, x])])
    for (const m of Object.values(validate({ title: x.title, description: x.description, tags: x.tags || '', visibility: 'private' }))) bad.push(`${who}: ${m}`);
  const holes = md.match(/\{[^}\n]*\}/g); if (holes || /EpNN|_Name\b/.test(md)) bad.push(`مواضع لم تُملأ من القالب: ${[...new Set(holes || ['EpNN'])].slice(0, 6).join(' ')}`);
  if (s.shorts.length !== 4) bad.push(`عدد الـ Shorts ${s.shorts.length}، والمطلوب 4.`);
  if (!tagList(s.main.tags).length) bad.push('لا وسوم للحلقة.');
  if (!s.main.categoryId) bad.push('الفئة ناقصة.'); if (!s.main.playlist) bad.push('قائمة التشغيل ناقصة.');
  if (s.main.synthetic == null) bad.push('خانة المحتوى المعدَّل ناقصة.'); if (!s.main.thumb) bad.push('أسماء الصور المصغّرة ناقصة.');
  if (!s.pinned) bad.push('التعليق المثبّت ناقص.'); if (!s.alts.length) bad.push('العنوان البديل ناقص.');
  if (!/المصدر/.test(s.main.description)) bad.push('الوصف لا يذكر المصدر.'); if (!/الذكاء الاصطناعي/.test(s.main.description)) bad.push('الوصف لا يفصح عن الذكاء الاصطناعي.');
  if (!s.main.when) note.push('لا موعد في الملف. ستقترح الأداة أول موعد فارغ.');
  if (names) for (const n of [...wanted(s), ...s.main.thumbs]) if (!names.has(n.toLowerCase())) bad.push(`الملف ${n} غير موجود في المجلد.`);
  return { sheet: s, bad, note };
}
if (process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]))) {
  const [file, dir] = process.argv.slice(2);
  if (!file) { console.error('الاستعمال: node tools/check-sheet.mjs <youtube_upload.md> [مجلد الحلقة]'); process.exit(2); }
  const names = dir && new Set(fs.readdirSync(dir, { recursive: true }).map((f) => path.basename(String(f)).normalize('NFC').toLowerCase()));
  const { sheet: s, bad, note } = check(fs.readFileSync(file, 'utf8'), names || null);
  console.log(`${s.name}\nالعنوان: ${s.main.title}\nالموعد: ${s.main.when ? `${s.main.when.day} ${s.main.when.time}` : '—'} | الصورة: ${s.main.thumb} | القائمة: ${s.main.playlist}`);
  s.shorts.forEach((x) => console.log(`Short ${x.n}: ${x.file} | ${x.title}`));
  note.forEach((t) => console.log('ملاحظة: ' + t)); bad.forEach((t) => console.log('خطأ: ' + t));
  console.log(bad.length ? `غير جاهز: ${bad.length} أخطاء` : 'جاهز للرفع'); process.exit(bad.length ? 1 : 0);
}
