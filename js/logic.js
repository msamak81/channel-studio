// حسابات خالصة بلا DOM ولا شبكة، مغطاة باختبارات tests/.
import { CONFIG } from './config.js';
import { DAY, addDays, at, dow, ymd, num, dec, pct, dur, hm } from './util.js';

export function goalStatus(subs, daily, now = new Date(), g = CONFIG.goal) {
  const left = Math.max(0, g.subscribers - subs), daysLeft = Math.max(0, Math.ceil((Date.parse(g.deadline) - +now) / DAY));
  const last = daily.slice(-28), net = last.reduce((a, d) => a + (d.subscribersGained || 0) - (d.subscribersLost || 0), 0);
  const pace = last.length ? net / last.length : null, need = daysLeft ? left / daysLeft : null;
  return { left, daysLeft, pace, need, projected: pace == null ? null : Math.round(subs + pace * daysLeft), share: Math.min(1, subs / g.subscribers), done: !left };
}

// المواعيد الفارغة القادمة لنوع معيّن. يوم واحد لا يأخذ أكثر من فيديو من النوع نفسه.
export function freeSlots(kind, taken, count = 1, now = new Date(), cfg = CONFIG.slots) {
  const s = cfg[kind], used = new Set(taken.filter((t) => t.kind === kind).map((t) => ymd(t.when))), out = [];
  for (let i = 0, day = ymd(now); i < 120 && out.length < count; i++, day = addDays(day, 1)) {
    const when = at(day, s.time);
    if (s.days.includes(dow(day)) && !used.has(day) && when - now > 30 * 6e4) out.push(when);
  }
  return out;
}

export function joinVideos(videos, rows) {
  const by = new Map(rows.map((r) => [r.video, r]));
  return videos.map((v) => {
    const row = by.get(v.id), a = row || {};
    // pending: للفيديو مشاهدات فعلية لكن تقارير التحليلات لم تصل بعد، فلا نعرض صفرًا.
    return { ...v, pending: !row && v.views > 0, a: { views: a.views || 0, minutes: a.estimatedMinutesWatched || 0, avg: a.averageViewDuration ?? null, pct: a.averageViewPercentage ?? null,
      subs: a.subscribersGained || 0, likes: a.likes || 0, comments: a.comments || 0, shares: a.shares || 0, rate: a.views ? (a.subscribersGained || 0) / a.views * 1000 : null } };
  });
}
// آخر يوم وصلت بياناته: التقارير قد تضم أيامًا أخيرة صفرية لم تكتمل.
export const lastDataDay = (daily) => [...(daily || [])].reverse().find((r) => r.views > 0)?.day || null;
export function byFormat(joined, kind) {
  const l = joined.filter((v) => v.kind === kind && v.a.views), s = (k) => l.reduce((t, v) => t + v.a[k], 0), views = s('views');
  return { count: l.length, views, minutes: s('minutes'), subs: s('subs'), rate: views ? s('subs') / views * 1000 : null,
    pct: views ? l.reduce((t, v) => t + (v.a.pct || 0) * v.a.views, 0) / views : null };
}

// منحنى الاحتفاظ: النسبة عند الثانية ٣٠ وأكبر هبوط بعدها.
export function retentionFacts(rows, seconds) {
  if (rows.length < 5 || !seconds) return null;
  const pts = rows.map((r) => ({ t: r.elapsedVideoTimeRatio * seconds, v: r.audienceWatchRatio * 100 })).sort((a, b) => a.t - b.t);
  const near = (t) => pts.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a));
  const mark = Math.min(30, seconds / 2); let drop = null;
  for (let i = 1; i < pts.length; i++) {
    if (pts[i].t < mark || pts[i].t > seconds * 0.95) continue;
    const d = pts[i - 1].v - pts[i].v; if (d > 0 && (!drop || d > drop.d)) drop = { d, t: pts[i].t };
  }
  return { mark, atMark: near(mark).v, end: pts.at(-1).v, drop, pts };
}

export const MIN_VIEWS = 100; // أقل من ذلك لا نبني عليه حكمًا
export function insights({ channel, joined, analytics, goal, now = new Date() }) {
  const out = [], push = (level, title, text) => out.push({ level, title, text });
  if (!goal.done && goal.need != null && goal.pace != null) {
    if (goal.pace < goal.need) push('bad', 'الهدف بعيد بالوتيرة الحالية',
      `تكسب ${dec(goal.pace)} مشترك يوميًا، والهدف يحتاج ${dec(goal.need)}. إن بقي الحال كما هو تصل إلى ${num(goal.projected)} عند الموعد.`);
    else push('good', 'أنت على المسار', `تكسب ${dec(goal.pace)} مشترك يوميًا، والمطلوب ${dec(goal.need)}.`);
  }
  const L = byFormat(joined, 'long'), S = byFormat(joined, 'short');
  if (L.views >= MIN_VIEWS && S.views >= MIN_VIEWS) {
    const lw = L.rate > S.rate, a = lw ? L : S, b = lw ? S : L;
    if (a.rate > b.rate * 1.25) push('info', lw ? 'الحلقات الطويلة تحوّل أفضل' : 'الـ Shorts تحوّل أفضل',
      `${dec(a.rate)} مشترك لكل ألف مشاهدة، مقابل ${dec(b.rate)} في ${lw ? 'الـ Shorts' : 'الحلقات الطويلة'}.`);
  } else push('info', 'العيّنة صغيرة على المقارنة', `تحتاج المقارنة بين الحلقات والـ Shorts إلى ${MIN_VIEWS} مشاهدة على الأقل لكل نوع في هذه الفترة (الحلقات ${num(L.views)}، والـ Shorts ${num(S.views)}).`);
  const longs = joined.filter((v) => v.kind === 'long' && v.a.views >= MIN_VIEWS && v.a.pct != null).sort((a, b) => b.a.pct - a.a.pct);
  if (longs.length >= 2) {
    const a = longs[0], b = longs.at(-1);
    push('info', 'أفضل احتفاظ بالجمهور', `«${a.title}» يُشاهَد منها ${pct(a.a.pct)} في المتوسط، مقابل ${pct(b.a.pct)} في «${b.title}». قارن أول ٣٠ ثانية بينهما.`);
  }
  const tv = analytics.traffic.reduce((t, r) => t + r.views, 0), top = analytics.traffic[0];
  if (tv >= MIN_VIEWS && top) push('info', 'من أين يأتي المشاهدون', `${pct(top.views / tv * 100)} من المشاهدات مصدرها ${trafficName(top.insightTrafficSourceType)}.`);
  const week = joined.filter((v) => v.scheduledAt && Date.parse(v.scheduledAt) - now < 7 * DAY && Date.parse(v.scheduledAt) > now);
  const lw = week.filter((v) => v.kind === 'long').length;
  if (lw < CONFIG.longPerWeek) push('warn', 'الأسبوع القادم ناقص', `على يوتيوب ${num(lw)} من ${CONFIG.longPerWeek} حلقات طويلة مجدولة للأيام السبعة القادمة. ما هو مجدول في Metricool فقط لا يظهر هنا.`);
  return out;
}

const TRAFFIC = { SHORTS: 'موجز الـ Shorts', YT_SEARCH: 'بحث يوتيوب', RELATED_VIDEO: 'الفيديوهات المقترحة', SUBSCRIBER: 'الصفحة الرئيسية والاشتراكات', YT_CHANNEL: 'صفحات القنوات',
  EXT_URL: 'مواقع وتطبيقات خارجية', NO_LINK_OTHER: 'مباشر أو غير معروف', PLAYLIST: 'قوائم التشغيل', NOTIFICATION: 'الإشعارات', YT_OTHER_PAGE: 'صفحات يوتيوب أخرى', END_SCREEN: 'شاشات النهاية',
  ADVERTISING: 'الإعلانات', NO_LINK_EMBEDDED: 'مشغّلات مضمّنة', HASHTAGS: 'الوسوم', SOUND_PAGE: 'صفحات الأصوات', ANNOTATION: 'البطاقات', YT_PLAYLIST_PAGE: 'صفحات القوائم', VIDEO_REMIXES: 'إعادة المزج' };
export const trafficName = (k) => TRAFFIC[k] || k;
const DEV = { MOBILE: 'الجوال', DESKTOP: 'الكمبيوتر', TABLET: 'الجهاز اللوحي', TV: 'التلفاز', GAME_CONSOLE: 'جهاز ألعاب' };
export const deviceName = (k) => DEV[k] || 'غير معروف';
const rn = new Intl.DisplayNames('ar', { type: 'region' });
export const countryName = (k) => { try { return k === 'ZZ' ? 'غير معروف' : rn.of(k); } catch { return k; } };

const enc = new TextEncoder();
export const tagList = (s) => s.split(/[,،\n]/).map((t) => t.trim().replace(/^#/, '')).filter(Boolean);
// يوتيوب يحسب الفواصل، ويضيف علامتي اقتباس للوسم الذي فيه مسافة.
export const tagLength = (tags) => tags.reduce((n, t) => n + t.length + (/\s/.test(t) ? 2 : 0), 0) + Math.max(0, tags.length - 1);
export function validate(it, now = new Date()) {
  const e = {};
  if (!it.title.trim()) e.title = 'اكتب عنوانًا.';
  else if (it.title.length > 100) e.title = `العنوان ${it.title.length} حرفًا، والحد ١٠٠.`;
  else if (/[<>]/.test(it.title)) e.title = 'احذف الرمزين < و > من العنوان.';
  if (enc.encode(it.description).length > 5000) e.description = 'الوصف أطول من حدّ يوتيوب (٥٠٠٠ بايت، نحو ٢٥٠٠ حرف عربي).';
  else if (/[<>]/.test(it.description)) e.description = 'احذف الرمزين < و > من الوصف.';
  if (tagLength(tagList(it.tags)) > 500) e.tags = 'مجموع الوسوم أطول من ٥٠٠ حرف.';
  if (it.visibility === 'schedule') {
    const w = it.day && it.time ? at(it.day, it.time) : null;
    if (!w || isNaN(w)) e.when = 'اختر اليوم والساعة.';
    else if (w - now < 15 * 6e4) e.when = 'اختر موعدًا بعد ربع ساعة على الأقل من الآن.';
  }
  if (it.thumb && it.thumb.size > 50 * 1048576) e.thumb = 'الصورة أكبر من ٥٠ ميغابايت.';
  return e;
}
export function buildMeta(it) {
  const status = { privacyStatus: it.visibility === 'public' ? 'public' : 'private', selfDeclaredMadeForKids: false, containsSyntheticMedia: !!it.synthetic, embeddable: true, publicStatsViewable: true, license: 'youtube' };
  if (it.visibility === 'schedule') status.publishAt = at(it.day, it.time).toISOString();
  return { snippet: { title: it.title.trim(), description: it.description, tags: tagList(it.tags), categoryId: it.categoryId, defaultLanguage: it.language, defaultAudioLanguage: it.language }, status };
}
export { hm, dur };
// هل هذا الفيديو على القناة أصلًا؟ العنوان نفسه بلا وسوم ورموز، أو المدة نفسها مع كلمتين مشتركتين (قد يُعدَّل العنوان بعد النشر)
const words = (t) => t.replace(/#\S+/g, ' ').replace(/[\u064B-\u065F\u0670\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean);
export function findPublished(videos, titles, seconds) {
  const mine = titles.filter(Boolean).map(words).filter((w) => w.length);
  return videos.find((v) => { const w = words(v.title), close = seconds > 0 && Math.abs((v.seconds || 0) - seconds) <= 1;
    return mine.some((m) => m.join(' ') === w.join(' ') || (close && new Set(m.filter((x) => x.length > 2 && w.includes(x))).size >= 2)); }) || null;
}

// «قصص الدهاء | أبو الحكايا» و«قصص الدهاء» قائمة واحدة: اسم القناة في آخر العنوان لا يصنع قائمة جديدة.
const listName = (t, channel) => { const s = t.replace(/\s+/g, ' ').trim(), p = s.split(/\s*\|\s*/); return p.length > 1 && p.at(-1) === channel ? p.slice(0, -1).join(' | ') : s; };
export function findPlaylist(lists, title, channel) {
  const n = (t) => t.replace(/\s+/g, ' ').trim();
  return lists.find((p) => n(p.title) === n(title)) || lists.find((p) => listName(p.title, channel) === listName(title, channel));
}
