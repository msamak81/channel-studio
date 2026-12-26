// إعدادات القناة. لا أسرار هنا: معرّف عميل OAuth للويب علني بطبيعته.
export const CONFIG = {
  clientId: '',                              // ‏…apps.googleusercontent.com
  channelId: 'UC00piEmeXCtbn5HIXLSwVfw',      // يُرفض أي حساب لقناة أخرى
  channelName: 'أبو الحكايا',
  goal: { subscribers: 3000, start: '2026-12-14', deadline: '2027-03-15' },
  longPerWeek: 2,
  // كل المواعيد بتوقيت الرياض (UTC+3 بلا توقيت صيفي). 0 = الأحد
  tz: { name: 'Asia/Riyadh', offset: '+03:00', label: 'بتوقيت الرياض' },
  slots: {
    long: { days: [1, 4], time: '19:00' },
    short: { days: [6, 0, 2, 3, 5], time: '17:00' },
  },
  uploadDefaults: { categoryId: '1', language: 'ar', tags: '', footer: '', synthetic: false, notify: true },
  scopes: [
    'https://www.googleapis.com/auth/youtube',
    'https://www.googleapis.com/auth/yt-analytics.readonly',
  ],
};
