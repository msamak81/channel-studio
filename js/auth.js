import { CONFIG } from './config.js';
import { settings } from './util.js';

// رمز الدخول قصير العمر (ساعة) ويُحفظ في هذا التبويب فقط، ولا يُرسل لغير Google.
const KEY = 'studio.token';
let tok = null;
try { tok = JSON.parse(sessionStorage.getItem(KEY)); } catch { /* تجاهل */ }

export const clientId = () => settings.get().clientId || CONFIG.clientId;
export const token = () => (tok && tok.exp > Date.now() + 30e3 ? tok.value : null);
export const minutesLeft = () => (tok ? Math.max(0, Math.round((tok.exp - Date.now()) / 6e4)) : 0);
export function clearToken() { tok = null; sessionStorage.removeItem(KEY); }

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
export async function signIn() {
  if (!clientId()) throw new Error('أضف معرّف عميل Google في الإعدادات أولًا.');
  await loadGis();
  return new Promise((ok, bad) => {
    google.accounts.oauth2.initTokenClient({
      client_id: clientId(),
      scope: CONFIG.scopes.join(' '),
      callback: (r) => {
        if (r.error) return bad(new Error('رفض Google الدخول: ' + (r.error_description || r.error)));
        if (!google.accounts.oauth2.hasGrantedAllScopes(r, ...CONFIG.scopes))
          return bad(new Error('لم تُمنح كل الصلاحيات. أعد الدخول وفعّل المربّعين معًا.'));
        tok = { value: r.access_token, exp: Date.now() + r.expires_in * 1000 };
        sessionStorage.setItem(KEY, JSON.stringify(tok));
        ok();
      },
      error_callback: (e) => bad(new Error(e.type === 'popup_failed_to_open' ? 'حجب المتصفح نافذة الدخول. اسمح بالنوافذ المنبثقة لهذه الصفحة.' : 'أُغلقت نافذة الدخول قبل أن تكتمل.')),
    }).requestAccessToken();
  });
}
export async function signOut() {
  const t = tok?.value; clearToken();
  try { if (t) { await loadGis(); google.accounts.oauth2.revoke(t, () => {}); } } catch { /* محلي على الأقل */ }
}
