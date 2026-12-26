import test from 'node:test';
import assert from 'node:assert/strict';
import { goalStatus, freeSlots, retentionFacts, validate, buildMeta, tagLength, joinVideos, lastDataDay, byFormat } from '../js/logic.js';
import { at, isoDur, ymd } from '../js/util.js';
import { mergeUpdate, normVideo, sendFile } from '../js/api.js';

const NOW = new Date('2026-12-26T12:00:00Z'); // السبت ٣ عصرًا في الرياض
test('الموعد بتوقيت الرياض', () => { assert.equal(at('2026-12-28', '19:00').toISOString(), '2026-12-28T16:00:00.000Z'); assert.equal(ymd('2026-12-28T21:30:00Z'), '2026-12-29'); });
test('المواعيد الفارغة تتجاوز المحجوز', () => {
  const got = freeSlots('long', [{ kind: 'long', when: '2026-12-28T16:00:00Z' }], 2, NOW).map((d) => d.toISOString());
  assert.deepEqual(got, ['2026-12-31T16:00:00.000Z', '2027-01-04T16:00:00.000Z']);
  assert.equal(freeSlots('short', [], 1, NOW)[0].toISOString(), '2026-12-26T14:00:00.000Z');
});
test('الهدف: المطلوب يوميًا والتوقّع', () => {
  const g = goalStatus(100, Array(28).fill({ subscribersGained: 3, subscribersLost: 1 }), NOW, { subscribers: 3000, deadline: '2027-03-15' });
  assert.equal(g.left, 2900); assert.equal(g.daysLeft, 79); assert.equal(g.pace, 2); assert.equal(g.projected, 258);
});
const item = { title: 'عنوان', description: '', tags: 'أ، ب ج', visibility: 'schedule', day: '2026-12-28', time: '19:00', categoryId: '1', language: 'ar' };
test('التحقق من الحقول', () => {
  assert.deepEqual(validate(item, NOW), {});
  assert.ok(validate({ ...item, title: ' ' }, NOW).title); assert.ok(validate({ ...item, title: 'ا'.repeat(101) }, NOW).title);
  assert.ok(validate({ ...item, day: '2026-12-26', time: '15:10' }, NOW).when); assert.ok(validate({ ...item, description: 'ا'.repeat(2501) }, NOW).description);
  assert.equal(tagLength(['أ', 'ب ج']), 7);
});
test('المجدول يُرفع خاصًا بموعد وغير مخصّص للأطفال', () => {
  const m = buildMeta(item); assert.equal(m.status.privacyStatus, 'private'); assert.equal(m.status.publishAt, '2026-12-28T16:00:00.000Z'); assert.equal(m.status.selfDeclaredMadeForKids, false);
  assert.equal(buildMeta({ ...item, visibility: 'public' }).status.publishAt, undefined);
});
const cur = { id: 'x', snippet: { title: 'ق', description: 'و', tags: ['ا'], categoryId: '1', defaultLanguage: 'ar', defaultAudioLanguage: 'ar' }, status: { privacyStatus: 'private', publishAt: '2027-01-04T16:00:00Z', embeddable: true, publicStatsViewable: true, license: 'youtube' } };
test('التعديل لا يمسح الحقول الأخرى ولا الموعد', () => {
  const u = mergeUpdate(cur, { title: 'جديد' });
  assert.equal(u.snippet.description, 'و'); assert.deepEqual(u.snippet.tags, ['ا']); assert.equal(u.snippet.defaultAudioLanguage, 'ar');
  assert.equal(u.status.publishAt, '2027-01-04T16:00:00Z'); assert.equal(u.status.embeddable, true); assert.equal(u.status.publicStatsViewable, true);
  assert.equal(mergeUpdate(cur, { privacy: 'private', publishAt: null }).status.publishAt, undefined);
  assert.equal(mergeUpdate(cur, { privacy: 'public', publishAt: null }).status.publishAt, undefined);
});
test('تمييز الـ Short', () => {
  const v = (d, w, h) => normVideo({ id: 'a', snippet: { title: '' }, contentDetails: { duration: d }, status: {}, fileDetails: w ? { videoStreams: [{ widthPixels: w, heightPixels: h }] } : undefined }).kind;
  assert.equal(v('PT50S', 1080, 1920), 'short'); assert.equal(v('PT50S', 1920, 1080), 'long'); assert.equal(v('PT12M3S', 1080, 1920), 'long'); assert.equal(v('PT58S'), 'short'); assert.equal(isoDur('PT1H2M3S'), 3723);
});
test('الـ Short لا يُصنَّف حلقة أثناء المعالجة', () => {
  const v = (publishAt, w, h) => normVideo({ id: 'a', snippet: { title: '' }, contentDetails: { duration: 'P0D' }, status: { privacyStatus: 'private', publishAt }, fileDetails: w ? { videoStreams: [{ widthPixels: w, heightPixels: h }] } : undefined });
  assert.equal(v('2027-01-06T14:00:00Z').kind, 'short'); assert.equal(v('2026-12-31T16:00:00Z').kind, 'long'); assert.equal(v(undefined).kind, 'long');
  assert.equal(v('2026-12-31T16:00:00Z', 1080, 1920).kind, 'short'); assert.equal(v('2027-01-06T14:00:00Z', 1920, 1080).kind, 'long'); assert.equal(v(undefined).processing, true);
});
test('أكبر هبوط في منحنى الاحتفاظ', () => {
  const rows = Array.from({ length: 100 }, (_, i) => ({ elapsedVideoTimeRatio: (i + 1) / 100, audienceWatchRatio: i < 50 ? .6 : .4 }));
  const f = retentionFacts(rows, 600); assert.equal(Math.round(f.drop.d), 20); assert.equal(Math.round(f.drop.t), 306); assert.equal(retentionFacts([], 600), null);
});
test('معدل التحويل لكل نوع', () => {
  const j = joinVideos([{ id: 'a', kind: 'long' }, { id: 'b', kind: 'short' }], [{ video: 'a', views: 200, subscribersGained: 4, averageViewPercentage: 40 }]);
  assert.equal(byFormat(j, 'long').rate, 20); assert.equal(byFormat(j, 'short').rate, null);
});
test('الرفع يستأنف من حيث وصل بعد انقطاع، في الجلسة نفسها', async () => {
  const log = [], script = [() => 'net', () => [308, 'bytes=0-3'], () => [200]];
  globalThis.XMLHttpRequest = class { upload = {}; hd = {}; open(m, u) { this.u = u; } setRequestHeader(k, v) { this.hd[k] = v; } getResponseHeader() { return this.r; }
    send(b) { log.push([this.u, this.hd['Content-Range'], b?.size]); const r = script.shift()(); queueMicrotask(() => { if (r === 'net') return this.onerror(); [this.status, this.r] = r; this.responseText = '{"id":"vid"}'; this.onload(); }); } };
  const r = await sendFile('S', new Blob(['0123456789']), () => {}, {});
  assert.equal(r.id, 'vid'); assert.deepEqual(log, [['S', undefined, 10], ['S', 'bytes */10', undefined], ['S', 'bytes 4-9/10', 6]]);
});
test('فيديو لم تصل تحليلاته لا يُعرض صفرًا', () => {
  const [a, b, c] = joinVideos([{ id: 'a', views: 463 }, { id: 'b', views: 0 }, { id: 'c', views: 90 }], [{ video: 'c', views: 80 }]);
  assert.deepEqual([a.pending, b.pending, c.pending], [true, false, false]);
  assert.equal(lastDataDay([{ day: '2026-12-22', views: 3 }, { day: '2026-12-23', views: 5 }, { day: '2026-12-24', views: 0 }]), '2026-12-23');
  assert.equal(lastDataDay([]), null);
});
