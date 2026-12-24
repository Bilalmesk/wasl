import { encode, decode } from '../codec.js';
import { newCode, ALPHABET, CODE_LEN } from '../relay.js';
import { readFileSync } from 'node:fs';
import jsQR from 'jsqr';

// vendor/qrcode.js is a UMD build loaded by a script tag in the page;
// the package is type:module, so evaluate it as CommonJS here.
const umd = { exports: {} };
new Function('module', 'exports', 'self', readFileSync(new URL('../vendor/qrcode.js', import.meta.url), 'utf8'))(
  umd, umd.exports, {}
);
const qrcode = umd.exports;

let pass = 0;
let fail = 0;

function check(name, ok, detail) {
  if (ok) { pass++; console.log('ok   ' + name); }
  else { fail++; console.log('FAIL ' + name + (detail ? ' :: ' + detail : '')); }
}

/* 1. payload round trips */
const samples = {
  empty: '',
  ascii: 'hello',
  url: 'https://example.com/a/Very/Long/Case-Sensitive/Path?token=AbC123&id=99',
  arabic: 'مرحباً، هذا نص عربي للاختبار.\nسطر ثانٍ.',
  mixed: 'رابط: https://x.example/p?q=1 — and some English',
  emoji: 'ok 👍🏽 done',
  newlines: 'a\n\nb\r\nc\ttab',
  long: 'word '.repeat(4000),
};
for (const [name, text] of Object.entries(samples)) {
  const payload = await encode(text);
  const back = await decode(payload);
  check('roundtrip ' + name, back === text);
  check('payload is url safe ' + name, /^[zu]\.[A-Za-z0-9_-]*$/.test(payload), payload.slice(0, 20));
}

/* 2. a broken payload must throw, not guess */
for (const bad of ['x.abc', 'z.', 'u.!!!!', 'hello']) {
  let threw = false;
  try { await decode(bad); } catch (e) { threw = true; }
  check('rejects ' + JSON.stringify(bad), threw);
}

/* 3. code alphabet and length */
check('code length', CODE_LEN === 6);
check('alphabet size', ALPHABET.length === 27, String(ALPHABET.length));
check('no look-alikes', !/[01OIL5SB]/.test(ALPHABET), ALPHABET);
const seen = new Set();
for (let i = 0; i < 2000; i++) seen.add(newCode());
check('codes vary', seen.size > 1990, String(seen.size));
check('codes use the alphabet', [...seen].every((c) => [...c].every((ch) => ALPHABET.includes(ch))));
const counts = {};
for (let i = 0; i < 4000; i++) for (const ch of newCode()) counts[ch] = (counts[ch] || 0) + 1;
const min = Math.min(...Object.values(counts));
const max = Math.max(...Object.values(counts));
const mean = 4000 * CODE_LEN / ALPHABET.length;
check('codes are uniform', min > mean * 0.85 && max < mean * 1.15, `min ${min} max ${max} mean ${Math.round(mean)}`);

/* 4. QR round trip, including the shortest and a near-capacity payload */
function rasterise(svgText, count) {
  const scale = 4;
  const quiet = 4 * scale;
  const side = count * scale + quiet * 2;
  const rgba = new Uint8ClampedArray(side * side * 4).fill(255);
  const qr = svgText;
  for (let y = 0; y < count; y++) {
    for (let x = 0; x < count; x++) {
      if (!qr.isDark(y, x)) continue;
      for (let dy = 0; dy < scale; dy++) {
        for (let dx = 0; dx < scale; dx++) {
          const px = quiet + x * scale + dx;
          const py = quiet + y * scale + dy;
          const i = (py * side + px) * 4;
          rgba[i] = rgba[i + 1] = rgba[i + 2] = 0;
        }
      }
    }
  }
  return { rgba, side };
}

function qrRoundTrip(text) {
  const q = qrcode(0, 'L');
  q.addData(text, 'Byte');
  q.make();
  const { rgba, side } = rasterise(q, q.getModuleCount());
  const got = jsQR(rgba, side, side);
  return got && got.data;
}

const shortLink = 'https://bilalmesk.github.io/wasl/#c=ABCDEF';
check('qr roundtrip short link', qrRoundTrip(shortLink) === shortLink);

const longLink = 'https://bilalmesk.github.io/wasl/#' + (await encode('x'.repeat(900)));
check('qr roundtrip near capacity', qrRoundTrip(longLink) === longLink, String(longLink.length) + ' chars');

/* 5. size report, printed so the README numbers stay honest */
console.log('\nsizes');
for (const [name, text] of Object.entries({
  sentence: 'Meet me at the cafe at 7, bring the charger.',
  arabic: 'تقابلنا في المقهى السابعة، جيب الشاحن معك.',
  paragraph: 'The Task Scheduler COM API gives the last run time as a date value rather than a printed string. '.repeat(3),
  url: samples.url,
  '2k chars': 'The quick brown fox jumps over the lazy dog. '.repeat(45),
  '10k chars': 'The quick brown fox jumps over the lazy dog. '.repeat(225),
})) {
  const payload = await encode(text);
  console.log(`  ${name.padEnd(10)} ${String(text.length).padStart(6)} chars -> link ${String(37 + payload.length).padStart(6)} chars`);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
