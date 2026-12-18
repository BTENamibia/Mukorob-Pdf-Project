/* Mukorob App v0.15.2 — Free Testing Mode, Back Office, Group Sign, Office documents and offline unlock. */
const RELEASE = '0.15.2';
const CACHE_NAME = 'mukorob-pdf-v0.15.2-scanner-branding-signing-r1-library-r1-download-r3-central-r1-cloud-r3-toolbar-r2-saved-r2-review-r1-directory-r1';
const APP_SHELL = ['./icons/bradz-letterhead.png','./vendor/security.mjs','./vendor/sRGB.icc','./js/modules/precision.js','./js/modules/protection.js','./js/modules/convert.js','./js/modules/ai-actions.js','./js/modules/group-sign.js','./js/modules/assistant.js','./js/modules/local-analysis.mjs','./js/modules/documents.js','./js/modules/formats.js','./js/modules/suite.js','./js/modules/sales-pdf.js','./js/modules/backoffice.js','./css/suite.css','./js/modules/offline.js','./','./index.html','./manifest.webmanifest','./css/app.css','./css/workspace.css','./js/modules/support.js','./js/modules/home.js','./js/modules/page-studio.js','./js/app.js','./js/native-file-bridge.js','./js/app-core.js','./js/modules/print.js','./js/modules/annotations.js','./js/modules/organizer.js','./js/modules/autosave.js','./js/modules/data-migration.js','./js/modules/testing.js','./js/modules/v071-brand-auth.js','./js/modules/update-manager.js','./js/modules/supabase-auth.js','./js/db.js','./recover.html','./vendor/pdf.min.js','./vendor/pdf.worker.min.js','./vendor/pdf-lib.min.js','./VERSION.txt','./icons/mukorob-official-blue.jpg','./icons/mukorob-blue-192.png','./icon-192.png','./icons/icon-192.png','./icon-512.png','./icons/icon-512.png','./icon-maskable-512.png','./icons/icon-maskable-512.png','./apple-touch-icon.png','./apple-touch-icon-precomposed.png','./icons/launcher-blue-192.png','./icons/launcher-blue-512.png','./icons/launcher-blue-maskable-512.png','./icons/mukorob-blue-512.png','./icons/mukorob-blue-180.png','./icons/mukorob-blue-32.png','./icons/mukorob-blue-maskable-512.png','./js/modules/reader-controls.js','./js/modules/document-tools.js','./js/modules/scanner.js','./js/modules/cloud.js','./js/modules/document-engine.mjs','./vendor/supabase.min.mjs'];
const scope = new URL('./', self.location.href);
const shellKey = new URL('index.html', scope).href;
async function cached(key) {
  try { return await (await caches.open(CACHE_NAME)).match(key); } catch (_) { return null; }
}
async function remember(key, response) {
  // A quota/storage failure must never turn a successful download into ERR_FAILED.
  try { await (await caches.open(CACHE_NAME)).put(key, response.clone()); } catch (_) {}
}
function offlinePage() {
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Mukorob App — reconnect</title><style>body{background:#071b32;color:#f4f7fc;font:16px system-ui;max-width:520px;margin:15vh auto;padding:24px;line-height:1.6}button,a{color:inherit}button{background:#0759b5;border:0;border-radius:8px;padding:14px;font:inherit}</style><h1>Mukorob App needs to reconnect</h1><p>The app files could not be loaded. Your saved PDFs, accounts, drafts and settings remain on this device.</p><p>Connect to the internet, then try again.</p><button id="retry" onclick="location.reload()">Try again</button><p><a href="${new URL('recover.html',scope).href}">Repair the app update</a></p><footer>Developed by Bradz Trading Enterprises CC</footer></html>`, {status:503,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}});
}
const ocrIntegrity={
  "tesseract.min.js": "sha256-EP/3hIQGd1nEMCigKnLXbQuQ6xcwK7I7WKnsVBC8kos=",
  "eng.traineddata.gz": "sha256-RbTLNGckrBd08cNvQvGCuIe82yjr5j5v/5CsQfP8/5E=",
  "tesseract-core-lstm.wasm.js": "sha256-d1o1328q4QDgJglEPmvVyvzQeYPdYXVFTKSkMqdzBoc=",
  "worker.min.js": "sha256-OGRVmQQyOcDrbbCKZQSpLc3CkiAFNfPpM5zXfERDuEI="
};
async function fresh(request,timeout=10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const url = new URL(typeof request === 'string' ? request : request.url, scope);
    url.searchParams.set('mkRelease', CACHE_NAME);
    const integrity=url.pathname.startsWith(scope.pathname+'vendor/ocr/') ? ocrIntegrity[url.pathname.split('/').pop()] : undefined;
    return await fetch(url.href, {cache:'no-store', signal:controller.signal,integrity});
  } finally { clearTimeout(timer); }
}
self.addEventListener('install', event => event.waitUntil((async () => {
  const cache = await caches.open(CACHE_NAME);
  await Promise.all(APP_SHELL.map(async path => {
    const response = await fresh(new URL(path, scope).href);
    if (!response.ok) throw new Error('Update download failed: ' + path);
    await cache.put(new URL(path, scope).href, response);
  }));
  await self.skipWaiting();
})()));
self.addEventListener('message', event => {
  if (event.data?.type === 'SKIP_WAITING') event.waitUntil(self.skipWaiting());
  if (event.data?.type === 'GET_VERSION') event.ports[0]?.postMessage({version:RELEASE});
});
self.addEventListener('activate', event => event.waitUntil((async () => {
  const current = await caches.open(CACHE_NAME);
  for (const key of await caches.keys()) {
    if (!key.startsWith('mukorob-pdf-') || key === CACHE_NAME) continue;
    const old = await caches.open(key);
    // Preserve previously cached PDF libraries for offline reading.
    for (const request of await old.keys()) {
      if (new URL(request.url).origin !== scope.origin && !(await current.match(request))) {
        const response = await old.match(request);
        if (response) await current.put(request, response);
      }
    }
    await caches.delete(key);
  }
  await self.clients.claim();
})()));
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  const same = url.origin === scope.origin && url.pathname.startsWith(scope.pathname);
  if(!same || url.pathname.startsWith(scope.pathname+'api/'))return;
  const navigation = event.request.mode === 'navigate';
  const key = url.pathname === scope.pathname ? shellKey : url.origin + url.pathname;
  if (navigation || /\/(?:index\.html|VERSION\.txt)$/.test(url.pathname)) {
    event.respondWith((async () => {
      try {
        const response = await fresh(event.request,3000);
        if (!response.ok) throw new Error('HTTP ' + response.status);
        await remember(key, response);
        return response;
      } catch (_) {
        return (await cached(key)) || (navigation ? offlinePage() : Response.error());
      }
    })());
    return;
  }
  if (!/\.(?:js|mjs|css|png|jpe?g|icc|woff2|webmanifest|traineddata\.gz)$/i.test(url.pathname)) return;
  // Keep the worker alive through cache writes, even when the page gets an instant hit.
  const saved = cached(key);
  const timeout = url.pathname.startsWith(scope.pathname+'vendor/ocr/') ? 120000 : 10000;
  const refresh = fresh(event.request,timeout).then(async response => {
    if (response.ok && response.status===200 && !response.redirected) await remember(key,response);
    return response;
  }).catch(()=>Response.error());
  event.waitUntil(refresh);
  event.respondWith(saved.then(hit=>hit || refresh));
});
