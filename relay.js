/* relay.js — short code store, end to end encrypted in the page.
   The relay (ntfy.sh) only ever holds ciphertext; the key is the code. */

import { b64u, unb64u, encode, decode } from './codec.js';

export const ALPHABET = '2346789ACDEFGHJKMNPQRTVWXYZ'; // 27: no 0 O 1 I L 5 S B 8
export const CODE_LEN = 6;
// Public ntfy instances that accept browser writes. ntfy.sh itself answers a
// browser POST with 403 (origin "ntlb"), so it cannot be used from a page.
export const RELAYS = ['https://ntfy.adminforge.de', 'https://ntfy.mzte.de'];

// Set this to your own Worker (see worker/README) to stop depending on a
// public relay. Empty means the ntfy instances above are used.
export const WORKER = '';
const TOPIC = 'wasl-v1-';
const ITER = 310000;
const MAX_SEALED = 4096;

const enc = new TextEncoder();

export function newCode() {
  const out = [];
  const buf = new Uint8Array(32);
  while (out.length < CODE_LEN) {
    crypto.getRandomValues(buf);
    for (const b of buf) {
      if (b < 243) { // 243 = 27 * 9, keeps the draw uniform
        out.push(ALPHABET[b % 27]);
        if (out.length === CODE_LEN) break;
      }
    }
  }
  return out.join('');
}

async function deriveKey(code) {
  const base = await crypto.subtle.importKey('raw', enc.encode(code), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: enc.encode('wasl.v1'), iterations: ITER, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

async function seal(code, text) {
  const key = await deriveKey(code);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(await encode(text))));
  const all = new Uint8Array(iv.length + ct.length);
  all.set(iv);
  all.set(ct, iv.length);
  return b64u(all);
}

async function unseal(code, blob) {
  const key = await deriveKey(code);
  const all = unb64u(blob);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.subarray(0, 12) }, key, all.subarray(12));
  return decode(new TextDecoder().decode(pt));
}

export async function put(text) {
  let code = newCode();
  let body = await seal(code, text);
  if (body.length > MAX_SEALED) {
    const e = new Error('too long');
    e.code = 'TOO_LONG';
    throw e;
  }

  if (WORKER) {
    for (let i = 0; i < 3; i++) {
      const r = await fetch(WORKER + '/' + code, { method: 'PUT', body });
      if (r.status === 204) return code;
      if (r.status !== 409) throw new Error('relay refused (' + r.status + ')');
      code = newCode();
      body = await seal(code, text);
    }
    throw new Error('relay refused (409)');
  }
  let last = 0;
  for (const relay of RELAYS) {
    try {
      const r = await fetch(relay + '/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic: TOPIC + code, message: body, cache: 'yes', firebase: 'no' }),
      });
      if (r.ok) return code;
      last = r.status;
    } catch (e) {
      last = 'network';
    }
  }
  throw new Error('relay refused (' + last + ')');
}

export async function get(code) {
  if (WORKER) {
    const r = await fetch(WORKER + '/' + code, { cache: 'no-store' });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error('relay error (' + r.status + ')');
    return unseal(code, await r.text());
  }

  let text = null;
  let last = 0;
  // the relay caches an empty answer if it is asked a moment too early, so ask
  // again with a different URL and give propagation a few seconds
  for (let attempt = 0; attempt < 5 && !text; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 600));
    for (const relay of RELAYS) {
      try {
        const url = relay + '/' + TOPIC + code + '/json?poll=1&since=all&_=' + Date.now() + attempt;
        const r = await fetch(url, { cache: 'no-store', headers: { 'Cache-Control': 'no-cache' } });
        if (r.ok) { text = await r.text(); break; }
        last = r.status;
      } catch (e) {
        last = 'network';
      }
    }
    if (text) break;
  }
  if (text === null) throw new Error('relay error (' + last + ')');
  const msgs = text
    .split('\n')
    .filter(Boolean)
    .map((l) => { try { return JSON.parse(l); } catch (e) { return null; } })
    .filter((m) => m && m.event === 'message' && m.message);
  if (!msgs.length) return null;
  return unseal(code, msgs[msgs.length - 1].message);
}
