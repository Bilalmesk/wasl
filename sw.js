/* Keeps the shell on the device so opening it is instant and works offline.
   The relay is never cached: every code must be a live request. */

// BEGIN GENERATED STATIC SHELL
const CACHE = 'wasl-v3-shell-5ebe1dcd2831aac2';
const SHELL_ASSETS = [
  "wasl.css",
  "wasl.js",
  "codec.js",
  "relay.js",
  "attachments.js",
  "manifest.webmanifest",
  "icon.svg",
  "icons/icon-192.png"
];
const ASSET_HASHES = {
  "wasl.css": "622d9a2e3c0c7a89cdb5f2eca3856476fc9d01bbbca79afaaeab0569bac7f6e4",
  "wasl.js": "27120960041fef73cf2e3172461e2983ddc7a137ac93ca4b4bc6f728664165bb",
  "codec.js": "7906fabce65407516b714ee33e3a0e50e4235c1ae0ac43287d9623d5674e19d5",
  "relay.js": "06b1f86c3c7a0d6e869900647b60776754a9732c112ecbc903862513f7a765a4",
  "attachments.js": "85e67136799f9b87f83503cdd54371c4c14b243d3a7639ccd4540b51e680917e",
  "manifest.webmanifest": "7f986ab011f24cf0f45cd63054f70ed77eba4bab7f6d251ebe76c92175de9854",
  "icon.svg": "4759275b1a1eaeceb90a02ed3b2557f1e40e820c6574aeece6e06d7846d8cf65",
  "icons/icon-192.png": "ef38fcdfaadd003699cec4a4b273cffc365c777040fe4e72a17dfcc4d64347e9",
  "vendor/qrcode.js": "79ec86f82856005b1c887905cfccfcfbec3821ca61c7fd5a952faa5f778f791c",
  "icons/icon-180.png": "43b08a090838461732cf6f5f7fe4cfbdcf6823f53be6016506b86f8b41a315a8",
  "icons/icon-512.png": "40d9cffbdab9369ecff6d2ba6946b79353a5ef1ce3fee8c3f43a0232238527c4"
};
// END GENERATED STATIC SHELL

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => /^wasl-v[0-9]/.test(k) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Store navigations under one query-free key, never under a transfer URL.
const rootURL = self.registration.scope;
const indexURL = new URL('index.html', rootURL).href;
const assetURLs = new Set(Object.keys(ASSET_HASHES)
  .map(path => new URL(path, rootURL).href));

// The end marker is part of index.html. It also rules out ordinary hosting
// maintenance pages and truncated responses served with a misleading HTTP 200.
const SHELL_MARKER = '<!-- wasl-app-shell:v1 -->';
async function healthyPage(r) {
  if (!r || r.status !== 200 || r.redirected ||
      (r.url !== rootURL && r.url !== indexURL) ||
      !/^text\/html(?:\s*;|$)/i.test(r.headers.get('Content-Type') || '')) return false;
  try {
    return (await r.clone().text()).trimEnd().endsWith(SHELL_MARKER);
  } catch {
    return false;
  }
}

// MIME is important to the browser (especially for JavaScript modules).
// The byte digest also rejects empty/truncated/error responses with a good
// status and MIME. The manifest allows generic static-host MIME because its
// exact known bytes still have to match.
const ASSET_TYPES = {
  js: ['text/javascript','application/javascript','text/ecmascript','application/ecmascript','application/x-javascript','text/x-javascript'],
  css: ['text/css'],
  svg: ['image/svg+xml'],
  png: ['image/png'],
  webmanifest: ['application/manifest+json','application/json','application/octet-stream','text/plain'],
};

async function healthyAsset(response, url) {
  if (!response || response.status !== 200 || response.redirected || response.url !== url) return false;
  const type = (response.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
  if (!ASSET_TYPES[url.split('.').pop()]?.includes(type)) return false;
  try {
    const bytes = await response.clone().arrayBuffer();
    const hash = await crypto.subtle.digest('SHA-256',bytes);
    const hex = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2,'0')).join('');
    return hex === ASSET_HASHES[url.slice(rootURL.length)];
  } catch {
    return false;
  }
}

async function installShell() {
  // Validate both entrypoints AND every required asset before opening the new
  // cache. No broken hosting response can advance the worker to activation.
  const entries = await Promise.all([
    ...[rootURL, indexURL].map(async url => {
      const response = await fetch(url, {cache: 'reload'});
      if (!await healthyPage(response)) throw new Error('Invalid Wasl app shell');
      return [url, response];
    }),
    ...SHELL_ASSETS.map(async path => {
      const url = new URL(path,rootURL).href;
      const response = await fetch(url,{cache:'reload'});
      if (!await healthyAsset(response,url)) throw new Error('Invalid Wasl shell asset: ' + path);
      return [url,response];
    }),
  ]);
  const cache = await caches.open(CACHE);
  await Promise.all(entries.map(([url, response]) => cache.put(url, response)));
}

self.addEventListener('install', (event) => {
  event.waitUntil(installShell().then(() => self.skipWaiting()));
});

async function cachedPage() {
  // An older worker may have stored an HTTP error for one of the entry paths.
  const cache = await caches.open(CACHE);
  for (const key of [indexURL, rootURL]) {
    const hit = await cache.match(key);
    if (await healthyPage(hit)) return hit;
  }
}

async function navigate(req, url) {
  let response;
  try {
    response = await fetch(req);
  } catch (error) {
    const hit = await cachedPage().catch(() => undefined);
    if (hit) return hit;
    throw error;
  }
  if (response.status >= 500) return (await cachedPage().catch(() => undefined)) || response;
  if (!url.search && await healthyPage(response)) {
    // Finish the write before the worker can exit. Storage failures must not
    // turn a successful online navigation into a failed one.
    await caches.open(CACHE).then(cache => cache.put(indexURL, response.clone())).catch(() => {});
  }
  return response;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  if (req.mode === 'navigate') {
    const path = url.origin + url.pathname;
    if (path === rootURL || path === indexURL) event.respondWith(navigate(req, url));
    return;
  }
  if (!assetURLs.has(url.href)) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE).catch(() => undefined);
    const hit = cache && await cache.match(req).catch(() => undefined);
    if (await healthyAsset(hit,url.href)) return hit;
    const response = await fetch(req);
    if (cache && await healthyAsset(response,url.href)) {
      await cache.put(req, response.clone()).catch(() => {});
    }
    return response;
  })());
});
