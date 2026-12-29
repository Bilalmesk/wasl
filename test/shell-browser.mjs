/* Isolated Chromium; the server can fail on demand. No real relay or profile is used. */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import puppeteer from 'puppeteer-core';

const root = new URL('../', import.meta.url);
const scope = '/wasl/';
const shell = await readFile(new URL('index.html', root), 'utf8');
const types = {js:'text/javascript', css:'text/css', png:'image/png', svg:'image/svg+xml', webmanifest:'application/manifest+json'};
let version = 'old', status = 200, disconnected = false, badPage = null, badAsset = null;
const server = createServer(async (req, res) => {
  if (disconnected) return req.socket.destroy();
  const url = new URL(req.url, 'http://localhost');
  res.setHeader('Cache-Control', 'no-store');
  if (!url.pathname.startsWith(scope)) { res.writeHead(404).end(); return; }
  const name = url.pathname.slice(scope.length);
  if (!name || name === 'index.html') {
    if (badPage) return res.writeHead(200, {'Content-Type':badPage.type}).end(badPage.body);
    res.writeHead(status, {'Content-Type':'text/html; charset=utf-8'});
    res.end(status === 200 ? shell.replace('<head>', '<head><meta name="fixture-version" content="' + version + '">') : 'hosting failure');
    return;
  }
  if (badAsset && name === 'wasl.js') return res.writeHead(badAsset.status, {'Content-Type':badAsset.type}).end(badAsset.body);
  if (name === 'test-payload') { res.writeHead(200).end('uncacheable synthetic payload'); return; }
  try {
    if (!/^[a-z0-9_./-]+$/i.test(name) || name.includes('..')) throw Error();
    const data = await readFile(new URL(name,root));
    res.writeHead(200, {'Content-Type':types[name.split('.').pop()] || 'text/plain'}).end(data);
  } catch { res.writeHead(404).end('not found'); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
let browser;
try {
  browser = await puppeteer.launch({
    executablePath: process.env.CHROME || '/usr/bin/chromium', headless: true,
    args: ['--no-sandbox','--disable-dev-shm-usage','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
  });
  const p = await browser.newPage();
  const base = 'http://127.0.0.1:' + server.address().port + scope;
  await p.goto(base);
  await p.evaluate(() => navigator.serviceWorker.ready);
  await p.waitForFunction(() => !!navigator.serviceWorker.controller);
  const doc = path => p.goto(base + path, {waitUntil:'load', timeout:10000});
  // Reload forces a navigation when only the fragment has changed.
  async function visit(path) {
    await p.goto('about:blank'); return doc(path);
  }
  const readVersion = () => p.$eval('meta[name="fixture-version"]', m => m.content);
  const text = 'offline مرحبا 💡', fragment = '#u.' + Buffer.from(text).toString('base64url');
  const contents = () => p.$eval('#payload', el => el.textContent);
  async function assertTextAndVersion(v) {
    await p.waitForSelector('#read:not([hidden])', {timeout:3000});
    assert.equal(await contents(), text);
    assert.equal(await readVersion(), v);
  }

  await visit('');
  assert.equal(await readVersion(), 'old');
  status = 503;
  const first = await visit(''), firstStatus = first.status();
  disconnected = true;
  const offline = await visit(fragment), offlineStatus = offline.status();
  console.log('After priming: transient HTTP ' + firstStatus + ', disconnected HTTP ' + offlineStatus);
  assert.equal(firstStatus, 200, 'known shell should survive transient 503');
  assert.equal(offlineStatus, 200, '503 must not replace the healthy cached shell');
  await assertTextAndVersion('old');

  disconnected = false; status = 200; version = 'new';
  await visit('index.html'); assert.equal(await readVersion(),'new');
  disconnected = true; await visit(fragment); await assertTextAndVersion('new');

  // Some hosts report maintenance using HTTP 200. Show it online if it
  // appears, but never replace or serve the healthy cached shell with it.
  for (const bad of [
    {type:'text/plain', body:'temporary text maintenance'},
    {type:'text/html', body:'<html><body>temporary HTML maintenance</body></html>'},
    {type:'text/html', body:shell.slice(0,1000)}
  ]) {
    disconnected = false; badPage = bad;
    assert.equal((await visit('')).status(),200);
    disconnected = true; await visit(fragment); await assertTextAndVersion('new');
  }
  badPage = null;

  // Wrong static bytes with a valid URL, HTTP 200 and valid JavaScript
  // MIME must not be cached. A pre-existing bad entry must not mask a fix.
  disconnected = false;
  const assetSource = await readFile(new URL('wasl.js',root),'utf8');
  const assetsCache = await p.evaluate(async () => (await caches.keys()).find(k => /^wasl-v[0-9]/.test(k)));
  await p.evaluate(async name => (await caches.open(name)).delete('wasl.js'),assetsCache);
  badAsset = {status:200, type:'text/javascript',body:'export {};'};
  assert.equal(await p.evaluate(async () => (await fetch('wasl.js')).text()),badAsset.body);
  assert.equal(await p.evaluate(async name => !!(await (await caches.open(name)).match('wasl.js')),assetsCache),false);
  await p.evaluate(async name => (await caches.open(name)).put('wasl.js', await fetch('wasl.js')),assetsCache);
  badAsset = null;
  assert.equal(await p.evaluate(async () => (await fetch('wasl.js')).text()),assetSource);
  disconnected = true;
  assert.equal(await p.evaluate(async () => (await fetch('wasl.js')).text()),assetSource);
  await visit(fragment); await assertTextAndVersion('new');

  // Legacy bad per-request entry must not override the good installed entry.
  const cacheName = await p.evaluate(async () => (await caches.keys()).find(k => /^wasl-v[0-9]/.test(k)));
  await p.evaluate(async name => (await caches.open(name)).put('./', new Response('previous failure',{status:503, headers:{'Content-Type':'text/html'}})), cacheName);
  await visit(fragment); await assertTextAndVersion('new');

  await p.evaluate(async name => {
    const cache = await caches.open(name);
    await cache.put('./', await cache.match('index.html'));
    await cache.put('index.html', new Response('invalid cached index', {status:503,headers:{'Content-Type':'text/html'}}));
  }, cacheName);
  await visit('index.html' + fragment); await assertTextAndVersion('new');
  await assert.rejects(() => visit('unrelated'), /net::ERR_/, 'unknown offline routes must not turn into the app');
  // A genuine response with the right URL but wrong content must not be
  // mistaken for an installed page merely because status and MIME match.
  disconnected = false;
  badPage = {type:'text/html',body:'<html><body>cached maintenance</body></html>'};
  await visit(''); // online navigation may display the host's page
  await p.evaluate(async name => {
    const c = await caches.open(name);
    await c.put('index.html', await fetch('index.html'));
  },cacheName);
  badPage = null; disconnected = true;
  await visit(fragment); await assertTextAndVersion('new');

  disconnected = false; status = 404;
  assert.equal((await visit('')).status(),404,'even a shell 404 must be visible online');
  assert.equal((await visit('unrelated')).status(),404,'unrelated path should stay 404');
  status = 200; await visit('?legacy=1' + fragment); await assertTextAndVersion('new');
  assert.equal(await p.evaluate(async () => (await fetch('test-payload')).text()),'uncacheable synthetic payload');
  const keys = await p.evaluate(async name => (await (await caches.open(name)).keys()).map(k => k.url),cacheName);
  assert.ok(!keys.some(k => /test-payload|unrelated|legacy=/.test(k)),'do not cache unexpected routes, query keys or payloads');
  await p.evaluate(async name => {
    const cache = await caches.open(name);
    for (const key of ['./','index.html']) await cache.put(key, new Response('old failure', {status:503,headers:{'Content-Type':'text/html'}}));
  }, cacheName);
  disconnected = true;
  await assert.rejects(() => visit(''), /net::ERR_/,'no valid shell must return a network error, not a cached 503');
  disconnected = false; status = 503;
  assert.equal((await visit('index.html')).status(),503,'no valid shell: preserve the live error');
  console.log('PASS actual service worker: warm → 503 → disconnected → fragment → reconnect → refreshed offline shell; stale entries, 404s and cache exclusions.');
} finally {
  try { if (browser) await browser.close(); }
  finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
}
