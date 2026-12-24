// Macro service worker.
// Exists so Chrome installs a real standalone app (WebAPK) rather than a
// browser shortcut. Strategy:
//   - The app page: served from the cache at once, and refreshed from the
//     network in the background (stale-while-revalidate). Opening the app no
//     longer waits on the network. When the refresh brings a newer build, the
//     open page is told, and shows an "Update ready" bar; the next open gets
//     the new build either way.
//   - Other pages (about, privacy, terms): network-first, cache when offline.
//   - Static assets (icons, manifest): cache-first.
//   - Google Fonts: cached, so they load at once and work offline.
//   - Anthropic API and the Drive relay: never intercepted.
const CACHE = 'macro-v6';
const PAGE = './index.html';
const SHELL = ['./', PAGE, './manifest.webmanifest', './icon-192.png?v=3', './icon-512.png?v=3'];
// Every build carries this tag in its <head>. A response without it is not
// the app (a wifi login page, an error page) and must never replace the copy
// in the cache.
const BUILD_TAG = /<meta name="macro-build" content="([^"]*)"/;

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).catch(() => {}));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      // Only Macro's own old caches. Receipts and Heavy share this origin, and
      // clearing theirs left them unable to open offline.
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('macro-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

const buildOf = async (resp) => {
  if (!resp) return null;
  try { const m = (await resp.clone().text()).match(BUILD_TAG); return m ? m[1] : null; }
  catch (_) { return null; }
};

// Fetch the page fresh, keep it if it really is the app, and tell open pages
// when the build changed. One run at a time.
let refreshing = null;
const refreshPage = () => {
  if (refreshing) return refreshing;
  refreshing = (async () => {
    try {
      const cache = await caches.open(CACHE);
      const resp = await fetch(PAGE, { cache: 'no-cache' });
      if (!resp || !resp.ok) return null;
      const fresh = await buildOf(resp);
      if (!fresh) return null;
      const had = await buildOf(await cache.match(PAGE));
      await cache.put(PAGE, resp.clone());
      if (had !== fresh) {
        const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        clients.forEach((c) => { try { c.postMessage({ type: 'macro-update', build: fresh }); } catch (_) {} });
      }
      return fresh;
    } catch (_) { return null; }
    finally { refreshing = null; }
  })();
  return refreshing;
};

self.addEventListener('message', (e) => {
  if (!e.data || e.data.type !== 'macro-refresh') return;
  const port = e.ports && e.ports[0];
  e.waitUntil(refreshPage().then((build) => { if (port) port.postMessage({ build }); }));
});

const isAppPage = (url) => {
  const scope = new URL('./', self.location.href).pathname;
  return url.pathname === scope || url.pathname === scope + 'index.html';
};

const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (_) { return; }
  if (url.hostname.indexOf('api.anthropic.com') !== -1) return; // leave API calls alone

  // Fonts: the files never change, so cache-first. The stylesheet is served
  // from the cache and refreshed behind it. Only readable (CORS) responses
  // are kept; an opaque one would be charged against storage at a huge size.
  if (FONT_HOSTS.indexOf(url.hostname) !== -1) {
    e.respondWith(
      caches.open(CACHE).then((cache) =>
        cache.match(req).then((cached) => {
          const net = fetch(req).then((resp) => {
            if (resp && resp.ok && resp.type === 'cors') cache.put(req, resp.clone()).catch(() => {});
            return resp;
          });
          if (!cached) return net;
          if (url.hostname === 'fonts.googleapis.com') e.waitUntil(net.catch(() => {}));
          return cached;
        })
      )
    );
    return;
  }

  if (url.origin !== self.location.origin) return;               // same-origin only

  if (req.mode === 'navigate' || req.destination === 'document') {
    if (isAppPage(url)) {
      // Cached copy at once, refreshed behind it.
      e.respondWith(
        caches.open(CACHE).then((cache) =>
          cache.match(PAGE).then((cached) => {
            if (cached) { e.waitUntil(refreshPage()); return cached; }
            return fetch(req).then((resp) => {
              if (resp && resp.ok) {
                const copy = resp.clone();
                e.waitUntil(buildOf(copy).then((b) => (b ? cache.put(PAGE, copy) : null)).catch(() => {}));
              }
              return resp;
            });
          })
        )
      );
      return;
    }
    // Any other page: network-first
    e.respondWith(
      fetch(req)
        .then((resp) => {
          if (resp && resp.ok) {
            const copy = resp.clone();
            caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
          }
          return resp;
        })
        .catch(() => caches.match(req).then((r) => r || caches.match(PAGE)))
    );
    return;
  }

  // Cache-first for everything else same-origin
  e.respondWith(
    caches.match(req).then((cached) =>
      cached ||
      fetch(req).then((resp) => {
        if (resp && resp.ok) {
          const copy = resp.clone();
          caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
        }
        return resp;
      })
    )
  );
});
