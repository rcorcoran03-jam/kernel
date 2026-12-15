// Kernel HQ service worker: push alerts only. It caches nothing, so HQ always
// loads fresh from the network (and through Cloudflare Access), exactly as it
// did before there was a service worker.
//
// Generic on purpose: the server sends { title, body, url, tag } and this
// shows it with the app's own icon. Another Kernel app can copy this file and
// change only ICON and BADGE.

const ICON = '/assets/hq/hq-icon-192.png';
const BADGE = '/assets/hq/hq-badge-96.png';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let msg = {};
  try { msg = event.data ? event.data.json() : {}; } catch (e) { msg = { body: event.data && event.data.text() }; }
  const title = msg.title || 'Kernel HQ';
  // iOS shows the Home Screen icon whatever is set here; Android and desktop
  // use icon and badge.
  event.waitUntil(self.registration.showNotification(title, {
    body: msg.body || '',
    icon: msg.icon || ICON,
    badge: BADGE,
    tag: msg.tag || undefined,
    renotify: !!msg.tag,
    data: { url: msg.url || './' },
  }));
});

// Tapping the alert opens the lead. If HQ is already open, reuse that window
// and ask the page to open the lead; otherwise start HQ at the lead's address.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || './', self.registration.scope).href;
  event.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const hq = open.find((c) => c.url.startsWith(self.registration.scope));
    if (hq) {
      await hq.focus();
      hq.postMessage({ type: 'open', url: target });
      return;
    }
    await self.clients.openWindow(target);
  })());
});
