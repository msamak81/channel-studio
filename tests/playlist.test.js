import test from 'node:test';
import assert from 'node:assert/strict';
import { findPlaylist } from '../js/logic.js';
const L = [{ id: 'A', title: 'قصص الدهاء والملوك' }, { id: 'B', title: 'نوادر' }];
test('اسم القناة في آخر العنوان لا يصنع قائمة جديدة', () => {
  assert.equal(findPlaylist(L, 'قصص الدهاء والملوك | أبو الحكايا', 'أبو الحكايا').id, 'A');
  assert.equal(findPlaylist([...L, { id: 'C', title: 'قصص الدهاء والملوك | أبو الحكايا' }], 'قصص الدهاء والملوك | أبو الحكايا', 'أبو الحكايا').id, 'C');
  assert.equal(findPlaylist(L, 'قصص القضاة | أبو الحكايا', 'أبو الحكايا'), undefined);
});
test('409 عند الإضافة: إعادة محاولة بلا تكرار', async () => {
  globalThis.sessionStorage = { getItem: () => JSON.stringify({ value: 't', exp: Date.now() + 36e5 }), setItem() {}, removeItem() {} };
  globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
  const { addToPlaylist } = await import('../js/api.js');
  const run = async (post, has) => { // post = ردود POST بالترتيب
    let n = 0; globalThis.fetch = async (u, o) => { const st = o.method === 'POST' ? post[n++] : 200; return { ok: st === 200, status: st, json: async () => (st !== 200 ? { error: { message: 'Requested entity already exists' } } : o.method === 'POST' ? { id: 'new' } : { items: has ? [{ id: 'old' }] : [] }) }; };
    const r = await addToPlaylist('P', 'V', 1).catch((e) => e); return [r.id || r.code, n];
  };
  assert.deepEqual(await run([409, 200], false), ['new', 2]);
  assert.deepEqual(await run([409], true), ['old', 1]);
  assert.deepEqual(await run([409, 409, 409, 409, 409], false), [409, 5]);
  assert.deepEqual(await run([403], false), [403, 1]);
});
