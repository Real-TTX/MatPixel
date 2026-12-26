/* MatPixel service worker: the editor as a PWA – small on purpose.
   - Static files with a version (?v=<hash>, asp-append-version): from the cache first – a new version is a new address, and keeping it drops the copies
     of the other versions of that file.
   - Static files without one (the ES modules of the editor in /js/pixel/, icons): from the network first, the cache when there is none.
   - Pages come from the network. The editor (/Editor) is kept: without a network the last copy opens (the pictures are in the browser anyway); any other
     page shows the offline page.
   - Never touched: /api (the platform), /health and every request that is not a GET.
   - Signing out clears the kept page (pwa.js sends "mp-clear"): it names the person. */
const VERSION = 'matpixel-v2';
const PAGES = 'mp-pages';
// only files that exist: a missing one would fail the installation
const SHELL = ['/offline.html', '/js/offline.js', '/matui/matui.css', '/matui/matui.js', '/matui/matui.boot.js', '/css/app.css', '/css/fonts.css', '/css/editor.css',
  '/favicon.svg', '/img/icon-192.png', '/img/icon-512.png', '/img/logo/matpixel-logo.svg', '/img/logo/matpixel-logo-dark.svg', '/manifest.webmanifest', '/img/cursor-turn.svg',
  // the font a text starts with; the others are kept once somebody used them
  '/fonts/Inter-Variable.woff2',
  // what the workers read and write PSD and TIFF files with
  '/lib/ag-psd/ag-psd.js', '/lib/pako/pako-inflate.js', '/lib/utif/utif.js',
  // the modules of the editor (kept in step with the folder by tests/js/shell.test.js)
  /* modules:start */
  '/js/pixel/core/adjust.js',
  '/js/pixel/core/blend.js',
  '/js/pixel/core/codec.js',
  '/js/pixel/core/color.js',
  '/js/pixel/core/document.js',
  '/js/pixel/core/draw.js',
  '/js/pixel/core/effects.js',
  '/js/pixel/core/engine.js',
  '/js/pixel/core/filters.js',
  '/js/pixel/core/flood.js',
  '/js/pixel/core/gpu.js',
  '/js/pixel/core/history.js',
  '/js/pixel/core/io.js',
  '/js/pixel/core/jobs.js',
  '/js/pixel/core/layers.js',
  '/js/pixel/core/mask.js',
  '/js/pixel/core/matrix.js',
  '/js/pixel/core/ora.js',
  '/js/pixel/core/pieces.js',
  '/js/pixel/core/png.js',
  '/js/pixel/core/psd.js',
  '/js/pixel/core/scale.js',
  '/js/pixel/core/shaders.js',
  '/js/pixel/core/snapshot.js',
  '/js/pixel/core/stroke.js',
  '/js/pixel/core/tiles.js',
  '/js/pixel/core/view.js',
  '/js/pixel/core/xml.js',
  '/js/pixel/core/zip.js',
  '/js/pixel/editor.js',
  '/js/pixel/ui/app.js',
  '/js/pixel/ui/bars.js',
  '/js/pixel/ui/browse.js',
  '/js/pixel/ui/card.js',
  '/js/pixel/ui/claims.js',
  '/js/pixel/ui/colour.js',
  '/js/pixel/ui/commands.js',
  '/js/pixel/ui/context.js',
  '/js/pixel/ui/dialog.js',
  '/js/pixel/ui/dialogs.js',
  '/js/pixel/ui/dom.js',
  '/js/pixel/ui/drafts.js',
  '/js/pixel/ui/edit.js',
  '/js/pixel/ui/fonts.js',
  '/js/pixel/ui/form.js',
  '/js/pixel/ui/host.js',
  '/js/pixel/ui/keys.js',
  '/js/pixel/ui/layers.js',
  '/js/pixel/ui/menu.js',
  '/js/pixel/ui/menus.js',
  '/js/pixel/ui/native-forms.js',
  '/js/pixel/ui/native-side.js',
  '/js/pixel/ui/native-tools.js',
  '/js/pixel/ui/native.js',
  '/js/pixel/ui/options.js',
  '/js/pixel/ui/overlay.js',
  '/js/pixel/ui/places.js',
  '/js/pixel/ui/pointer.js',
  '/js/pixel/ui/save.js',
  '/js/pixel/ui/service.js',
  '/js/pixel/ui/share.js',
  '/js/pixel/ui/sync.js',
  '/js/pixel/ui/texts.js',
  '/js/pixel/ui/theme.js',
  '/js/pixel/ui/tools/crop.js',
  '/js/pixel/ui/tools/fill.js',
  '/js/pixel/ui/tools/index.js',
  '/js/pixel/ui/tools/move.js',
  '/js/pixel/ui/tools/paint.js',
  '/js/pixel/ui/tools/select.js',
  '/js/pixel/ui/tools/shape.js',
  '/js/pixel/ui/tools/text.js',
  '/js/pixel/ui/values.js',
  '/js/pixel/workers/decode.js',
  '/js/pixel/workers/encode.js',
  '/js/pixel/workers/files.js',
  '/js/pixel/workers/flood.js',
  '/js/pixel/workers/pack.js',
  '/js/pixel/workers/psd.js'
  /* modules:end */
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(VERSION).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

// an older version of the shell is gone (the kept page stays)
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== VERSION && k !== PAGES).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('message', event => {
  if (event.data === 'mp-clear') { event.waitUntil(caches.delete(PAGES)); }
});

const isStatic = url => /^\/(matui|css|js|img|fonts|lib)\//.test(url.pathname) || ['/favicon.svg', '/manifest.webmanifest', '/offline.html'].includes(url.pathname);
const isEditor = url => /^\/Editor\/?$/i.test(url.pathname);
const isNever = url => url.pathname.startsWith('/api/') || url.pathname === '/health' || url.pathname === '/sw.js';

// a versioned static file is kept, and the copies of its other versions go (the copy of the shell without ?v stays: the offline page needs it)
function keepVersioned(cache, request, url, response) {
  return cache.put(request, response).then(() => cache.keys()).then(keys => Promise.all(keys.filter(k => {
    const kept = new URL(k.url);
    return kept.pathname === url.pathname && kept.searchParams.has('v') && kept.searchParams.get('v') !== url.searchParams.get('v');
  }).map(k => cache.delete(k)))).catch(() => null);
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') { return; }
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || isNever(url)) { return; }

  if (request.mode === 'navigate') {
    if (isEditor(url)) {
      // one copy, whatever the query says (/Editor?new=1)
      event.respondWith(fetch(request).then(response => {
        if (response.ok && response.type === 'basic' && !response.redirected) {
          const copy = response.clone();
          event.waitUntil(caches.open(PAGES).then(cache => cache.put('/Editor', copy)));
        }
        return response;
      }).catch(() => caches.open(PAGES).then(cache => cache.match('/Editor')).then(hit => hit || caches.match('/offline.html'))));
      return;
    }
    event.respondWith(fetch(request).catch(() => caches.match('/offline.html')));
    return;
  }

  if (isStatic(url)) {
    if (url.searchParams.has('v')) {
      event.respondWith(caches.open(VERSION).then(cache => cache.match(request).then(hit => hit || fetch(request).then(response => {
        if (response.ok) { const copy = response.clone(); event.waitUntil(keepVersioned(cache, request, url, copy)); }
        return response;
      }).catch(() => cache.match(request, { ignoreSearch: true }).then(old => old || Response.error())))));
      return;
    }
    event.respondWith(fetch(request).then(response => {
      if (response.ok) { const copy = response.clone(); event.waitUntil(caches.open(VERSION).then(cache => cache.put(request, copy))); }
      return response;
    }).catch(() => caches.open(VERSION).then(cache => cache.match(request, { ignoreSearch: true })).then(hit => hit || Response.error())));
  }
});
