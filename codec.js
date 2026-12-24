/* Payload codec: text -> URL fragment -> text.
   Format: "z." + base64url(deflate-raw(utf8))  or  "u." + base64url(utf8)
   Nothing here touches the network or the DOM. */

const enc = new TextEncoder();
const dec = new TextDecoder();

export function b64u(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function unb64u(s) {
  const t = s.replace(/-/g, '+').replace(/_/g, '/');
  const padded = t + (t.length % 4 ? '='.repeat(4 - (t.length % 4)) : '');
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function pump(stream, bytes) {
  const w = stream.writable.getWriter();
  w.write(bytes).catch(() => {});
  w.close().catch(() => {});
  return new Response(stream.readable).arrayBuffer().then((b) => new Uint8Array(b));
}

export async function encode(text) {
  const raw = enc.encode(text);
  let body = raw;
  let mark = 'u';
  try {
    const z = await pump(new CompressionStream('deflate-raw'), raw);
    if (z.length < raw.length) {
      body = z;
      mark = 'z';
    }
  } catch (e) {
    /* no deflate on this browser: the raw form is still valid */
  }
  return mark + '.' + b64u(body);
}

export async function decode(payload) {
  const mark = payload.slice(0, 2);
  if (mark !== 'z.' && mark !== 'u.') throw new Error('unknown payload format');
  const bytes = unb64u(payload.slice(2));
  if (mark === 'u.') return dec.decode(bytes);
  return dec.decode(await pump(new DecompressionStream('deflate-raw'), bytes));
}
