import { CONFIG } from './config.js';
import { settings } from './util.js';

// رمز الدخول قصير العمر (ساعة). يُحفظ في هذا المتصفح ليبقى بعد إغلاق التبويب، ولا يُرسل لغير Google.
const KEY = 'studio.token', KEEP = 'studio.keep';
let tok = null;
const read = () => { try { tok = JSON.parse(localStorage.getItem(KEY)); } catch { tok = null; } };
read(); globalThis.addEventListener?.('storage', (e) => { if (e.key === KEY || e.key === null) read(); });

export const clientId = () => settings.get().clientId || CONFIG.clientId;
export const token = () => (tok && tok.exp > Date.now() + 30e3 ? tok.value : null);
export const minutesLeft = () => (tok ? Math.max(0, Math.round((tok.exp - Date.now()) / 6e4)) : 0);
export function clearToken() { tok = null; localStorage.removeItem(KEY); }
// دخل من قبل ولم يضغط «خروج»: نجدّد له بلا سؤال.
export const remembered = () => localStorage.getItem(KEEP) === '1';
export const forget = () => { clearToken(); localStorage.removeItem(KEEP); };

let gis;
export function loadGis() {
  return gis ||= new Promise((ok, bad) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.onload = ok;
    s.onerror = () => { gis = null; bad(new Error('تعذّر تحميل مكتبة تسجيل الدخول من Google. عطّل مانع الإعلانات لهذه الصفحة ثم حاول ثانية.')); };
    document.head.append(s);
  });
}
// يجب أن تُستدعى من نقرة المستخدم حتى لا تُحجب النافذة.
// أول مرة يختار الحساب، وبعدها تفتح نافذة Google وتُغلق وحدها ما دام الإذن قائمًا.
let pending = null;
export const signIn = () => pending ||= ask().finally(() => { pending = null; });
export const ensure = async () => { if (!token() && remembered()) await signIn(); };
async function ask() {
  if (!clientId()) throw new Error('أضف معرّف عميل Google في الإعدادات أولًا.');
  await loadGis();
  return new Promise((ok, bad) => {
    setTimeout(() => bad(new Error('لم تكتمل نافذة الدخول. حاول ثانية.')), 180e3);
    google.accounts.oauth2.initTokenClient({
      client_id: clientId(),
      scope: CONFIG.scopes.join(' '),
      prompt: remembered() ? '' : 'select_account',
      callback: (r) => {
        if (r.error) return bad(new Error('رفض Google الدخول: ' + (r.error_description || r.error)));
        if (!google.accounts.oauth2.hasGrantedAllScopes(r, ...CONFIG.scopes))
          return bad(new Error('لم تُمنح كل الصلاحيات. أعد الدخول وفعّل المربّعين معًا.'));
        tok = { value: r.access_token, exp: Date.now() + r.expires_in * 1000 };
        localStorage.setItem(KEY, JSON.stringify(tok)); localStorage.setItem(KEEP, '1');
        ok();
      },
      error_callback: (e) => bad(Object.assign(new Error(e.type === 'popup_failed_to_open' ? 'حجب المتصفح نافذة الدخول. اسمح بالنوافذ المنبثقة لهذه الصفحة.' : 'أُغلقت نافذة الدخول قبل أن تكتمل.'), { blocked: e.type === 'popup_failed_to_open' })),
    }).requestAccessToken();
  });
}
export async function signOut() {
  const t = tok?.value; forget();
  try { if (t) { await loadGis(); google.accounts.oauth2.revoke(t, () => {}); } } catch { /* محلي على الأقل */ }
}
