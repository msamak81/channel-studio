import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseSheet, parseWhen, roleOf, bestFile, isSheet } from '../js/sheet.js';
import { findPublished } from '../js/logic.js';
import { check } from '../tools/check-sheet.mjs';
const T = fs.readFileSync(new URL('../templates/youtube_upload.template.md', import.meta.url), 'utf8');
const filled = T.replaceAll('EpNN', 'Ep99').replaceAll('_Name', '_X').replace(/\{([^}\n]*)\}/g, (_, x) => x.replace(/\W/gu, '') || 'نص');
test('القالب يُقرأ كاملًا', () => {
  const s = parseSheet(filled); assert.deepEqual(s.warnings, []);
  assert.equal(s.main.file, 'Abu_Al_Hikaya_Ep99_X_v1.mp4'); assert.equal(s.main.playlist, 'قصص الدهاء والملوك | أبو الحكايا'); assert.equal(s.main.categoryId, '1');
  assert.equal(s.main.synthetic, false); assert.equal(s.main.notify, true); assert.equal(s.main.thumb, 'Ep99_Thumb_A_text.jpg'); assert.deepEqual(s.main.when, { day: '2027-01-07', time: '19:00' });
  assert.equal(s.shorts.length, 4); assert.ok(s.shorts.every((x) => x.description && x.title)); assert.ok(s.pinned); assert.equal(s.alts.length, 1); assert.equal(s.manual.length, 2); assert.match(s.shortPinned, /رابط الحلقة/);
  assert.deepEqual(check(filled).bad, []);
});
test('الفاحص يرفض القالب غير المملوء والملف الناقص', () => {
  assert.ok(check(T).bad.some((b) => /لم تُملأ/.test(b))); assert.ok(check(filled.replace(/## 3\)[\s\S]*?---/, '')).bad.some((b) => /وسوم/.test(b)));
  assert.ok(check(filled, new Set(['short1_x.mp4'])).bad.some((b) => /Short2_X/.test(b)));
});
test('اختيار الصورة B وترقيم مختلف للأقسام', () => {
  const s = parseSheet(filled.replace('ارفع A، وأضف B', 'ارفع **B**').replace('## 8) الـ Shorts', '## 9) الـ Shorts')); assert.equal(s.main.thumb, 'Ep99_Thumb_B_text.jpg'); assert.equal(s.shorts.length, 4);
});
test('جدول بلا عمود رقم ووصف موحّد وملاحظات', () => {
  const s = parseSheet("## 9) الـ Shorts\n| الملف | العنوان | المدة |\n| --- | --- | --- |\n| `Short1_A.mp4` | أول #س | 0:54 |\n| `Short2_B.mp4` | ثانٍ | 0:40 |\nوصف موحّد\n```\nنص\n```\n⚠️ Short 2: لا تنشره قبل التحقق.");
  assert.deepEqual(s.shorts.map((x) => [x.n, x.title, x.description]), [[1, 'أول #س', 'نص'], [2, 'ثانٍ', 'نص']]); assert.equal(s.notes.length, 1);
});
test('المواعيد', () => {
  assert.deepEqual(parseWhen('الموعد: الاثنين ٤ يناير ٢٠٢٧، ٧:٣٠ مساءً'), { day: '2027-01-04', time: '19:30' }); assert.deepEqual(parseWhen('2027-01-04 17:00'), { day: '2027-01-04', time: '17:00' });
  assert.deepEqual(parseWhen('4 يناير 2027، 12 ظهرًا'), { day: '2027-01-04', time: '12:00' }); assert.equal(parseWhen('الموعد الثابت التالي 8:00 مساءً'), null);
});
test('مطابقة الملفات بالاسم وتفضيل final', () => {
  const s = parseSheet(filled); assert.equal(roleOf(s, 'a/b/short2_x.mp4').order, 2); assert.equal(roleOf(s, 'draft.mp4'), null);
  assert.equal(bestFile([{ name: 'a.mp4', path: '/draft/a.mp4', lastModified: 9 }, { name: 'a.mp4', path: '/ep/final/a.mp4', lastModified: 1 }], 'a.mp4').path, '/ep/final/a.mp4');
  assert.ok(isSheet('youtube_upload.md')); assert.ok(!isSheet('script.md'));
});
test('فيديو منشور لا يُضاف ثانية', () => {
  const live = [{ id: 'a', title: 'قطع أنفه بيده! قصة قصير والزباء', seconds: 728 }, { id: 'b', title: 'إبل تمشي ببطء… فماذا في الأكياس؟', seconds: 40 }];
  assert.equal(findPublished(live, ['إبل تمشي ببطء… فماذا في الأكياس؟ 🐪 #قصص'], 0).id, 'b'); assert.equal(findPublished(live, ['قصة قصير والزبّاء من التراث'], 729).id, 'a');
  assert.equal(findPublished(live, ['قصة قصير والزبّاء من التراث'], 300), null); assert.equal(findPublished(live, ['عنوان آخر تمامًا'], 40), null);
});
