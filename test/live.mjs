import puppeteer from 'puppeteer-core';
import { setTimeout as sleep } from 'node:timers/promises';

const SITE = 'https://bilalmesk.github.io/wasl/';
const text = 'https://example.com/live/check?token=Zz9Qw&id=42';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const log = [];
try {
  const p = await b.newPage();
  p.on('pageerror', (e) => log.push('pageerror ' + e.message));
  p.on('console', (m) => { if (m.type() === 'error') log.push('console ' + m.text()); });
  p.on('requestfailed', (r) => log.push('reqfail ' + r.url()));

  const res = await p.goto(SITE, { waitUntil: 'networkidle0' });
  await p.type('#text', text);
  await p.click('#getcode');
  await p.waitForFunction(() => document.getElementById('code').textContent.length === 6, { timeout: 25000 });
  const code = await p.$eval('#code', (el) => el.textContent);
  await p.screenshot({ path: '/workspace/wasl/shots/9-live.png' });

  const p2 = await b.newPage();
  await p2.goto(SITE + '#c=' + code, { waitUntil: 'networkidle0' });
  await p2.waitForSelector('#read:not([hidden])', { timeout: 25000 });
  const got = await p2.$eval('#payload', (el) => el.textContent);
  await p2.screenshot({ path: '/workspace/wasl/shots/10-live-read.png' });

  console.log(JSON.stringify({ status: res.status(), code, match: got === text, got, log }, null, 1));
} finally {
  await b.close();
}
