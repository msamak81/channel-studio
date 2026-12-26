// بيانات مصطنعة بالكامل لتجربة الواجهة بلا حساب. لا تمثّل أرقام القناة.
import { DAY, addDays, ymd, at } from './util.js';
import { CONFIG } from './config.js';
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const today = ymd(), svg = (t, c, w) => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180"><rect width="320" height="180" fill="${c}"/><text x="160" y="104" font-size="${w || 44}" font-family="sans-serif" text-anchor="middle" fill="#F0E2C4">${t}</text></svg>`);
const vids = []; let n = 0;
function add(short, daysAgo, title, sched) {
  const sec = short ? 40 + Math.floor(rnd() * 18) : 620 + Math.floor(rnd() * 240);
  const views = sched ? 0 : Math.round((short ? 900 : 260) * (0.4 + rnd() * 1.8));
  const pub = new Date(Date.now() - daysAgo * DAY).toISOString();
  vids.push({ id: 'demo' + ++n, snippet: { title, description: 'وصف تجريبي', tags: ['تجربة'], categoryId: '1', publishedAt: pub, thumbnails: { medium: { url: svg(short ? 'Short' : 'حلقة', short ? '#8a5a12' : '#0E4D52') } } },
    contentDetails: { duration: `PT${Math.floor(sec / 60)}M${sec % 60}S` }, status: { privacyStatus: sched ? 'private' : 'public', publishAt: sched, uploadStatus: 'processed', embeddable: true, publicStatsViewable: true, license: 'youtube' },
    statistics: { viewCount: views, likeCount: Math.round(views * .05), commentCount: Math.round(views * .006) }, fileDetails: { videoStreams: [short ? { widthPixels: 1080, heightPixels: 1920 } : { widthPixels: 1920, heightPixels: 1080 }] },
    _p: short ? 62 + rnd() * 30 : 24 + rnd() * 24, _s: Math.round(views * (short ? .004 : .016)) });
}
const ar = ['١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
for (let i = 0; i < 4; i++) { add(false, 26 - i * 6, `حلقة تجريبية ${ar[i]}`); for (let j = 0; j < 2; j++) add(true, 25 - i * 6 - j, `مقطع تجريبي ${ar[i * 2 + j]}`); }
{ const d = (k, off = 1) => { let x = addDays(today, off); while (!CONFIG.slots[k].days.includes(new Date(x + 'T00:00:00Z').getUTCDay())) x = addDays(x, 1); return at(x, CONFIG.slots[k].time).toISOString(); };
  add(false, 1, 'حلقة تجريبية مجدولة', d('long')); add(true, 1, 'مقطع تجريبي مجدول', d('short')); }
const days = Array.from({ length: 400 }, (_, i) => { const k = 399 - i, live = k < 30; const v = live ? Math.round(120 + (30 - k) * 9 + rnd() * 160) : 0; return { day: addDays(today, -k), views: v, estimatedMinutesWatched: Math.round(v * 1.7), subscribersGained: live ? Math.round(v * .012 + rnd() * 2) : 0, subscribersLost: live && rnd() > .7 ? 1 : 0 }; });
const list = (rows) => { const cols = Object.keys(rows[0] || {}); return { columnHeaders: cols.map((name) => ({ name })), rows: rows.map((r) => cols.map((c) => r[c])) }; };
const stat = (v) => { const w = +v.statistics.viewCount, s = +(/M(\d+)S/.exec(v.contentDetails.duration)[1]) + 60 * /T(\d+)M/.exec(v.contentDetails.duration)[1]; return { views: w, estimatedMinutesWatched: Math.round(w * s * v._p / 6000), averageViewDuration: Math.round(s * v._p / 100), averageViewPercentage: v._p, subscribersGained: v._s, subscribersLost: 0, likes: +v.statistics.likeCount, comments: +v.statistics.commentCount, shares: Math.round(w * .008) }; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export async function demoRequest(method, url, p, body) {
  await wait(120);
  if (url === 'channels') return { items: [{ id: CONFIG.channelId, snippet: { title: 'قناة تجريبية', publishedAt: new Date(Date.now() - 30 * DAY).toISOString(), thumbnails: { default: { url: 'icon.svg' } } }, statistics: { subscriberCount: 143, viewCount: 9120 }, contentDetails: { relatedPlaylists: { uploads: 'U' } } }] };
  if (url === 'playlistItems' && method === 'GET') return { items: vids.map((v) => ({ contentDetails: { videoId: v.id } })) };
  if (url === 'playlists' && method === 'POST') return { id: 'P2' };
  if (url === 'playlists') return { items: [{ id: 'P1', snippet: { title: 'قائمة تجريبية' } }] };
  if (url === 'videos' && method === 'GET') return { items: vids.filter((v) => p.id.split(',').includes(v.id)).map((v) => structuredClone(v)) };
  if (url === 'videos' && method === 'PUT') { const v = vids.find((x) => x.id === body.id); Object.assign(v.snippet, body.snippet); v.status = { ...body.status, uploadStatus: 'processed' }; return v; }
  if (url.endsWith('/reports')) {
    const dim = p.dimensions, vf = /video==(\w+)/.exec(p.filters || '');
    if (vf) { const v = vids.find((x) => x.id === vf[1]);
      if (dim === 'elapsedVideoTimeRatio') { if (+v.statistics.viewCount === 0) return { rows: [] }; return list(Array.from({ length: 100 }, (_, i) => { const x = (i + 1) / 100; return { elapsedVideoTimeRatio: x, audienceWatchRatio: Math.max(.08, 1.05 * Math.exp(-x * 9) * .5 + (v._p / 100) * (1.15 - .55 * x) + (x > .52 ? -.05 : 0) + Math.sin(i / 4) * .006), relativeRetentionPerformance: .5 }; })); }
      if (dim) return list([{ insightTrafficSourceType: 'SHORTS', views: 300 }, { insightTrafficSourceType: 'YT_SEARCH', views: 90 }]);
      return list([stat(v)]); }
    const inR = days.filter((d) => d.day >= p.startDate && d.day <= p.endDate);
    if (dim === 'day') return list(inR);
    if (!dim) { const s = (k) => inR.reduce((a, d) => a + d[k], 0); return list([{ views: s('views'), estimatedMinutesWatched: s('estimatedMinutesWatched'), averageViewDuration: 102, averageViewPercentage: 44, subscribersGained: s('subscribersGained'), subscribersLost: s('subscribersLost'), likes: 210, comments: 31, shares: 44 }]); }
    if (dim === 'video') return list(vids.filter((v) => +v.statistics.viewCount).map((v) => ({ video: v.id, ...stat(v) })));
    if (dim === 'insightTrafficSourceType') return list([['SHORTS', 4210], ['YT_SEARCH', 1130], ['RELATED_VIDEO', 820], ['SUBSCRIBER', 610], ['EXT_URL', 340]].map(([a, b]) => ({ insightTrafficSourceType: a, views: b, estimatedMinutesWatched: b })));
    if (dim === 'insightTrafficSourceDetail') return list(['كلمة بحث تجريبية', 'قصة تجريبية', 'مثال'].map((a, i) => ({ insightTrafficSourceDetail: a, views: 210 - i * 60 })));
    if (dim === 'country') return list([['SA', 2900], ['EG', 2100], ['IQ', 760], ['MA', 540], ['JO', 300]].map(([a, b]) => ({ country: a, views: b, averageViewPercentage: 44 })));
    if (dim === 'deviceType') return list([['MOBILE', 5900], ['TV', 640], ['DESKTOP', 510], ['TABLET', 60]].map(([a, b]) => ({ deviceType: a, views: b })));
    if (dim === 'ageGroup') return list([['age18-24', 31], ['age25-34', 38], ['age35-44', 21], ['age45-54', 10]].map(([a, b]) => ({ ageGroup: a, viewerPercentage: b })));
  }
  return {};
}
export async function demoUpload(file, onProgress, ctl) {
  for (let i = 1; i <= 10; i++) { await wait(120); if (ctl.cancelled) throw Object.assign(new Error('أُوقف الرفع.'), { code: -1 }); onProgress(file.size * i / 10); }
  return { id: 'demoUp' + ++n, status: {}, demo: true };
}
