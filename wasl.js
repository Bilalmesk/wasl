import { encode, decode } from './codec.js';
import { put, get, ALPHABET, CODE_LEN } from './relay.js';
import { IMAGE_MAX, imageType, linkParts, putImage, getImage } from './attachments.js';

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
    send: 'Send text or an image',
    havecode: 'Have a code?', incode: 'Enter or paste code',
    codeFormat: '6 characters for text · 18 for images',
    foot: 'Nothing to install. No account. Share codes only with the intended recipient.',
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
    send: 'أرسل نصاً أو صورة',
    havecode: 'عندك رمز؟', incode: 'اكتب الرمز أو ألصقه',
    codeFormat: '٦ أحرف للنص · ١٨ حرفاً للصورة',
    foot: 'لا شيء تثبّته، ولا حساب. شارك الرمز مع المستلِم المقصود فقط.',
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

Object.assign(STR.en, {attach:'Add image', remove:'Remove image', tip:'PNG, JPEG, GIF or WebP · up to 2 MiB', download:'Download image', preparing:'Checking image…', sending:'Encrypting and sending…', receiving:'Opening image…', imageHint:'Type these 18 characters on your other device. The image expires within 3 hours.', size:'Choose one image up to 2 MiB.', type:'Choose a valid PNG, JPEG, GIF or WebP image.', captionSize:'Shorten the caption to 16 KiB or less.', quota:'The relay’s file or traffic limit was reached. Try a smaller image or try later.', imageError:'Image transfer failed. Check your connection and try again.', imageGone:'Image unavailable or expired. Ask the sender for a new code.', invalidCode:'Enter a 6-character text code or an 18-character image code.', one:'Choose just one image at a time.'});
Object.assign(STR.ar, {attach:'إضافة صورة', remove:'إزالة الصورة', tip:'PNG أو JPEG أو GIF أو WebP · حتى ٢ ميبيبايت', download:'تنزيل الصورة', preparing:'جارٍ فحص الصورة…', sending:'جارٍ التشفير والإرسال…', receiving:'جارٍ فتح الصورة…', imageHint:'اكتب هذه الأحرف الثمانية عشر على الجهاز الآخر. تنتهي صلاحية الصورة خلال ثلاث ساعات.', size:'اختر صورة واحدة لا يتجاوز حجمها ٢ ميبيبايت.', type:'اختر صورة صالحة بصيغة PNG أو JPEG أو GIF أو WebP.', captionSize:'اختصر النص المرافق إلى ١٦ كيبيبايت أو أقل.', quota:'تم بلوغ حد حجم الملفات أو الاستخدام في الوسيط. جرّب صورة أصغر أو حاول لاحقاً.', imageError:'تعذّر نقل الصورة. تحقق من الاتصال وحاول مجدداً.', imageGone:'الصورة غير متاحة أو انتهت صلاحيتها. اطلب رمزاً جديداً من المرسل.', invalidCode:'أدخل رمز النص من ستة أحرف أو رمز الصورة من ثمانية عشر حرفاً.', one:'اختر صورة واحدة في كل مرة.'});
const QR_MAX = 2953;
const state = { lang: 'en', code: '', link: '', qr: '', note: '' };
let imageExpiry=0, selected=null, previewURL='', receiveURL='', revision=0, pickVersion=0, viewVersion=0, busy=false, picking=false, notice='';
function fileNote(key=''){ notice=key; $('file-notice').hidden=!key; $('file-notice').textContent=key?t()[key]:''; }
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
  $('sendlabel').textContent = s.send;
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
  $('attach-image').textContent=s.attach; $('image-tip').textContent=s.tip;
  $('remove-image').textContent=s.remove; $('download-image').textContent=s.download;
  $('codehint').textContent=state.code.length===18?imageHint():s.codehint;
  fileNote(notice);
  $('incodelabel').textContent = s.havecode;
  $('incode').placeholder = s.incode;
  updateCodeHint($('incode').getAttribute('aria-invalid') === 'true');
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
  el.style.height = (el.scrollHeight + el.offsetHeight - el.clientHeight) + 'px';
}

function updateCodeHint(invalid) {
  $('incode').setAttribute('aria-invalid', String(invalid));
  $('incodehint').textContent = invalid ? t().invalidCode : t().codeFormat;
}

function updateMeta() {
  const n = $('text').value.length;
  $('meta').textContent = n ? t().meta(n) : '';
  $('getcode').disabled = busy || picking || (!n && !selected);
  $('getlink').disabled = $('getcode').disabled;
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

function imageHint(){return t().imageHint+(imageExpiry?' ('+new Date(imageExpiry).toLocaleTimeString(state.lang,{hour:'2-digit',minute:'2-digit'})+')':'');}
function invalidate() {
  revision++; busy=false; state.code=''; state.link=''; state.qr=''; state.note='';
  $('codepanel').hidden=true; $('linkpanel').hidden=true; $('getcode').textContent=t().getcode;
  fileNote(); updateMeta();
}
function clearImage() {
  pickVersion++; picking=false; selected=null; if(previewURL)URL.revokeObjectURL(previewURL); previewURL='';
  $('image-preview').removeAttribute('src'); $('image-file').value=''; $('image-selection').hidden=true;
  invalidate();
}
async function chooseImage(files){
  clearImage(); if(!files?.length)return;
  if(files.length!==1){fileNote('one');return;}
  const file=files[0], ticket=pickVersion; picking=true;updateMeta();fileNote('preparing');
  let url='';
  try{
    if(!file.size||file.size>IMAGE_MAX)throw Error('IMAGE_SIZE');
    const bytes=new Uint8Array(await file.arrayBuffer()); const type=imageType(bytes);
    url=URL.createObjectURL(new Blob([bytes],{type})); const probe=new Image();probe.src=url;await probe.decode();
    if(ticket!==pickVersion)return;
    selected={bytes,name:file.name};previewURL=url;url='';$('image-preview').src=previewURL;
    $('image-name').textContent=file.name+' · '+Math.ceil(file.size/1024)+' KiB';$('image-selection').hidden=false;fileNote();
  }catch(err){if(ticket===pickVersion)fileNote(err.message==='IMAGE_SIZE'?'size':'type');}
  finally{if(url)URL.revokeObjectURL(url);if(ticket===pickVersion){picking=false;updateMeta();}}
}
async function makeCode(wantLink=false) {
  const text=$('text').value, photo=selected, current=revision;
  if(busy||picking||(!text&&!photo))return;
  busy=true;updateMeta();$('getcode').textContent=t().getting;
  try {
    if(photo)fileNote('sending');
    const code=(photo && imageExpiry>Date.now() && state.code) || (photo ? await putImage({...photo,caption:text},{onExpiry:until=>{if(current===revision)imageExpiry=until;}}) : await put(text));
    if(current!==revision)return;
    state.code=code;state.qr=base()+'#c='+code; $('code').value=photo?code.match(/.{6}/g).join(' '):code; $('code').classList.toggle('long-code',!!photo);
    $('codehint').textContent=photo?imageHint():t().codehint; $('codepanel').hidden=wantLink;
    $('linkpanel').hidden=!wantLink; if(wantLink){state.link=state.qr;$('link').value=state.link;$('linkhint').hidden=true;}
    fileNote();
  } catch(e) {
    if(current!==revision)return;
    if(photo){fileNote(e.message==='CAPTION_SIZE'?'captionSize':(e.message==='IMAGE_LIMIT'?'quota':'imageError'));}
    else await makeLink(e.code==='TOO_LONG'?'toobig':'relaydown');
  } finally {if(current===revision){busy=false;$('getcode').textContent=t().getcode;updateMeta();}}
}
async function makeLink(note) {
  if(selected){await makeCode(true);return;}
  const text=$('text').value, current=revision;if(!text)return;
  const link=base()+'#'+(await encode(text));if(current!==revision)return;
  state.link=link; state.qr=link;state.note=note||'';$('link').value=link;
  $('linkhint').textContent=state.note?t()[state.note]:'';$('linkhint').hidden=!state.note;
  $('linkpanel').hidden=false;$('codepanel').hidden=true;
}
function resetReceived(){
  if(receiveURL)URL.revokeObjectURL(receiveURL);receiveURL='';
  $('received-image').removeAttribute('src');$('received-image').hidden=true;
  $('download-image').removeAttribute('href');$('download-image').hidden=true;
}
async function openCode(raw,ticket=++viewVersion) {
  const code=(raw||'').toUpperCase().replace(/[-\s]/g,'');
  if(![CODE_LEN,18].includes(code.length)||[...code].some(k=>!ALPHABET.includes(k))){
    if ($('write').hidden) status(t().invalidCode);
    else {
      updateCodeHint(true);
      $('incode').focus();
    }
    return;
  }
  resetReceived();status(code.length===18?t().receiving:t().getting);
  try{
    const photo=code.length===18, result=photo?await getImage(code):await get(code);
    if(ticket!==viewVersion)return;
    if(result===null){status(photo?t().imageGone:t().notfound);return;}
    if(photo){
      receiveURL=URL.createObjectURL(new Blob([result.bytes],{type:result.type}));
      const image=$('received-image');image.src=receiveURL;await image.decode();
      if(ticket!==viewVersion)return;
      image.hidden=false;const save=$('download-image');save.href=receiveURL;save.download=result.name;save.hidden=false;
      showText(result.caption);
    }else showText(result);
  }catch{if(ticket===viewVersion){resetReceived();status(code.length===18?t().imageGone:t().relayfail);}}
}
function showText(text) {
  const payload=$('payload');payload.replaceChildren();
  for(const p of linkParts(text)){if(!p.href){payload.append(document.createTextNode(p.text));continue;}
    const link=document.createElement('a');link.textContent=p.text;link.href=p.href;link.target='_blank';link.rel='noopener noreferrer';link.dir='ltr';payload.append(link);}
  payload.hidden=!text;$('copytext').hidden=!text;
  show('read');window.scrollTo(0,0);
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
    invalidate();
  });
  $('attach-image').addEventListener('click', ()=>$('image-file').click());
  $('image-file').addEventListener('change',ev=>chooseImage(Array.from(ev.target.files)));
  $('remove-image').addEventListener('click',clearImage);
  $('write').addEventListener('paste', ev=>{const files=Array.from(ev.clipboardData?.files||[]);if(files.length){ev.preventDefault();chooseImage(files);}});
  $('write').addEventListener('dragover',ev=>{if(ev.dataTransfer.types.includes('Files'))ev.preventDefault();});
  $('write').addEventListener('drop',ev=>{if(ev.dataTransfer.files.length){ev.preventDefault();chooseImage(Array.from(ev.dataTransfer.files));}});
  $('getcode').addEventListener('click', ()=>makeCode());
  $('getlink').addEventListener('click', ()=>makeLink());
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
    if ($('incode').getAttribute('aria-invalid') === 'true') updateCodeHint(false);
    $('incode').value = $('incode').value.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 18);
  });

  // a pasted link only changes the hash, so the page must react to that too
  window.addEventListener('hashchange', route);
  route();
}

async function route() {
  const ticket=++viewVersion; resetReceived();
  const target = readTarget();
  if (target && target.code) { openCode(target.code,ticket); return; }
  if (target && target.payload) {
    try {
      const text=await decode(target.payload); if(ticket===viewVersion)showText(text);
    } catch (e) {
      if(ticket!==viewVersion)return;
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
  if (matchMedia('(pointer: fine)').matches) $('text').focus();
}

boot();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  });
}
