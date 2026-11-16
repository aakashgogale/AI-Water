/* HelloTable restaurant panel service worker: shows staff alerts (Web Push) even when the panel is closed. */

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

function isPanel(client) {
  try {
    return new URL(client.url).pathname.startsWith('/restaurant');
  } catch (e) {
    return false;
  }
}

self.addEventListener('push', (event) => {
  let note = {};
  try {
    note = event.data ? event.data.json() : {};
  } catch (e) {
    note = { title: 'HelloTable', body: event.data ? event.data.text() : '' };
  }

  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      // The panel open on screen already rings and shows the alert; don't double it (tests always show).
      const onScreen = windows.some((c) => isPanel(c) && c.visibilityState === 'visible' && c.focused);
      if (onScreen && note.tag !== 'test') return;

      await self.registration.showNotification(note.title || 'HelloTable', {
        body: note.body || '',
        tag: note.tag || undefined,
        renotify: Boolean(note.tag),
        requireInteraction: Boolean(note.urgent),
        icon: '/panel-icon-192.png?v=4',
        badge: '/panel-badge-96.png?v=4',
        vibrate: [200, 100, 200, 100, 300],
        timestamp: note.sent_at ? Date.parse(note.sent_at) : Date.now(),
        data: { url: note.url || '/restaurant/orders' },
      });
    })()
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || '/restaurant/orders', self.location.origin).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const panel = windows.find(isPanel);
      if (panel) {
        await panel.focus();
        if ('navigate' in panel) await panel.navigate(target).catch(() => {});
        return;
      }
      await self.clients.openWindow(target);
    })()
  );
});
