import { encode, decode } from './codec.js';
import { put, get, ALPHABET, CODE_LEN } from './relay.js';

const $ = (id) => document.getElementById(id);

/* The Arabic strings below were read and approved by Bilal on 24 Dec 2026,
   the judgement calls included: «الوسيط» for relay, «عندك رمز؟» colloquial,
   and «أنشئ رمزاً». These are the app's words now. Change one only when he
   asks for it. */
const STR = {
  en: {
    lang: 'العربية', htmlLang: 'en', dir: 'ltr',
    title: 'wasl · a code that carries the text',
    ph: 'Type or paste anything…',
    getcode: 'Get a code', getting: 'Working…',
    getlink: 'Link', copylink: 'Copy link', copycode: 'Copy', copytext: 'Copy text',
    copied: 'Copied', open: 'Open', newtext: 'New', close: 'Close',
    codehint: 'Type this on the other device. It lasts 12 hours, then it is gone.',
    havecode: 'Have a code?', incode: 'Code',
    foot: 'Nothing to install. No account. The relay never sees the text.',
    notfound: 'Nothing under that code. It may have expired, or a character is off.',
    relayfail: 'The relay did not answer. Try again.',
    relaydown: 'The relay did not answer, so this is a link instead.',
    toobig: 'Too long for a code, so this is a link instead.',
    broken: 'This link is incomplete or broken.',
    scanning: 'Scan with your phone camera',
    qr: 'QR', qrbig: 'Too long for a QR code. Use the code instead.',
    longlink: 'Long link, some apps break it',
    meta: (n) => `${n} characters`,
  },
  ar: {
    lang: 'English', htmlLang: 'ar', dir: 'rtl',
    title: 'وصل · رمز يحمل النص',
    ph: 'اكتب أو ألصق ما تريد نقله…',
    getcode: 'أنشئ رمزاً', getting: 'جاري العمل…',
    getlink: 'رابط', copylink: 'نسخ الرابط', copycode: 'نسخ', copytext: 'نسخ النص',
    copied: 'تم النسخ', open: 'افتح', newtext: 'نص جديد', close: 'إغلاق',
    codehint: 'اكتب هذا الرمز على الجهاز الآخر. يبقى 12 ساعة ثم يزول.',
    havecode: 'عندك رمز؟', incode: 'الرمز',
    foot: 'لا شيء تثبّته، ولا حساب. الوسيط لا يرى النص.',
    notfound: 'لا يوجد نص بهذا الرمز. ربما انتهت مدته أو في الرمز حرف خطأ.',
    relayfail: 'لم يستجب الوسيط. حاول مرة أخرى.',
    relaydown: 'لم يستجب الوسيط، فهذا رابط بدلاً من الرمز.',
    toobig: 'النص أطول من أن يسع في رمز، فهذا رابط بدلاً منه.',
    broken: 'هذا الرابط ناقص أو تالف.',
    scanning: 'امسح الرمز بكاميرا الهاتف',
    qr: 'رمز QR', qrbig: 'النص أطول من أن يسع في رمز QR. استخدم الرمز.',
    longlink: 'رابط طويل، قد تقطعه بعض التطبيقات',
    meta: (n) => `${n} حرفاً`,
  },
};

const QR_MAX = 2953;
const state = { lang: 'en', code: '', link: '', qr: '', note: '' };
const t = () => STR[state.lang];

/* ---------- language ---------- */

function pickLang() {
  let saved = null;
  try { saved = localStorage.getItem('wasl.lang'); } catch (e) {}
  if (saved === 'ar' || saved === 'en') return saved;
  return (navigator.language || 'en').toLowerCase().startsWith('ar') ? 'ar' : 'en';
}

function applyLang(lang) {
  state.lang = lang;
  const s = STR[lang];
  const root = document.documentElement;
  root.lang = s.htmlLang;
  root.dir = s.dir;
  document.title = s.title;
  $('text').placeholder = s.ph;
  $('getcode').textContent = s.getcode;
  $('getlink').textContent = s.getlink;
  $('copycode').textContent = s.copycode;
  $('copylink').textContent = s.copylink;
  $('copytext').textContent = s.copytext;
  $('openbtn').textContent = s.open;
  $('new').textContent = s.newtext;
  $('statusnew').textContent = s.newtext;
  $('qrclose').textContent = s.close;
  $('qr').textContent = s.qr;
  $('qrlink').textContent = s.qr;
  $('codehint').textContent = s.codehint;
  $('incodelabel').textContent = s.havecode;
  $('foot').textContent = s.foot;
  $('lang').textContent = s.lang;
  $('linkhint').textContent = state.note ? s[state.note] : '';
  $('linkhint').hidden = !state.note;
  try { localStorage.setItem('wasl.lang', lang); } catch (e) {}
  updateMeta();
}

/* ---------- helpers ---------- */

function base() {
  const u = new URL(location.href);
  u.hash = '';
  u.search = '';
  return u.href;
}

function show(which) {
  for (const id of ['write', 'read', 'status']) $(id).hidden = id !== which;
}

function status(msg) {
  $('statusmsg').textContent = msg;
  $('rawpayload').hidden = true;
  show('status');
}

function grow() {
  const el = $('text');
  el.style.height = 'auto';
  el.style.height = el.scrollHeight + 'px';
}

function updateMeta() {
  const n = $('text').value.length;
  $('meta').textContent = n ? t().meta(n) : '';
  $('getcode').disabled = !n;
  $('getlink').disabled = !n;
}

async function copyValue(value, btn, label) {
  let ok = true;
  try { await navigator.clipboard.writeText(value); } catch (e) { ok = false; }
  if (!ok) {
    const ta = document.createElement('textarea');
    ta.value = value;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch (e) {}
    ta.remove();
  }
  btn.textContent = t().copied;
  clearTimeout(btn._t);
  btn._t = setTimeout(() => { btn.textContent = label; }, 1500);
}

/* ---------- QR ---------- */

let qrReady = null;

function loadQR() {
  if (!qrReady) {
    qrReady = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'vendor/qrcode.js';
      s.onload = resolve;
      s.onerror = reject;
      document.head.appendChild(s);
    });
  }
  return qrReady;
}

async function showQR(value) {
  const slot = $('qrslot');
  slot.textContent = '';
  $('qrhint').textContent = t().scanning;
  $('qrdlg').showModal();
  if (!value || value.length > QR_MAX) {
    $('qrhint').textContent = t().qrbig;
    return;
  }
  try {
    await loadQR();
    const qr = window.qrcode(0, 'L');
    qr.addData(value, 'Byte');
    qr.make();
    slot.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
  } catch (e) {
    $('qrhint').textContent = t().qrbig;
  }
}

/* ---------- actions ---------- */

async function makeCode() {
  const text = $('text').value;
  if (!text) return;
  $('getcode').disabled = true;
  $('getcode').textContent = t().getting;
  try {
    const code = await put(text);
    state.code = code;
    state.qr = base() + '#c=' + code;
    $('code').textContent = code;
    $('codepanel').hidden = false;
    $('linkpanel').hidden = true;
    $('getcode').textContent = t().getcode;
  } catch (e) {
    // never a dead end: fall back to the link and say why in one line
    await makeLink(e && e.code === 'TOO_LONG' ? 'toobig' : 'relaydown');
    $('getcode').textContent = t().getcode;
  } finally {
    $('getcode').disabled = !$('text').value;
  }
}

async function makeLink(note) {
  const text = $('text').value;
  if (!text) return;
  const link = base() + '#' + (await encode(text));
  state.link = link;
  state.qr = link;
  state.note = note || '';
  $('link').value = link;
  $('linkhint').textContent = state.note ? t()[state.note] : '';
  $('linkhint').hidden = !state.note;
  $('linkpanel').hidden = false;
  $('codepanel').hidden = true;
}

async function openCode(raw) {
  const code = (raw || '').toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, CODE_LEN);
  if (code.length !== CODE_LEN) return;
  status(t().getting);
  try {
    const text = await get(code);
    if (text === null) { status(t().notfound); return; }
    showText(text);
  } catch (e) {
    status(t().relayfail);
  }
}

function showText(text) {
  $('payload').textContent = text;
  show('read');
  window.scrollTo(0, 0);
}

/* ---------- reading a link ---------- */

function readTarget() {
  const h = location.hash.slice(1);
  if (h.startsWith('c=')) return { code: h.slice(2) };
  if (h) return { payload: h.trim().replace(/^["'<]+/, '').replace(/[^A-Za-z0-9_-]+$/, '') };
  const q = new URLSearchParams(location.search);
  for (const k of ['c', 'code']) if (q.get(k)) return { code: q.get(k) };
  for (const k of ['p', 't', 'text']) if (q.get(k)) return { payload: q.get(k) };
  return null;
}

/* ---------- boot ---------- */

async function boot() {
  applyLang(pickLang());

  $('lang').addEventListener('click', () => applyLang(state.lang === 'ar' ? 'en' : 'ar'));
  $('text').addEventListener('input', () => {
    try { localStorage.setItem('wasl.draft', $('text').value); } catch (e) {}
    grow();
    updateMeta();
  });
  $('getcode').addEventListener('click', makeCode);
  $('getlink').addEventListener('click', makeLink);
  $('copycode').addEventListener('click', () => copyValue(state.code, $('copycode'), t().copycode));
  $('copylink').addEventListener('click', () => copyValue(state.link, $('copylink'), t().copylink));
  $('qr').addEventListener('click', () => showQR(state.qr));
  $('qrlink').addEventListener('click', () => showQR(state.qr));
  $('qrclose').addEventListener('click', () => $('qrdlg').close());
  $('copytext').addEventListener('click', () =>
    copyValue($('payload').textContent, $('copytext'), t().copytext));
  $('codeform').addEventListener('submit', (ev) => {
    ev.preventDefault();
    openCode($('incode').value);
  });
  $('incode').addEventListener('input', () => {
    $('incode').value = $('incode').value.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, CODE_LEN);
  });

  // a pasted link only changes the hash, so the page must react to that too
  window.addEventListener('hashchange', route);
  route();
}

async function route() {
  const target = readTarget();
  if (target && target.code) { openCode(target.code); return; }
  if (target && target.payload) {
    try {
      showText(await decode(target.payload));
    } catch (e) {
      $('statusmsg').textContent = t().broken;
      $('rawpayload').textContent = target.payload;
      $('rawpayload').hidden = false;
      show('status');
    }
    return;
  }

  show('write');
  try {
    const draft = localStorage.getItem('wasl.draft');
    if (draft && !$('text').value) $('text').value = draft;
  } catch (e) {}
  grow();
  updateMeta();
  $('text').focus();
}

boot();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  });
}
