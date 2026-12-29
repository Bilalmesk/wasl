/* Verify actual worker replacement from the released v2 service worker.
 * All failures are generated on a disposable loopback origin, never live Wasl. */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import puppeteer from 'puppeteer-core';

const root = new URL('../', import.meta.url);
const scope = '/wasl/';
const legacy = await readFile(new URL('test/fixtures/wasl-v2-sw.js', root));
const candidate = await readFile(new URL('sw.js', root));
const shell = await readFile(new URL('index.html', root), 'utf8');
const marker = '<!-- wasl-app-shell:v1 -->';
const types = {js:'text/javascript', css:'text/css', png:'image/png', svg:'image/svg+xml', webmanifest:'application/manifest+json'};
let worker = legacy, failure = null, offline = false;
const server = createServer(async (req, res) => {
  if (offline) return req.socket.destroy();
  const url = new URL(req.url, 'http://localhost');
  res.setHeader('Cache-Control', 'no-store');
  if (!url.pathname.startsWith(scope)) return res.writeHead(404).end();
  const name = url.pathname.slice(scope.length);
  if (name === 'sw.js') return res.writeHead(200, {'Content-Type':'text/javascript'}).end(worker);
  if (name && name !== 'index.html' && failure?.path === name) {
    return res.writeHead(failure.status, {'Content-Type':failure.type, ...failure.headers}).end(failure.body);
  }
  if (!name || name === 'index.html') {
    const bad = failure && (!failure.path || failure.path === name);
    if (bad) return res.writeHead(failure.status, {'Content-Type':failure.type}).end(failure.body);
    const page = (worker === legacy ? shell.replace(marker,'') : shell)
      .replace('<head>', '<head><meta name="fixture-worker" content="' + (worker === legacy ? 'v2' : 'v3') + '">');
    return res.writeHead(200, {'Content-Type':'text/html; charset=utf-8'}).end(page);
  }
  try {
    if (!/^[a-z0-9_./-]+$/i.test(name) || name.includes('..')) throw Error();
    const data = await readFile(new URL(name, root));
    res.writeHead(200, {'Content-Type':types[name.split('.').pop()] || 'text/plain'}).end(data);
  } catch { res.writeHead(404).end('not found'); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = 'http://127.0.0.1:' + server.address().port + scope;
const text = 'kept offline مرحبا', fragment = '#u.' + Buffer.from(text).toString('base64url');
const cases = [
  {label:'200 text/plain', status:200, type:'text/plain', body:'maintenance'},
  {label:'200 HTML maintenance', status:200, type:'text/html', body:'<!doctype html><html><body>Maintenance</body></html>'},
  {label:'truncated shell', status:200, type:'text/html', body:shell.slice(0,1000)},
  {label:'503', status:503, type:'text/html', body:'temporary unavailable'},
  {label:'404', status:404, type:'text/html', body:'not found'},
  {label:'JS maintenance MIME', path:'wasl.js', status:200, type:'text/html', body:'<html>maintenance</html>'},
  {label:'empty JS', path:'wasl.js', status:200, type:'text/javascript', body:''},
  {label:'wrong JS with correct MIME', path:'wasl.js', status:200, type:'text/javascript', body:'export {};'},
  {label:'503 asset', path:'wasl.js', status:503, type:'text/html', body:'maintenance'},
  {label:'redirected asset', path:'wasl.js', status:302, type:'text/javascript', headers:{Location:scope+'codec.js'}, body:''},
  {label:'bad index only', path:'index.html', status:200, type:'text/html', body:'<!doctype html><h1>Maintenance</h1>'},
];
let browser;
try {
  browser = await puppeteer.launch({
    executablePath:process.env.CHROME || '/usr/bin/chromium', headless:true,
    args:['--no-sandbox','--disable-dev-shm-usage','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
  });
  for (const fixture of cases) {
    worker = legacy; failure = null; offline = false;
    const ctx = await browser.createBrowserContext(), p = await ctx.newPage();
    try {
      await p.goto(base);
      await p.evaluate(() => navigator.serviceWorker.ready);
      await p.waitForFunction(() => !!navigator.serviceWorker.controller);
      await p.evaluate(async () => (await caches.open('sibling-app')).put('sibling-data', new Response('intact')));
      worker = candidate; failure = fixture;
      const installedState = await p.evaluate(async () => {
        const reg = await navigator.serviceWorker.getRegistration();
        const result = new Promise((resolve,reject) => {
          const timeout = setTimeout(() => reject(new Error('update did not settle')), 12000);
          reg.addEventListener('updatefound', () => {
            const installing = reg.installing;
            function check() {
              if (['activated','redundant'].includes(installing.state)) {
                clearTimeout(timeout); resolve(installing.state);
              }
            }
            installing.addEventListener('statechange',check); check();
          }, {once:true});
        });
        await reg.update();
        return result;
      });
      assert.equal(installedState,'redundant','bad candidate must not activate: ' + fixture.label);
      const cacheKeys = await p.evaluate(() => caches.keys());
      assert.ok(cacheKeys.includes('wasl-v2-images'),'old cache must be preserved');
      assert.ok(cacheKeys.includes('sibling-app'),'sibling cache must be preserved');
      offline = true;
      await p.goto('about:blank'); await p.goto(base + fragment,{waitUntil:'load'});
      await p.waitForSelector('#read:not([hidden])',{timeout:3000});
      assert.equal(await p.$eval('#payload',e=>e.textContent),text);
      assert.equal(await p.$eval('meta[name=fixture-worker]',e=>e.content),'v2');
      console.log('PASS old worker remains usable: ' + fixture.label);
      // After the final failed install, recover against the genuine shell and
      // verify v3 activation removes only the old Wasl cache.
      if (fixture === cases.at(-1)) {
        offline = false; failure = null;
        await p.evaluate(() => navigator.serviceWorker.getRegistration().then(r => r.update()));
        await p.waitForFunction(async () => {
          const names = await caches.keys();
          return names.some(name=>name.startsWith('wasl-v3-shell')) && !names.includes('wasl-v2-images');
        },{timeout:10000});
        assert.equal(await p.evaluate(async () => (await (await caches.open('sibling-app')).match('sibling-data')).text()),'intact');
        offline = true;
        await p.goto('about:blank'); await p.goto(base + 'index.html' + fragment,{waitUntil:'load'});
        await p.waitForSelector('#read:not([hidden])',{timeout:3000});
        assert.equal(await p.$eval('#payload',e=>e.textContent),text);
        assert.equal(await p.$eval('meta[name=fixture-worker]',e=>e.content),'v3');
        console.log('PASS genuine replacement activates, sibling untouched, new offline text works.');
      }
    } finally { await ctx.close(); }
  }
} finally {
  try { if (browser) await browser.close(); }
  finally { server.closeAllConnections(); await new Promise(resolve=>server.close(resolve)); }
}
