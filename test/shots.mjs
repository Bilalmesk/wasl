import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

const PORT = 8765;
const BASE = `http://127.0.0.1:${PORT}/`;
const OUT = '/workspace/wasl/shots';

const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', '/workspace/wasl'], { stdio: 'ignore' });
await sleep(700);

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});

const log = [];
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => log.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') log.push('console: ' + m.text()); });

  await page.goto(BASE, { waitUntil: 'networkidle0' });
  await page.screenshot({ path: OUT + '/1-write-empty.png' });

  await page.type('#text', 'https://example.com/a/Very/Long/Path?token=AbC123&id=99');
  await page.click('#getcode');
  await page.waitForFunction(() => document.getElementById('code').textContent.length === 6, { timeout: 20000 });
  const code = await page.$eval('#code', (el) => el.textContent);
  await sleep(300);
  await page.screenshot({ path: OUT + '/2-write-code.png' });

  await page.goto(BASE + '#c=' + code, { waitUntil: 'networkidle0' });
  try {
    await page.waitForSelector('#read:not([hidden])', { timeout: 20000 });
  } catch (e) {
    console.log('READ FAILED status=', JSON.stringify(await page.$eval('#statusmsg', (el) => el.textContent)));
    throw e;
  }
  const got = await page.$eval('#payload', (el) => el.textContent);
  await sleep(200);
  await page.screenshot({ path: OUT + '/3-read-code.png' });

  const arabic = 'السلام عليكم، هذا نص عربي لاختبار الاتجاه.';
  await page.goto(BASE, { waitUntil: 'networkidle0' });
  await page.$eval('#text', (el) => { el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.type('#text', arabic);
  await page.click('#getlink');
  await page.waitForSelector('#linkpanel:not([hidden])');
  const link = await page.$eval('#link', (el) => el.value);
  await page.goto(link, { waitUntil: 'networkidle0' });
  await page.waitForSelector('#read:not([hidden])');
  const gotLink = await page.$eval('#payload', (el) => el.textContent);
  await page.screenshot({ path: OUT + '/4-read-link-arabic.png' });

  await page.goto(BASE, { waitUntil: 'networkidle0' });
  await page.$eval('#text', (el) => { el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.type('#text', 'a short note for the QR');
  await page.click('#getcode');
  await page.waitForFunction(() => document.getElementById('code').textContent.length === 6, { timeout: 20000 });
  await page.click('#qr');
  await page.waitForSelector('#qrslot svg', { timeout: 10000 });
  await sleep(300);
  await page.screenshot({ path: OUT + '/5-qr.png' });

  await page.click('#qrclose');
  await page.click('#lang');
  await sleep(300);
  await page.screenshot({ path: OUT + '/6-write-arabic.png' });

  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.goto(BASE + '#c=' + code, { waitUntil: 'networkidle0' });
  try {
    await page.waitForSelector('#read:not([hidden])', { timeout: 20000 });
  } catch (e) {
    console.log('READ FAILED status=', JSON.stringify(await page.$eval('#statusmsg', (el) => el.textContent)));
    throw e;
  }
  await sleep(200);
  await page.screenshot({ path: OUT + '/7-mobile-read.png' });

  console.log(JSON.stringify({ code, codeRoundTrip: got, linkRoundTrip: gotLink === arabic, log }, null, 2));
} finally {
  await browser.close();
  server.kill();
}
