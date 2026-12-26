// قارئ ملف youtube_upload.md. خالص بلا DOM. يعتمد أسماء الأقسام لا أرقامها، لأن الترقيم يختلف بين الحلقات.
const clean = (s) => s.replace(/\*\*/g, '').replace(/`/g, '').replace(/\[(مؤكد|مرجح|تخمين)\]/g, '').replace(/\s+/g, ' ').trim();
const bare = (s) => s.replace(/[\u064B-\u065F\u0670\u0640]/g, '').replace(/[أإآ]/g, 'ا'); // للمطابقة فقط
const latin = (s) => s.replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
export const baseName = (p) => p.split('/').pop().normalize('NFC');
export const isSheet = (name) => /youtube[_ -]?upload.*\.md$/i.test(name);

const CATS = [[/film|رسوم|افلام/i, '1'], [/entertain|ترفيه/i, '24'], [/educat|تعليم/i, '27'], [/people|اشخاص|مدونات/i, '22'], [/comedy|كوميديا/i, '23']];
export const CATEGORIES = { 1: 'أفلام ورسوم متحركة', 24: 'ترفيه', 27: 'تعليم', 22: 'أشخاص ومدوّنات', 23: 'كوميديا' };
const MONTHS = { يناير: 1, فبراير: 2, مارس: 3, ابريل: 4, مايو: 5, يونيو: 6, يوليو: 7, اغسطس: 8, سبتمبر: 9, اكتوبر: 10, نوفمبر: 11, ديسمبر: 12 };

export function parseWhen(text) {
  const t = bare(latin(text)), d = /(\d{1,2})\s+([^\s\d،,]+)\s+(20\d\d)/.exec(t), iso = /(20\d\d)-(\d\d)-(\d\d)/.exec(t);
  const p = (n) => String(n).padStart(2, '0'); let day = null, time = null;
  if (iso) day = iso[0]; else if (d && MONTHS[d[2]]) day = `${d[3]}-${p(MONTHS[d[2]])}-${p(d[1])}`;
  if (!day) return null;
  const h = /(\d{1,2})(?::(\d\d))?\s*(مساء|صباحا|ظهرا|م\b|ص\b)/.exec(t), h24 = /\b(\d{1,2}):(\d\d)\b/.exec(t);
  if (h) { let H = +h[1] % 12; if (/^(مساء|ظهرا|م)/.test(h[3])) H += 12; time = `${p(H)}:${h[2] || '00'}`; } else if (h24) time = `${p(h24[1])}:${h24[2]}`;
  return { day, time };
}

export function parseSheet(md) {
  md = md.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').normalize('NFC');
  // تقسيم على العناوين مع تجاهل ما داخل كتل ```
  const secs = [{ head: '', lines: [] }]; let fence = false;
  for (const l of md.split('\n')) {
    if (/^\s*```/.test(l)) fence = !fence;
    const m = !fence && /^##\s+(.+)/.exec(l);
    if (m) secs.push({ head: bare(m[1]), lines: [] }); else secs.at(-1).lines.push(l);
  }
  const find = (re) => secs.find((s) => s.head && re.test(s.head)), text = (s) => (s ? s.lines.join('\n') : '');
  const block = (s) => { const m = /```[^\n]*\n([\s\S]*?)\n```/.exec(text(s)); return m ? m[1].trim() : ''; };
  const intro = text(secs[0]), warnings = [];
  const out = { name: clean((/^#\s+(.+)/m.exec(intro) || [, ''])[1]), warnings, shorts: [], alts: [] };
  const line = (k) => intro.split('\n').find((l) => bare(l).trim().replace(/^[-*\s]+/, '').startsWith(k)) || '';

  // العنوان والبدائل
  const T = text(find(/^(\d+\)\s*)?العنوان/)).split('\n').map((l) => l.trim());
  const after = (i) => { const inline = clean(T[i].replace(/^.*?:\**\s*/, '')); return inline || clean(T.slice(i + 1).find(Boolean) || ''); };
  const ti = T.findIndex((l) => /الموصى به/.test(bare(l))), ai = T.findIndex((l) => /^\**(بديل|بدائل)/.test(bare(l)));
  const title = ti >= 0 ? after(ti) : '';
  if (ai >= 0) for (const l of T.slice(ai + 1)) { if (!l) { if (out.alts.length) break; continue; } const b = /^[-*]\s+(.+)/.exec(l); if (b) out.alts.push(clean(b[1])); else { if (!out.alts.length) out.alts.push(clean(l)); break; } }

  // الإعدادات: القيمة قد تحوي «|»، فنقسم عند أول فاصل فقط
  const set = {};
  for (const l of text(find(/اعدادات الرفع/)).split('\n')) { const m = /^\s*\|([^|]+)\|(.*)\|\s*$/.exec(l); if (m && !/^[\s:|-]+$/.test(l)) set[bare(clean(m[1]))] = clean(m[2]); }
  const val = (re) => { const k = Object.keys(set).find((x) => re.test(x)); return k ? set[k] : null; };
  const no = (v) => /^(لا|no|false)(?![\p{L}])/iu.test(v || ''), yes = (v) => /^(نعم|yes|true)(?![\p{L}])/iu.test(v || '');
  const cat = val(/^الفئة/), cid = cat && (CATS.find(([re]) => re.test(bare(cat))) || [])[1];
  if (cat && !cid) warnings.push(`الفئة «${cat}» غير معروفة، فاستُعملت الفئة الافتراضية.`);
  const kids = val(/^الجمهور/); if (kids && !no(kids) && !/ليس|not/.test(bare(kids))) warnings.push('الملف يقول «مخصّص للأطفال»، والأداة ترفع دائمًا «غير مخصّص للأطفال».');
  const age = val(/تقييد العمر/); if (age && !no(age)) warnings.push('تقييد العمر لا يُضبط من هنا. اضبطه في YouTube Studio.');
  const syn = val(/المعدل/), pl = val(/قائمة التشغيل/), lang = val(/اللغة|لغة/);

  const files = [...line('الملف').matchAll(/`([^`]+\.(?:mp4|mov|m4v|webm|mkv))`/gi)].map((m) => baseName(m[1]));
  const thumbs = [...new Set([...md.matchAll(/`([^`]+\.(?:jpe?g|png))`/gi)].map((m) => baseName(m[1])))];
  const pick = /ارفع\s+\**([AB])\b/.exec(text(find(/الصورة المصغرة/)));
  const letter = pick ? pick[1] : 'A';
  out.main = { file: files[0] || '', title, description: block(find(/^(\d+\)\s*)?الوصف/)), tags: block(find(/الوسوم/)).replace(/\n+/g, ' '), categoryId: cid || null,
    language: lang && /عرب|arabic/i.test(lang) ? 'ar' : null, synthetic: syn == null ? null : yes(syn), notify: (() => { const v = val(/اشعار المشتركين/); return v == null ? null : yes(v); })(),
    playlist: pl && !no(pl) ? ((/«([^»]+)»/.exec(pl) || [, pl])[1]).trim() : '', when: parseWhen(line('الموعد')),
    thumb: thumbs.find((t) => new RegExp(`[_ -]${letter}[_ .-]`, 'i').test(t)) || thumbs[0] || '', thumbs };
  out.pinned = block(find(/التعليق المثبت/));
  out.manual = text(find(/البطاقات|شاشة النهاية/)).split('\n').filter((l) => /^\s*[-*]\s/.test(l)).map((l) => clean(l.replace(/^\s*[-*]\s+/, '')));

  // الـ Shorts: الجدول ثم الأوصاف
  const S = text(find(/shorts/i)), desc = {};
  for (const m of S.matchAll(/\*\*\s*Short\s*(\d+)\s*\*\*[^\n]*\n+```[^\n]*\n([\s\S]*?)\n```/gi)) desc[+m[1]] = m[2].trim();
  const shared = Object.keys(desc).length ? '' : (/```[^\n]*\n([\s\S]*?)\n```/.exec(S) || [, ''])[1].trim(); // Ep01: وصف موحّد
  let cols = null;
  for (const l of S.split('\n')) {
    if (!/^\s*\|/.test(l) || /^[\s:|-]+$/.test(l)) continue;
    const c = l.trim().replace(/^\||\|$/g, '').split('|');
    if (!cols) { cols = c.map((x) => bare(clean(x))); continue; }
    const fi = cols.findIndex((x) => /الملف/.test(x)), hi = cols.findIndex((x) => /العنوان/.test(x)), file = fi >= 0 && c[fi] ? baseName(clean(c[fi])) : '', n = +latin(clean(c[0])) || +(/short\s*_?(\d+)/i.exec(file) || [, 0])[1] || out.shorts.length + 1;
    const t = hi === cols.length - 1 ? c.slice(hi).join('|') : c[hi];
    if (/\.\w{3,4}$/.test(file)) out.shorts.push({ n, file, title: clean(t || ''), description: desc[n] || shared });
  }
  const sp = /تعليق مثبّ?ت لكل Short[^«]*«([\s\S]*?)»\.?\s*$/m.exec(S); out.shortPinned = sp ? clean(sp[1]) : '';
  // ملاحظات كُتبت خارج كتل النسخ وتحتاج قرارًا قبل الرفع
  const loose = (t) => t.replace(/```[\s\S]*?```/g, '').split('\n').map((l) => l.trim()).filter((l) => l && !/^[|>#]/.test(l));
  out.notes = [...loose(text(find(/^(\d+\)\s*)?الوصف/))), ...loose(S)].filter((l) => /⚠|رابط حلقة|استبدال|احذف|لا تنشر/.test(l)).map(clean);
  if (!out.main.file) warnings.push('لم أجد اسم ملف الحلقة في الملف.');
  if (!title) warnings.push('لم أجد العنوان الموصى به.');
  if (!out.main.description) warnings.push('لم أجد الوصف.');
  for (const s of out.shorts) if (!s.description) warnings.push(`لا وصف للمقطع ${s.n}.`);
  return out;
}

// دور الملف في الورقة: الحلقة، أو مقطع، أو لا شيء
export function roleOf(sheet, name) {
  const b = baseName(name).toLowerCase();
  if (sheet.main.file.toLowerCase() === b) return { role: 'main', order: 0, meta: sheet.main };
  const s = sheet.shorts.find((x) => x.file.toLowerCase() === b);
  return s ? { role: 'short', order: s.n, meta: s } : null;
}
export const wanted = (sheet) => [sheet.main.file, ...sheet.shorts.map((s) => s.file)].filter(Boolean);
// حين يتكرر الاسم في المجلد نفضّل final/ ثم الأحدث
export function bestFile(files, name) {
  const n = name.toLowerCase(), l = files.filter((f) => baseName(f.name).toLowerCase() === n), path = (f) => f.path || f.webkitRelativePath || '';
  return l.sort((a, b) => /(^|\/)final\//.test(path(b)) - /(^|\/)final\//.test(path(a)) || b.lastModified - a.lastModified)[0] || null;
}
