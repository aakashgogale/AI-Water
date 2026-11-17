/* HelloTable guest service worker: "your order is ready" alerts (Web Push), even when the menu is closed. */

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

function isMenu(client) {
  try {
    return new URL(client.url).pathname.startsWith('/user');
  } catch (e) {
    return false;
  }
}

self.addEventListener('push', (event) => {
  let note = {};
  try {
    note = event.data ? event.data.json() : {};
  } catch (e) {
    note = { title: 'Your order', body: event.data ? event.data.text() : '' };
  }

  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      // The menu open on screen already plays the sound and shows the change; don't double it.
      if (windows.some((c) => isMenu(c) && c.visibilityState === 'visible' && c.focused)) return;

      await self.registration.showNotification(note.title || 'Your order', {
        body: note.body || '',
        tag: note.tag || undefined,
        renotify: Boolean(note.tag),
        requireInteraction: Boolean(note.urgent),
        icon: '/apple-touch-icon.png',
        badge: '/favicon-48x48.png',
        vibrate: note.urgent ? [300, 120, 300, 120, 500] : [180, 80, 180],
        timestamp: note.sent_at ? Date.parse(note.sent_at) : Date.now(),
        data: { url: note.url || '/user/orders' },
      });
    })()
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || '/user/orders', self.location.origin).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const menu = windows.find(isMenu);
      if (menu) {
        await menu.focus();
        if ('navigate' in menu) await menu.navigate(target).catch(() => {});
        return;
      }
      await self.clients.openWindow(target);
    })()
  );
});
