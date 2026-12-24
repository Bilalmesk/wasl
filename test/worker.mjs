import worker from '../worker/index.js';

const store = new Map();
const env = { WASL: {
  get: async (k) => (store.has(k) ? store.get(k) : null),
  put: async (k, v) => { store.set(k, v); },
} };

const call = (method, path, body) =>
  worker.fetch(new Request('https://w.example' + path, { method, body }), env);

let pass = 0, fail = 0;
const check = (n, ok, d) => { ok ? pass++ : fail++; console.log((ok ? 'ok   ' : 'FAIL ') + n + (ok ? '' : ' :: ' + d)); };

let r = await call('PUT', '/ACDE23', 'ciphertext');
check('put stores', r.status === 204, r.status);
r = await call('GET', '/ACDE23');
check('get returns it', r.status === 200 && (await r.text()) === 'ciphertext');
r = await call('GET', '/acde23');
check('code is case insensitive', r.status === 200);
r = await call('PUT', '/ACDE23', 'other');
check('refuses overwrite', r.status === 409, r.status);
r = await call('GET', '/ZZZZZZ');
check('missing is 404', r.status === 404, r.status);
r = await call('PUT', '/ACDE2', 'x');
check('rejects bad alphabet', r.status === 400, r.status);
r = await call('PUT', '/ACDE23', 'x'.repeat(5000));
check('rejects oversize', r.status === 413, r.status);
r = await call('OPTIONS', '/ACDE23');
check('preflight allowed', r.status === 200 && r.headers.get('access-control-allow-origin') === '*');
r = await call('DELETE', '/ACDE23');
check('other methods refused', r.status === 405);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
