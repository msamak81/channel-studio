import { token, clearToken } from './auth.js';
import { demoRequest, demoUpload } from './demo.js';
import { isoDur, addDays, ymd, dow, hm } from './util.js';
import { CONFIG } from './config.js';
import { findPlaylist } from './logic.js';

export const mode = { demo: false };
const YT = 'https://www.googleapis.com/youtube/v3/';
const YA = 'https://youtubeanalytics.googleapis.com/v2/reports';

export class ApiError extends Error { constructor(m, code, reason) { super(m); this.code = code; this.reason = reason; } }
const REASONS = {
  quotaExceeded: 'نفدت حصة اليوم من واجهة يوتيوب. تتجدد منتصف الليل بتوقيت المحيط الهادئ.',
  uploadLimitExceeded: 'بلغت القناة حدّ الرفع اليومي في يوتيوب. حاول غدًا.',
  accessNotConfigured: 'الواجهة غير مفعّلة في مشروع Google Cloud. فعّل YouTube Data API v3 وYouTube Analytics API.',
  SERVICE_DISABLED: 'الواجهة غير مفعّلة في مشروع Google Cloud. فعّل YouTube Data API v3 وYouTube Analytics API.',
  youtubeSignupRequired: 'هذا الحساب بلا قناة يوتيوب. اختر حساب القناة عند الدخول.',
  invalidPublishAt: 'موعد النشر غير صالح.',
  invalidTags: 'الوسوم غير صالحة أو أطول من المسموح.',
  invalidTitle: 'العنوان غير صالح.', invalidDescription: 'الوصف غير صالح.',
};
export function toError(status, body) {
  const e = body?.error || {}, reason = e.errors?.[0]?.reason || e.details?.find((d) => d.reason)?.reason || e.status;
  if (status === 401) return new ApiError('انتهت جلسة Google. سجّل الدخول من جديد.', 401, reason);
  return new ApiError(REASONS[reason] || `خطأ من يوتيوب (${status}): ${e.message || 'بلا تفاصيل'}`, status, reason);
}
function auth() {
  const t = token();
  if (!t) throw new ApiError('انتهت جلسة Google. سجّل الدخول من جديد.', 401);
  return { Authorization: 'Bearer ' + t };
}
async function request(method, url, params = {}, body, type) {
  if (mode.demo) return demoRequest(method, url, params, body);
  const u = new URL(url.startsWith('http') ? url : YT + url);
  for (const [k, v] of Object.entries(params)) if (v != null) u.searchParams.set(k, v);
  const raw = body instanceof Blob;
  const r = await fetch(u, {
    method, headers: { ...auth(), ...(body ? { 'Content-Type': raw ? type : 'application/json' } : {}) },
    body: body ? (raw ? body : JSON.stringify(body)) : undefined,
  }).catch(() => { throw new ApiError('تعذّر الاتصال بيوتيوب. تحقق من الشبكة.', 0); });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) { if (r.status === 401) clearToken(); throw toError(r.status, data); }
  return data;
}

export async function getChannel() {
  const r = await request('GET', 'channels', { part: 'snippet,statistics,contentDetails', mine: true });
  const c = r.items?.[0];
  if (!c) throw new ApiError(REASONS.youtubeSignupRequired, 404);
  return {
    id: c.id, title: c.snippet.title, thumb: c.snippet.thumbnails?.default?.url, publishedAt: c.snippet.publishedAt,
    subs: +c.statistics.subscriberCount, views: +c.statistics.viewCount, uploads: c.contentDetails.relatedPlaylists.uploads,
  };
}
const inShortSlot = (t) => !!t && CONFIG.slots.short.days.includes(dow(ymd(t))) && hm(t) === CONFIG.slots.short.time;
export function normVideo(v) {
  const s = isoDur(v.contentDetails?.duration), st = v.status || {}, vs = v.fileDetails?.videoStreams?.[0];
  const rot = ['clockwise', 'counterClockwise'].includes(vs?.rotation);
  const vertical = vs?.widthPixels ? (rot ? vs.widthPixels >= vs.heightPixels : vs.heightPixels >= vs.widthPixels) : null;
  const scheduledAt = st.privacyStatus === 'private' && st.publishAt ? st.publishAt : null;
  return {
    id: v.id, raw: v, title: v.snippet.title, seconds: s, processing: !s,
    thumb: v.snippet.thumbnails?.medium?.url || v.snippet.thumbnails?.default?.url,
    // Short = حتى ٣ دقائق وعمودي أو مربع. إن غابت أبعاد الملف نعتمد المدة وحدها.
    // أثناء المعالجة يعيد يوتيوب مدة صفرية، فنعتمد الأبعاد، ثم موعد الجدولة.
    kind: (s ? s <= 180 && vertical !== false : vertical ?? inShortSlot(scheduledAt)) ? 'short' : 'long',
    privacy: st.privacyStatus, upload: st.uploadStatus,
    scheduledAt,
    publishedAt: v.snippet.publishedAt,
    views: +(v.statistics?.viewCount || 0), likes: +(v.statistics?.likeCount || 0), comments: +(v.statistics?.commentCount || 0),
  };
}
export async function getVideos(uploads) {
  const ids = []; let pageToken;
  do {
    const r = await request('GET', 'playlistItems', { part: 'contentDetails', playlistId: uploads, maxResults: 50, pageToken });
    ids.push(...(r.items || []).map((i) => i.contentDetails.videoId)); pageToken = r.nextPageToken;
  } while (pageToken && ids.length < 1000);
  const out = [];
  for (let i = 0; i < ids.length; i += 50) {
    const r = await request('GET', 'videos', { part: 'snippet,contentDetails,status,statistics,fileDetails', id: ids.slice(i, i + 50).join(','), maxResults: 50 });
    out.push(...r.items.map(normVideo));
  }
  return out;
}
export const getVideo = async (id, part = 'snippet,status,contentDetails,statistics,fileDetails') => (await request('GET', 'videos', { part, id })).items?.[0];

export async function report(params) {
  const r = await request('GET', YA, { ids: 'channel==MINE', ...params });
  const cols = (r.columnHeaders || []).map((c) => c.name);
  return (r.rows || []).map((row) => Object.fromEntries(row.map((v, i) => [cols[i], v])));
}
const CORE = 'views,estimatedMinutesWatched,averageViewDuration,averageViewPercentage,subscribersGained,subscribersLost,likes,comments,shares';
export async function getAnalytics(startDate, endDate, days) {
  const prevEnd = addDays(startDate, -1), prevStart = addDays(prevEnd, -(days - 1));
  const q = {
    totals: report({ startDate, endDate, metrics: CORE }),
    prev: report({ startDate: prevStart, endDate: prevEnd, metrics: CORE }),
    daily: report({ startDate, endDate, dimensions: 'day', sort: 'day', metrics: 'views,estimatedMinutesWatched,subscribersGained,subscribersLost' }),
    videos: report({ startDate, endDate, dimensions: 'video', sort: '-views', maxResults: 200, metrics: CORE }),
    traffic: report({ startDate, endDate, dimensions: 'insightTrafficSourceType', sort: '-views', metrics: 'views,estimatedMinutesWatched' }),
    search: report({ startDate, endDate, dimensions: 'insightTrafficSourceDetail', filters: 'insightTrafficSourceType==YT_SEARCH', sort: '-views', maxResults: 25, metrics: 'views' }),
    countries: report({ startDate, endDate, dimensions: 'country', sort: '-views', metrics: 'views,averageViewPercentage' }),
    devices: report({ startDate, endDate, dimensions: 'deviceType', sort: '-views', metrics: 'views' }),
    ages: report({ startDate, endDate, dimensions: 'ageGroup', metrics: 'viewerPercentage' }),
  };
  const keys = Object.keys(q), res = await Promise.allSettled(Object.values(q)), out = { errors: [] };
  res.forEach((r, i) => { if (r.status === 'fulfilled') out[keys[i]] = r.value; else { out[keys[i]] = []; out.errors.push(r.reason); } });
  if (out.errors.length === keys.length) throw out.errors[0];
  out.totals = out.totals[0] || {}; out.prev = out.prev[0] || null;
  return out;
}
export async function getVideoAnalytics(v) {
  const p = { startDate: v.publishedAt.slice(0, 10), endDate: ymd(), filters: 'video==' + v.id };
  const [ret, tot, tr] = await Promise.allSettled([
    report({ ...p, dimensions: 'elapsedVideoTimeRatio', metrics: 'audienceWatchRatio,relativeRetentionPerformance' }),
    report({ ...p, metrics: CORE }),
    report({ ...p, dimensions: 'insightTrafficSourceType', sort: '-views', metrics: 'views' }),
  ]);
  const val = (x) => (x.status === 'fulfilled' ? x.value : []);
  return { retention: val(ret), totals: val(tot)[0] || {}, traffic: val(tr), error: [ret, tot, tr].find((x) => x.status === 'rejected')?.reason };
}

// التحديث في يوتيوب يمسح كل حقل لا يُرسل، لذلك نقرأ الفيديو أولًا ثم ندمج.
export function mergeUpdate(cur, ch) {
  const s = cur.snippet, st = cur.status;
  const snippet = {
    title: ch.title ?? s.title, description: ch.description ?? s.description ?? '', tags: ch.tags ?? s.tags ?? [], categoryId: s.categoryId,
    ...(s.defaultLanguage && { defaultLanguage: s.defaultLanguage }), ...(s.defaultAudioLanguage && { defaultAudioLanguage: s.defaultAudioLanguage }),
  };
  const status = { privacyStatus: ch.privacy ?? st.privacyStatus, embeddable: st.embeddable, publicStatsViewable: st.publicStatsViewable, license: st.license };
  const when = ch.publishAt === undefined ? st.publishAt : ch.publishAt;
  if (when && status.privacyStatus === 'private') status.publishAt = when;
  return { id: cur.id, snippet, status };
}
export async function updateVideo(id, changes) {
  const cur = await getVideo(id, 'snippet,status');
  if (!cur) throw new ApiError('لم يعد هذا الفيديو موجودًا على القناة.', 404);
  return request('PUT', 'videos', { part: 'snippet,status' }, mergeUpdate(cur, changes));
}

export async function getPlaylists() {
  return ((await request('GET', 'playlists', { part: 'snippet', mine: true, maxResults: 50 })).items || []).map((p) => ({ id: p.id, title: p.snippet.title }));
}
export async function ensurePlaylist(title) {
  const hit = findPlaylist(await getPlaylists(), title, CONFIG.channelName);
  return hit ? hit.id : (await request('POST', 'playlists', { part: 'snippet,status' }, { snippet: { title, defaultLanguage: 'ar' }, status: { privacyStatus: 'public' } })).id;
}
// يوتيوب يرد 409 أحيانًا حين تكون القائمة جديدة أو الفيديو قيد المعالجة. نتأكد أن الفيديو لم يُضف، ثم نعيد المحاولة.
export async function addToPlaylist(playlistId, videoId, wait = 3000) {
  for (let i = 0; ; i++) {
    try { return await request('POST', 'playlistItems', { part: 'snippet' }, { snippet: { playlistId, resourceId: { kind: 'youtube#video', videoId } } }); }
    catch (e) {
      if (e.code !== 409) throw e;
      const has = await request('GET', 'playlistItems', { part: 'id', playlistId, videoId }).catch(() => ({}));
      if (has.items?.length) return has.items[0];
      if (i >= 4) throw new ApiError('لم يقبل يوتيوب إضافة الفيديو إلى قائمة التشغيل بعد (409).', 409, e.reason);
      await new Promise((r) => setTimeout(r, wait * 2 ** i));
    }
  }
}
export const setThumbnail = (videoId, file) =>
  request('POST', 'https://www.googleapis.com/upload/youtube/v3/thumbnails/set', { videoId, uploadType: 'media' }, file, file.type);

/* رفع قابل للاستئناف: جلسة واحدة لكل فيديو. عند الانقطاع نسأل يوتيوب كم وصله ونكمل من هناك،
   ولا ننشئ جلسة جديدة حتى لا يُرفع الفيديو مرتين. */
export async function startSession(meta, file, notify) {
  if (mode.demo) return 'demo';
  const u = new URL('https://www.googleapis.com/upload/youtube/v3/videos');
  u.search = new URLSearchParams({ uploadType: 'resumable', part: 'snippet,status', notifySubscribers: notify });
  const r = await fetch(u, {
    method: 'POST', body: JSON.stringify(meta),
    headers: { ...auth(), 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Length': file.size, 'X-Upload-Content-Type': file.type || 'video/mp4' },
  });
  if (!r.ok) throw toError(r.status, await r.json().catch(() => ({})));
  const loc = r.headers.get('Location');
  if (!loc) throw new ApiError('لم يُرجع يوتيوب رابط جلسة الرفع.', 0);
  return loc;
}
function putRange(url, file, start, onProgress, ctl) {
  return new Promise((ok, bad) => {
    const x = new XMLHttpRequest(), probe = start == null;
    x.open('PUT', url);
    if (probe) x.setRequestHeader('Content-Range', `bytes */${file.size}`);
    else { x.setRequestHeader('Content-Type', file.type || 'video/mp4'); if (start) x.setRequestHeader('Content-Range', `bytes ${start}-${file.size - 1}/${file.size}`); }
    if (!probe) x.upload.onprogress = (e) => onProgress(start + e.loaded);
    x.onload = () => ok(x);
    x.onerror = () => bad(Object.assign(new Error('network'), { retry: true }));
    x.onabort = () => bad(new ApiError('أُوقف الرفع.', -1));
    ctl.abort = () => x.abort();
    x.send(probe ? null : file.slice(start));
  });
}
export async function sendFile(url, file, onProgress, ctl) {
  if (mode.demo) return demoUpload(file, onProgress, ctl);
  let start = ctl.started ? null : 0, fails = 0; // null = اسأل عن المكان الذي توقفنا عنده
  ctl.started = true;
  for (;;) {
    if (ctl.cancelled) throw new ApiError('أُوقف الرفع.', -1);
    try {
      const x = await putRange(url, file, start, onProgress, ctl);
      if (x.status === 200 || x.status === 201) return JSON.parse(x.responseText);
      if (x.status === 308) { const m = /-(\d+)$/.exec(x.getResponseHeader('Range') || ''); const at = m ? +m[1] + 1 : 0; if (at > (ctl.best || 0)) { ctl.best = at; fails = 0; } start = at; onProgress(at); continue; }
      if (x.status < 500) { let b; try { b = JSON.parse(x.responseText); } catch { b = {}; }
        throw x.status === 404 || x.status === 410 ? new ApiError('انتهت صلاحية جلسة الرفع. تأكد في قائمة الفيديوهات أنه لم يُرفع، ثم أعد إضافته.', x.status) : toError(x.status, b); }
      throw Object.assign(new Error('server ' + x.status), { retry: true });
    } catch (e) {
      if (!e.retry) throw e;
      if (++fails > 8) throw new ApiError('انقطع الرفع مرات متتالية. اضغط «استئناف» لإكماله من حيث توقف.', 0);
      await new Promise((r) => setTimeout(r, Math.min(60e3, 1000 * 2 ** fails) + Math.random() * 1000));
      start = null;
    }
  }
}
