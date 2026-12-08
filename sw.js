/* THK-Academic service worker (8 Dec 2026), copied from Student Life sw.js (own cache names: both sites share one origin).
   Student Life notes follow. Service worker (28 Nov 2026): Web Push (+ since 2 Dec 2026 the versioned program files below; pages and data still come
   from the network, version.js keeps deciding about new versions). A message carries no student data: title, body,
   the page to open (a #/ route of this site) and a tag that replaces an older note of the same kind.
   2 Dec 2026 (user: the home-screen icon should show a red number like other apps): App Badge. The only thing kept in
   Cache Storage is that one number (no pages or files): +1 per notification, set to the bell's count when the app is open. */
const BADGE = 'thk-acad-badge';
async function getBadge() { try { const r = await (await caches.open(BADGE)).match('/n'); return r ? Number(await r.text()) || 0 : 0; } catch (x) { return 0; } }
async function setBadge(n) {
  n = Math.max(0, Math.min(999, Number(n) || 0));
  try { await (await caches.open(BADGE)).put('/n', new Response(String(n))); } catch (x) { /* number only */ }
  try { if (self.navigator.setAppBadge) { if (n) await self.navigator.setAppBadge(n); else await self.navigator.clearAppBadge(); } } catch (x) { /* not supported */ }
}
/* 2 Dec 2026 (perf, user: "ทำข้อเก็บไฟล์หน้าเว็บในเครื่องเลย"): the site's own program files that carry a version stamp
   (js / css / pictures with ?v=…) are kept in Cache Storage 'thk-acad-static' and served from there next time. Only those files:
   never index.html / other pages (version.js still reads a fresh index.html), never Supabase (another address = not touched),
   never any data. A new stamp = a new address = downloaded once, and the older copy of that file is deleted. */
const STATIC = 'thk-acad-static';
const FILE = /\.(js|css|png|webp|jpg|jpeg|svg|ico|webmanifest)$/;
self.addEventListener('fetch', (e) => {
  const r = e.request;
  if (r.method !== 'GET' || /^(localhost|127\.0\.0\.1)$/.test(self.location.hostname)) return; // development: files change without a new stamp
  const u = new URL(r.url);
  if (u.origin !== self.location.origin || !u.searchParams.get('v') || !FILE.test(u.pathname)) return;
  e.respondWith((async () => {
    const c = await caches.open(STATIC);
    const hit = await c.match(r);
    if (hit) return hit;
    const res = await fetch(r);
    if (res.ok && res.type === 'basic') {
      const copy = res.clone();
      e.waitUntil((async () => {
        await c.put(r, copy);
        for (const k of await c.keys()) { const ku = new URL(k.url); if (ku.pathname === u.pathname && ku.search !== u.search) await c.delete(k); }
      })().catch(() => {}));
    }
    return res;
  })().catch(() => fetch(r))); // no Cache Storage (private mode, full disk): plain network as before
});
self.addEventListener('message', (e) => { if (e.data && typeof e.data.badge === 'number') e.waitUntil(setBadge(e.data.badge)); });
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = {}; }
  const url = typeof d.url === 'string' && /^#\//.test(d.url) ? d.url : '#/';
  e.waitUntil(Promise.all([self.registration.showNotification(d.title || 'THK-Academic', {
    body: d.body || '', icon: 'img/icon-192.png?v=20261208g', lang: 'th',
    tag: d.tag || undefined, renotify: !!d.tag, data: { url },
  }), getBadge().then((n) => setBadge(n + 1))]));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const hash = (e.notification.data && e.notification.data.url) || '#/';
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const open = wins.find((c) => c.url.startsWith(self.registration.scope));
    if (open) { open.postMessage({ go: hash }); return open.focus(); }
    return self.clients.openWindow(self.registration.scope + hash);
  })());
});
