import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

const BASE = process.env.BASE || 'http://127.0.0.1:8781/';
let server = null;
if (!process.env.BASE) {
  server = spawn('python3', ['-m','http.server','8781','--bind','127.0.0.1','--directory','/workspace/wasl'], {stdio:'ignore'});
  await sleep(600);
}

const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox','--disable-dev-shm-usage'] });
const out = {};
try {
  const p = await b.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(BASE, { waitUntil: 'networkidle0' });

  out.swRegistered = await p.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready.catch(() => null);
    return !!reg;
  });

  const client = await p.createCDPSession();
  const manifest = await client.send('Page.getAppManifest');
  out.manifestUrl = manifest.url;
  out.manifestErrors = manifest.errors;
  const install = await client.send('Page.getInstallabilityErrors').catch((e) => ({ error: e.message }));
  out.installabilityErrors = install.installabilityErrors || install;

  // offline: the shell should still open
  await p.setOfflineMode(true);
  await p.reload({ waitUntil: 'domcontentloaded' });
  out.offlineTitle = await p.title();
  out.offlineWriteVisible = await p.$eval('#write', (el) => !el.hidden);
  await p.setOfflineMode(false);

  // and a code still travels while the worker is in the way
  await p.goto(BASE, { waitUntil: 'networkidle0' });
  await p.type('#text', 'through the worker');
  await p.click('#getcode');
  await p.waitForFunction(() => document.getElementById('code').textContent.length === 6, { timeout: 25000 });
  const code = await p.$eval('#code', (el) => el.textContent);
  const p2 = await b.newPage();
  await p2.goto(BASE + '#c=' + code, { waitUntil: 'networkidle0' });
  await p2.waitForSelector('#read:not([hidden])', { timeout: 25000 });
  out.codeThroughSW = (await p2.$eval('#payload', (el) => el.textContent)) === 'through the worker';
  out.code = code;
  out.errors = errors;
  console.log(JSON.stringify(out, null, 1));
} finally {
  await b.close();
  if (server) server.kill();
}
